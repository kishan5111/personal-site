// Data and maths behind the PRAGMA visualizer (arXiv:2604.08649v2).
// Everything numeric here is either copied from the paper or computed with the
// paper's formulas. The user record is synthetic, as in the paper's own figures.

export type ValueType = "num" | "cat" | "text";
export type TokenKind = ValueType | "key" | "special" | "time" | "mask";

export interface Field {
  key: string;
  raw: string;
  type: ValueType;
  /** Subword split for text values. */
  subwords?: string[];
  /** Profile state only: timestamp of a life-long event. */
  lifelongTs?: string;
}

export interface RecordEvent {
  source: "transactions" | "app" | "trading" | "communication";
  ts: string;
  fields: Field[];
}

export interface Pair {
  key: string;
  value: string;
  type: ValueType;
  /** Position of the value token within its field (not across fields). */
  pos: number;
  field: Field;
}

export type StageId = "record" | "tokens" | "embed" | "profile" | "event" | "history" | "head";
export type Mode = "mlm" | "probe" | "lora";

export const STAGES: { id: StageId; label: string }[] = [
  { id: "record", label: "User record" },
  { id: "tokens", label: "Tokenisation" },
  { id: "embed", label: "Token embedding" },
  { id: "event", label: "Event Encoder" },
  { id: "profile", label: "Profile State Encoder" },
  { id: "history", label: "History Encoder" },
  { id: "head", label: "Head" },
];

export const EVAL_POINT = "2025-03-14T18:00:00Z";

export const EVENTS: RecordEvent[] = [
  {
    source: "transactions",
    ts: "2025-03-10T08:14:05Z",
    fields: [
      { key: "Type", raw: "topup", type: "cat" },
      { key: "Direction", raw: "in", type: "cat" },
      { key: "Amount", raw: "500.00", type: "num" },
      { key: "Currency", raw: "gbp", type: "cat" },
      { key: "Fee", raw: "0.00", type: "num" },
    ],
  },
  {
    // Same fields as the event in Figure 3 of the paper.
    source: "transactions",
    ts: "2025-03-12T12:19:54Z",
    fields: [
      { key: "Type", raw: "card_payment", type: "cat" },
      { key: "Direction", raw: "out", type: "cat" },
      { key: "Amount", raw: "14.99", type: "num" },
      { key: "Currency", raw: "gbp", type: "cat" },
      { key: "Fee", raw: "0.00", type: "num" },
      { key: "Description", raw: "metal plan", type: "text", subwords: ["met", "al", "plan"] },
      { key: "MCC", raw: "6012", type: "cat" },
    ],
  },
  {
    source: "communication",
    ts: "2025-03-12T12:21:11Z",
    fields: [
      { key: "Type", raw: "message_sent", type: "cat" },
      { key: "Channel", raw: "email", type: "cat" },
    ],
  },
  {
    source: "trading",
    ts: "2025-03-14T09:30:42Z",
    fields: [
      { key: "Type", raw: "trade", type: "cat" },
      { key: "Direction", raw: "out", type: "cat" },
      { key: "Symbol", raw: "AAPL", type: "cat" },
      { key: "Amount", raw: "250.00", type: "num" },
      { key: "Currency", raw: "usd", type: "cat" },
    ],
  },
  {
    source: "app",
    ts: "2025-03-14T17:58:43Z",
    fields: [
      { key: "Type", raw: "screen_view", type: "cat" },
      { key: "Screen", raw: "analytics", type: "cat" },
    ],
  },
];

export const PROFILE: Field[] = [
  { key: "Plan", raw: "metal", type: "cat" },
  { key: "Region", raw: "uk", type: "cat" },
  { key: "Currency", raw: "gbp", type: "cat" },
  { key: "Balance quantile", raw: "q8", type: "cat" },
  { key: "Insurance", raw: "none", type: "cat" },
  { key: "Lifelong", raw: "first_topup", type: "cat", lifelongTs: "2022-11-02T12:09:04Z" },
  { key: "Lifelong", raw: "first_card_payment", type: "cat", lifelongTs: "2022-11-05T19:41:30Z" },
];

/** Soft logarithm from §2.2: near-linear for small t, logarithmic for large t. */
export const softLog = (seconds: number) => 8 * Math.log(1 + seconds / 8);

export const secondsBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 1000;

// Abramowitz-Stegun 7.1.26 approximation of erf (max error 1.5e-7).
export const erf = (x: number) => {
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-a * a));
};

const normalCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

// Toy bucket boundaries. The real ones are learned from Revolut's training data
// and are not published. We assume amounts are log-normal, with parameters chosen
// so that 14.99 lands in perc_24 as in Figure 3 of the paper.
export const TOY_MU = 3.791;
export const TOY_SIGMA = 1.5;

export const amountPercentile = (amount: number) =>
  amount <= 0 ? 0 : normalCdf((Math.log(amount) - TOY_MU) / TOY_SIGMA);

