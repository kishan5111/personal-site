// Runs the small PRAGMA-shaped model from scripts/pragma-toy/train.py in the browser and
// keeps every intermediate value, so the visualizer can show real numbers.
import { erf } from "./pragma";

export type Vec = Float32Array;
export type Mat = Vec[];
export type EncoderName = "profile" | "event" | "history";

export interface ToyMeta {
  d: number;
  heads: number;
  ffn: number;
  layers: Record<EncoderName, number>;
  params: number;
  users: number;
  steps: number;
  accuracy: Record<string, number>;
  vocab: string[];
  layout: Record<string, [number, number[]]>;
}

export interface HeadTrace {
  /** Queries and keys after the time rotation (when the encoder uses RoPE). */
  q: Mat;
  k: Mat;
  v: Mat;
  dot: number[][];
  scaled: number[][];
  weights: number[][];
  out: Mat;
}

export interface LayerTrace {
  input: Mat;
  heads: HeadTrace[];
  attnOut: Mat;
  /** input + attention output */
  mid: Mat;
  /** MLP hidden units, after GELU */
  hidden: Mat;
  mlpOut: Mat;
  /** mid + MLP output */
  output: Mat;
}

export interface EncoderTrace {
  layers: LayerTrace[];
  output: Mat;
}

export interface ModelToken {
  key: string | null;
  value: string;
  pos: number;
  /** Soft-log seconds, profile tokens only. */
  t?: number;
}

export interface EmbedTrace {
  key: Vec | null;
  value: Vec;
  pos: Vec | null;
  sum: Vec;
}

export interface EventInput {
  tokens: ModelToken[];
  /** sin/cos of hour, weekday and day of month */
  calendar: number[];
  /** t_e, soft-log seconds to the most recent event */
  t: number;
}

export interface Trace {
  embeds: EmbedTrace[][];
  events: EncoderTrace[];
  profileEmbeds: EmbedTrace[];
  profile: EncoderTrace;
  /** calendar vectors z_t */
  zt: Mat;
  history: EncoderTrace;
}

export interface Prediction {
  local: Vec;
  event: Vec;
  user: Vec;
  hidden: Vec;
  top: { token: string; p: number; logit: number }[];
  p: (token: string) => number;
}

const zeros = (n: number) => new Float32Array(n);
const add = (a: Vec, b: Vec) => a.map((x, i) => x + b[i]);
const dotProduct = (a: Vec, b: Vec) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const gelu = (x: number) => x * 0.5 * (1 + erf(x / Math.SQRT2));
export const softmax = (row: number[]) => {
  const max = Math.max(...row);
  const e = row.map((x) => Math.exp(x - max));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
};

/** float16 → float32; Float16Array is not available everywhere yet. */
const decodeHalf = (buffer: ArrayBuffer) => {
  const view = new DataView(buffer);
  const out = zeros(buffer.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    const h = view.getUint16(i * 2, true);
    const exp = (h >> 10) & 31;
    const frac = h & 1023;
    out[i] = (h >> 15 ? -1 : 1) * (exp === 0 ? frac * 2 ** -24 : (1 + frac / 1024) * 2 ** (exp - 15));
  }
  return out;
};

/** RoPE: turns each pair of numbers by t × θ, where θ falls from 1 towards 1/10000. */
export const rotatePairs = (x: Vec, t: number) => {
  const out = zeros(x.length);
  for (let i = 0; i < x.length; i += 2) {
    const angle = t * 10000 ** (-i / x.length);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    out[i] = x[i] * c - x[i + 1] * s;
    out[i + 1] = x[i] * s + x[i + 1] * c;
  }
  return out;
};

export class ToyPragma {
  private ids = new Map<string, number>();

  constructor(
    readonly meta: ToyMeta,
    private weights: Float32Array,
  ) {
    meta.vocab.forEach((token, id) => this.ids.set(token, id));
  }