/** perc_0 is the extra bucket reserved for exactly zero (§2.2). */
export const percentileBucket = (amount: number) =>
  amount === 0 ? 0 : Math.min(100, Math.max(1, Math.ceil(100 * amountPercentile(amount))));

const valueTokens = (field: Field) => {
  if (field.type === "num") return [`perc_${percentileBucket(Number(field.raw))}`];
  if (field.type === "text") return field.subwords ?? [field.raw];
  return [field.raw];
};

/** One key token per value token: keys are replicated for multi-token values (§2.3.1). */
export const toPairs = (fields: Field[]): Pair[] =>
  fields.flatMap((field) =>
    valueTokens(field).map((value, pos) => ({ key: field.key, value, type: field.type, pos, field })),
  );

/** The pair masked in the overview's pre-training example: Amount when the event has one. */
export const maskedPairIndex = (pairs: Pair[]) => {
  const amount = pairs.findIndex((pair) => pair.key === "Amount");
  return amount >= 0 ? amount : pairs.length - 1;
};

export const LAST_EVENT_TS = EVENTS[EVENTS.length - 1].ts;

/** t_e: soft-log seconds from an event to the most recent event in the history. */
export const timeToLastEvent = (event: RecordEvent) => {
  const seconds = secondsBetween(event.ts, LAST_EVENT_TS);
  return { seconds, value: softLog(seconds) };
};

/** t_a: soft-log seconds since a life-long event, 0 for ordinary profile fields. */
export const timeSinceLifelong = (field: Field) => {
  if (!field.lifelongTs) return { seconds: 0, value: 0 };
  const seconds = secondsBetween(field.lifelongTs, EVAL_POINT);
  return { seconds, value: softLog(seconds) };
};

export interface CalendarFeature {
  name: string;
  value: number;
  period: number;
  sin: number;
  cos: number;
}

/** Hour of day, day of week and day of month as fixed-period sine/cosine pairs (§2.2). */
export const calendarFeatures = (ts: string): CalendarFeature[] => {
  const date = new Date(ts);
  const raw = [
    { name: "hour of day", value: date.getUTCHours(), period: 24 },
    { name: "day of week", value: date.getUTCDay(), period: 7 },
    { name: "day of month", value: date.getUTCDate(), period: 31 },
  ];
  return raw.map((feature) => {
    const angle = (2 * Math.PI * feature.value) / feature.period;
    return { ...feature, sin: Math.sin(angle), cos: Math.cos(angle) };
  });
};

export type ModelSize = "S" | "M" | "L";

export interface ModelConfig {
  name: string;
  params: string;
  d: number;
  dffn: number;
  profileLayers: number;
  eventLayers: number;
  historyLayers: number;
  heads: number;
  gpus: string;
  trainTime: string;
}

// Table 1 and §2.4 of the paper.
export const MODELS: Record<ModelSize, ModelConfig> = {
  S: {
    name: "PRAGMA-S",
    params: "10 M",
    d: 192,
    dffn: 768,
    profileLayers: 1,
    eventLayers: 5,
    historyLayers: 2,
    heads: 3,
    gpus: "16× H100",
    trainTime: "about 2 days",
  },
  M: {
    name: "PRAGMA-M",
    params: "100 M",
    d: 512,
    dffn: 2048,
    profileLayers: 3,
    eventLayers: 16,
    historyLayers: 6,
    heads: 8,
    gpus: "16× H100",
    trainTime: "roughly 2 weeks",
  },
  L: {
    name: "PRAGMA-L",
    params: "1 B",
    d: 1024,
    dffn: 4096,
    profileLayers: 9,
    eventLayers: 45,
    historyLayers: 18,
    heads: 16,
    gpus: "32× H100",
    trainTime: "roughly 2 weeks",
  },
};

export const VALUE_VOCAB = 28_000;
export const KEY_VOCAB = 60;

/**
 * Our back-of-envelope parameter estimate (the paper reports only totals):
 * 4·d² for attention plus 2·d·d_ffn for the MLP per layer, and a (keys + values) × d
 * embedding table. Biases, norms, the calendar MLP and the heads are ignored.
 */
export const estimateParams = (model: ModelConfig) => {
  const perLayer = 4 * model.d ** 2 + 2 * model.d * model.dffn;
  const parts = [
    { name: "Event Encoder", value: perLayer * model.eventLayers },
    { name: "History Encoder", value: perLayer * model.historyLayers },
    { name: "Profile State Encoder", value: perLayer * model.profileLayers },
    { name: "Embedding table", value: (VALUE_VOCAB + KEY_VOCAB) * model.d },
  ];
  return { parts, total: parts.reduce((sum, part) => sum + part.value, 0) };
};

/** Small deterministic RNG so masking examples are reproducible per seed. */
export const mulberry32 = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const formatDuration = (seconds: number) => {
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} h`;
  if (seconds < 86400 * 365) return `${(seconds / 86400).toFixed(1)} days`;
  return `${(seconds / (86400 * 365)).toFixed(2)} years`;
};

export const formatTs = (ts: string) => ts.replace("T", " ").replace("Z", "");