  static async load() {
    const [meta, bin] = await Promise.all(
      ["/pragma/toy.json", "/pragma/toy.bin"].map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        return url.endsWith("json") ? response.json() : response.arrayBuffer();
      }),
    );
    return new ToyPragma(meta, decodeHalf(bin));
  }

  id(token: string) {
    return this.ids.get(token) ?? this.ids.get("[UNK]")!;
  }

  private tensor(name: string) {
    const [offset, shape] = this.meta.layout[name];
    return { data: this.weights.subarray(offset, offset + shape.reduce((a, b) => a * b, 1)), shape };
  }

  private linear(name: string, x: Vec) {
    const { data, shape } = this.tensor(`${name}.weight`);
    const bias = this.tensor(`${name}.bias`).data;
    const out = zeros(shape[0]);
    for (let i = 0; i < shape[0]; i++) out[i] = bias[i] + dotProduct(x, data.subarray(i * shape[1], (i + 1) * shape[1]));
    return out;
  }

  private norm(name: string, x: Vec) {
    const w = this.tensor(`${name}.weight`).data;
    const b = this.tensor(`${name}.bias`).data;
    const mean = x.reduce((a, c) => a + c, 0) / x.length;
    const sd = Math.sqrt(x.reduce((a, c) => a + (c - mean) ** 2, 0) / x.length + 1e-5);
    return x.map((c, i) => ((c - mean) / sd) * w[i] + b[i]);
  }

  private row(id: number) {
    const { d } = this.meta;
    return this.tensor("emb.weight").data.subarray(id * d, (id + 1) * d);
  }

  /** x = PosEmb(E(key) + E(value)); [EVT] and [USR] are their own learned vectors. */
  embed(token: ModelToken): EmbedTrace {
    const value = this.row(this.id(token.value));
    if (token.key === null) return { key: null, value, pos: null, sum: value };
    const key = this.row(this.id(`key:${token.key}`));
    const pos = zeros(this.meta.d).map((_, i) => {
      const angle = token.pos / 10000 ** ((2 * Math.floor(i / 2)) / this.meta.d);
      return i % 2 ? Math.cos(angle) : Math.sin(angle);
    });
    return { key, value, pos, sum: add(add(key, value), pos) };
  }

  encode(name: EncoderName, input: Mat, times: number[] | null): EncoderTrace {
    const { d, heads: H, layers } = this.meta;
    const h = d / H;
    const traces: LayerTrace[] = [];
    let x = input;
    for (let l = 0; l < layers[name]; l++) {
      const p = `${name}.blocks.${l}`;
      const qkv = x.map((row) => this.linear(`${p}.qkv`, this.norm(`${p}.ln1`, row)));
      const heads = Array.from({ length: H }, (_, head): HeadTrace => {
        const part = (which: number) => qkv.map((row) => row.slice(which * d + head * h, which * d + (head + 1) * h));
        const turn = (m: Mat) => (times ? m.map((row, i) => rotatePairs(row, times[i])) : m);
        const q = turn(part(0));
        const k = turn(part(1));
        const v = part(2);
        const dot = q.map((a) => k.map((b) => dotProduct(a, b)));
        const scaled = dot.map((row) => row.map((s) => s / Math.sqrt(h)));
        const weights = scaled.map(softmax);
        const out = weights.map((row) => zeros(h).map((_, i) => row.reduce((s, w, j) => s + w * v[j][i], 0)));
        return { q, k, v, dot, scaled, weights, out };
      });
      const attnOut = x.map((_, i) => {
        const joined = zeros(d);
        heads.forEach((head, j) => joined.set(head.out[i], j * h));
        return this.linear(`${p}.proj`, joined);
      });
      const mid = x.map((row, i) => add(row, attnOut[i]));
      const hidden = mid.map((row) => this.linear(`${p}.up`, this.norm(`${p}.ln2`, row)).map(gelu));
      const mlpOut = hidden.map((row) => this.linear(`${p}.down`, row));
      const output = mid.map((row, i) => add(row, mlpOut[i]));
      traces.push({ input: x, heads, attnOut, mid, hidden, mlpOut, output });
      x = output;
    }
    return { layers: traces, output: x.map((row) => this.norm(`${name}.ln`, row)) };
  }

  run(events: EventInput[], profile: ModelToken[]): Trace {
    const embeds = events.map((event) => event.tokens.map((token) => this.embed(token)));
    const encoded = embeds.map((rows) => this.encode("event", rows.map((row) => row.sum), null));
    const profileEmbeds = profile.map((token) => this.embed(token));
    const profileTrace = this.encode("profile", profileEmbeds.map((row) => row.sum), profile.map((token) => token.t ?? 0));
    const zt = events.map((event) => this.linear("cal2", this.linear("cal1", Float32Array.from(event.calendar)).map(gelu)));
    const z = [profileTrace.output[0], ...encoded.map((trace, i) => add(trace.output[0], zt[i]))];
    const history = this.encode("history", z, [0, ...events.map((event) => event.t)]);
    return { embeds, events: encoded, profileEmbeds, profile: profileTrace, zt, history };
  }

  /** MLM head: concat(ẑ_e at the token, z_h at its [EVT], z_h at [USR]) → d → scores against E. */
  predict(trace: Trace, event: number, token: number): Prediction {
    const { d, vocab } = this.meta;
    const local = trace.events[event].output[token];
    const eventVec = trace.history.output[event + 1];
    const user = trace.history.output[0];
    const joined = zeros(3 * d);
    [local, eventVec, user].forEach((vec, i) => joined.set(vec, i * d));
    const hidden = this.linear("head", joined);
    const logits = vocab.map((_, id) => dotProduct(hidden, this.row(id)));
    const probs = softmax(logits);
    const top = vocab.map((name, id) => ({ token: name, p: probs[id], logit: logits[id] })).sort((a, b) => b.p - a.p);
    return { local, event: eventVec, user, hidden, top, p: (name) => probs[this.id(name)] };
  }
}
