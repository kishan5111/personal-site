import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  EVAL_POINT,
  EVENTS,
  KEY_VOCAB,
  PROFILE,
  TOY_MU,
  TOY_SIGMA,
  VALUE_VOCAB,
  amountPercentile,
  calendarFeatures,
  formatDuration,
  formatTs,
  mulberry32,
  percentileBucket,
  softLog,
  timeSinceLifelong,
  timeToLastEvent,
  toPairs,
  type Mode,
  type ModelConfig,
} from "@/lib/pragma";
import { AttentionGrid, Block, Formula, Legend, M, PaperFacts, Segmented, Tok } from "./ui";

export interface StageProps {
  model: ModelConfig;
  mode: Mode;
  selected: number;
  onSelectEvent: (index: number) => void;
}

const fmt = (value: number, digits = 2) => value.toFixed(digits);

const EventPicker = ({ selected, onSelectEvent }: Pick<StageProps, "selected" | "onSelectEvent">) => (
  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
    <span className="text-xs text-muted-foreground">Showing</span>
    {EVENTS.map((event, index) => (
      <button
        key={event.ts}
        type="button"
        aria-pressed={index === selected}
        onClick={() => onSelectEvent(index)}
        className={cn(
          "border-b pb-0.5 text-xs transition-colors",
          index === selected
            ? "border-[var(--pv-accent)] font-medium text-foreground"
            : "border-transparent text-muted-foreground hover:text-foreground",
        )}
      >
        Event {index + 1} · {event.fields[0].raw}
      </button>
    ))}
  </div>
);

/* 1. User record */

export const RecordStage = ({ selected, onSelectEvent }: StageProps) => (
  <div className="pv-stage">
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Block title="Profile state" note="snapshot at the evaluation point">
        <ul className="space-y-1.5 text-sm">
          {PROFILE.map((field) => (
            <li key={field.raw} className="flex flex-wrap items-center gap-1.5">
              <Tok kind="key">{field.key}</Tok>
              <Tok kind="cat">{field.raw}</Tok>
              {field.lifelongTs && (
                <span className="text-xs text-muted-foreground">at {formatTs(field.lifelongTs)}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Life-long events keep their own timestamp. They record milestones, such as the first
          top-up, that would otherwise be lost when a long history is truncated.
        </p>
      </Block>

      <Block title="Event history" note="click an event to follow it through the model">
        <ol className="space-y-2">
          {EVENTS.map((event, index) => (
            <li key={event.ts}>
              <button
                type="button"
                aria-pressed={index === selected}
                onClick={() => onSelectEvent(index)}
                className={cn(
                  "w-full border-l-2 px-3 py-2 text-left transition-colors",
                  index === selected
                    ? "border-[var(--pv-accent)] bg-[var(--pv-wash)]"
                    : "border-transparent hover:border-foreground/30",
                )}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Event {index + 1}</span>
                  <Tok kind="time">{formatTs(event.ts)}</Tok>
                  <span>source: {event.source}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                  {event.fields.map((field) => (
                    <span key={field.key} className="inline-flex items-center gap-1">
                      <Tok kind="key">{field.key}</Tok>
                      <Tok kind={field.type}>{field.raw}</Tok>
                    </span>
                  ))}
                </div>
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex items-center gap-2 border-t border-dashed border-border pt-3 text-xs text-muted-foreground">
          <Tok kind="time">{formatTs(EVAL_POINT)}</Tok>
          Evaluation point. The model only sees what happened before it.
        </div>
      </Block>
    </div>

    <Legend kinds={["key", "cat", "num", "text", "time"]} />

    <PaperFacts
      items={[
        {
          text: "Events and profile attributes share one format: a timestamp plus a set of key–value pairs.",
          ref: "§2.1, Fig. 2",
        },
        {
          text: "Events come from four source groups (transactions, app, trading, communication), and each source has its own set of keys.",
          ref: "§2.1.1",
        },
        {
          text: "Pre-training data: 26 M user records from 111 countries, 24 B events, 207 B tokens, covering 25 months from 2023 to 2025.",
          ref: "§2.1, §2.1.3",
        },
        {
          text: "This record is synthetic, like the examples in the paper's figures. Event 2 uses the same fields as the paper's Figure 3.",
          ref: "ours",
        },
      ]}
    />
  </div>
);

/* 2. Tokenisation */

const SoftLogExplorer = () => {
  const [exponent, setExponent] = useState(Math.log10(77));
  const seconds = 10 ** exponent;
  const width = 520;
  const height = 170;
  const pad = { left: 34, right: 10, top: 10, bottom: 24 };
  const xMin = -1;
  const xMax = 8.5;
  const yMax = softLog(10 ** xMax);
  const px = (x: number) => pad.left + ((x - xMin) / (xMax - xMin)) * (width - pad.left - pad.right);
  const py = (y: number) => height - pad.bottom - (y / yMax) * (height - pad.top - pad.bottom);
  const curve = Array.from({ length: 96 }, (_, index) => {
    const x = xMin + (index / 95) * (xMax - xMin);
    return `${index === 0 ? "M" : "L"}${px(x).toFixed(1)} ${py(softLog(10 ** x)).toFixed(1)}`;
  }).join(" ");
  const marks = [
    { label: "1 s", t: 1 },
    { label: "1 min", t: 60 },
    { label: "1 h", t: 3600 },
    { label: "1 day", t: 86400 },
    { label: "30 d", t: 2592000 },
    { label: "1 yr", t: 31536000 },
  ];

  return (
    <Block title="Soft logarithm of elapsed time" note="drag to change t">
      <Formula>f(t) = 8 · ln(1 + t / 8), with t in seconds</Formula>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full max-w-[560px]" role="img" aria-label="Soft-log curve">
        <line x1={pad.left} y1={py(0)} x2={width - pad.right} y2={py(0)} stroke="hsl(var(--border))" />
        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={py(0)} stroke="hsl(var(--border))" />
        {[0, 50, 100].map((tick) => (
          <text key={tick} x={pad.left - 6} y={py(tick) + 3} textAnchor="end" fontSize={10} fill="hsl(var(--muted-foreground))">
            {tick}
          </text>
        ))}
        {marks.map((mark) => (
          <g key={mark.label}>
            <line x1={px(Math.log10(mark.t))} y1={py(0)} x2={px(Math.log10(mark.t))} y2={py(0) + 4} stroke="hsl(var(--muted-foreground))" />
            <text x={px(Math.log10(mark.t))} y={height - 6} textAnchor="middle" fontSize={10} fill="hsl(var(--muted-foreground))">
              {mark.label}
            </text>
          </g>
        ))}
        <path d={curve} fill="none" stroke="var(--pv-accent)" strokeWidth={2} />
        <line x1={px(exponent)} y1={py(0)} x2={px(exponent)} y2={py(softLog(seconds))} stroke="hsl(var(--foreground))" strokeDasharray="3 3" />
        <circle cx={px(exponent)} cy={py(softLog(seconds))} r={4.5} fill="hsl(var(--foreground))" />
      </svg>
      <input
        type="range"
        min={xMin}
        max={xMax}
        step={0.01}
        value={exponent}
        onChange={(event) => setExponent(Number(event.target.value))}
        aria-label="Elapsed time"
        className="mt-1 w-full max-w-[560px] accent-[var(--pv-accent)]"
      />
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 font-mono text-sm text-foreground">
        <span>t = {formatDuration(seconds)}</span>
        <span>f(t) = {fmt(softLog(seconds))}</span>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Below about 8 seconds the curve is nearly linear, so events 2 s and 3 s apart get clearly
        different values ({fmt(softLog(2))} and {fmt(softLog(3))}). For long gaps it grows
        logarithmically: one year maps to {fmt(softLog(31536000))} and two years to{" "}
        {fmt(softLog(63072000))}, a difference of only {fmt(softLog(63072000) - softLog(31536000))}.
      </p>
    </Block>
  );
};

const BucketExplorer = () => {
  const [exponent, setExponent] = useState(Math.log10(14.99));
  const [isZero, setIsZero] = useState(false);
  const amount = isZero ? 0 : Number((10 ** exponent).toFixed(2));
  const percentile = amountPercentile(amount);
  const bucket = percentileBucket(amount);

  return (
    <Block title="Numbers become percentile buckets" note="toy boundaries, see note">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="range"
          min={-2}
          max={4}
          step={0.01}
          value={exponent}
          disabled={isZero}
          onChange={(event) => setExponent(Number(event.target.value))}
          aria-label="Amount"
          className="w-full max-w-[360px] accent-[var(--pv-accent)]"
        />
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={isZero} onChange={(event) => setIsZero(event.target.checked)} />
          exactly 0.00
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <Tok kind="key">Amount</Tok>
        <span className="font-mono text-foreground">{amount.toFixed(2)}</span>
        <span className="text-muted-foreground">→ percentile {fmt(percentile * 100, 1)} →</span>
        <Tok kind="num">perc_{bucket}</Tok>
      </div>
      <div className="relative mt-3 h-2 w-full max-w-[560px] bg-muted">
        <div
          className="absolute top-1/2 h-4 w-1 -translate-y-1/2 rounded bg-[var(--pv-accent)]"
          style={{ left: `${Math.min(99.5, percentile * 100)}%` }}
        />
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        The token keeps magnitude and order: a larger amount never gets a smaller bucket. Zero gets
        its own bucket, <span className="font-mono">perc_0</span>. The real boundaries are learned
        from Revolut's training data and are not published. For this demo we assume amounts are
        log-normal (μ = {TOY_MU}, σ = {TOY_SIGMA}), chosen so that 14.99 lands in{" "}
        <span className="font-mono">perc_24</span> as in the paper's Figure 3.
      </p>
    </Block>
  );
};

export const TokensStage = ({ selected, onSelectEvent }: StageProps) => {
  const event = EVENTS[selected];
  const pairs = toPairs(event.fields);
  const time = timeToLastEvent(event);
  const calendar = calendarFeatures(event.ts);

  return (
    <div className="pv-stage">
      <EventPicker selected={selected} onSelectEvent={onSelectEvent} />

      <Block
        title={`Event ${selected + 1}: every field becomes a key token and one or more value tokens`}
        note={`${event.fields.length} fields → ${pairs.length} key–value pairs`}
      >
        <div className="flex flex-wrap gap-3">
          {event.fields.map((field) => {
            const fieldPairs = pairs.filter((pair) => pair.field === field);
            return (
              <div key={field.key} className="border-l border-border pl-3">
                <Tok kind="key">{field.key}</Tok>
                <div className="my-1.5 font-mono text-sm text-foreground">{field.raw}</div>
                <div className="mb-1.5 text-[11px] text-muted-foreground">
                  {field.type === "num" ? "number" : field.type === "cat" ? "category" : "text"} ↓
                </div>
                <div className="flex gap-1">
                  {fieldPairs.map((pair) => (
                    <Tok key={pair.pos} kind={pair.type}>
                      {pair.value}
                    </Tok>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-4">
          <Legend kinds={["key", "cat", "num", "text"]} />
        </div>
      </Block>

      <Block title="The timestamp becomes two separate signals" note={formatTs(event.ts)}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              tₑ: time to the last event
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono text-foreground">{formatDuration(time.seconds)}</span>
              <span className="text-muted-foreground">→ 8·ln(1 + t/8) →</span>
              <Tok kind="time">{fmt(time.value)}</Tok>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Measured to the most recent event in the history, so the last event always gets 0.
              This number is not a token. It enters the History Encoder through RoPE.
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              xₜ: calendar features
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              {calendar.map((feature) => (
                <span key={feature.name} className="inline-flex items-center gap-1.5">
                  <span className="text-muted-foreground">{feature.name}</span>
                  <Tok kind="time">{feature.value}</Tok>
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              These capture daily and weekly cycles. They are added to the event after the Event
              Encoder. Day of week counts from Sunday = 0.
            </p>
          </div>
        </div>
      </Block>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SoftLogExplorer />
        <BucketExplorer />
      </div>

      <PaperFacts
        items={[
          { text: `Each key is always one token. The key vocabulary has about ${KEY_VOCAB} tokens.`, ref: "§2.2" },
          {
            text: `Values use about ${VALUE_VOCAB.toLocaleString()} tokens: one per percentile bucket for numbers, one per category, and BPE-style subwords for text, with [UNK] for rare unseen fragments.`,
            ref: "§2.2",
          },
          {
            text: "A string field is categorical when its number of unique values is below a threshold, and textual otherwise. Categoricals such as merchant category codes (MCC) are kept as single tokens.",
            ref: "§2.2",
          },
          {
            text: "Why not serialise events as text for a standard LLM? Field names and delimiters would each cost several subword tokens, and numbers would split into digit fragments that lose magnitude and order.",
            ref: "§1",
          },
          { text: "An event is truncated to at most 24 tokens, which affects only 0.01% of events.", ref: "§2.4" },
        ]}
      />
    </div>
  );
};

/* 3. Token embedding */

const sinusoid = (pos: number, dim: number, d: number) => {
  const angle = pos / 10000 ** ((2 * Math.floor(dim / 2)) / d);
  return dim % 2 === 0 ? Math.sin(angle) : Math.cos(angle);
};

export const EmbedStage = ({ model, selected, onSelectEvent }: StageProps) => {
  const pairs = toPairs(EVENTS[selected].fields);
  const maxPos = Math.max(...pairs.map((pair) => pair.pos));

  return (
    <div className="pv-stage">
      <EventPicker selected={selected} onSelectEvent={onSelectEvent} />

      <Block
        title="Each key–value pair becomes one vector"
        note={`${pairs.length} pairs + [EVT] = ${pairs.length + 1} vectors of size d = ${model.d}`}
      >
        <Formula>x = PosEmb( E(key) + E(value) ), x ∈ ℝ^({pairs.length} × {model.d})</Formula>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3 font-medium">#</th>
                <th className="py-1.5 pr-3 font-medium">key token</th>
                <th className="py-1.5 pr-3 font-medium">value token</th>
                <th className="py-1.5 pr-3 font-medium">position in field</th>
                <th className="py-1.5 font-medium">vector</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              <tr className="border-t border-border/60">
                <td className="py-1.5 pr-3 text-muted-foreground">0</td>
                <td className="py-1.5 pr-3" colSpan={3}>
                  <Tok kind="special">[EVT]</Tok>
                  <span className="ml-2 font-sans text-muted-foreground">learnable token, prepended to every event</span>
                </td>
                <td className="py-1.5 text-muted-foreground">1 × {model.d}</td>
              </tr>
              {pairs.map((pair, index) => (
                <tr key={index} className="border-t border-border/60">
                  <td className="py-1.5 pr-3 text-muted-foreground">{index + 1}</td>
                  <td className="py-1.5 pr-3">
                    <Tok kind="key">{pair.key}</Tok>
                  </td>
                  <td className="py-1.5 pr-3">
                    <Tok kind={pair.type}>{pair.value}</Tok>
                  </td>
                  <td className="py-1.5 pr-3 text-foreground">{pair.pos}</td>
                  <td className="py-1.5 text-muted-foreground">
                    E({pair.key}) + E({pair.value}) + PE({pair.pos})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          The key is repeated for every value token, so a three-token description gives three
          pairs. Summing the two embeddings tells the model both what the field means and what it
          holds: <span className="font-mono">gbp</span> under{" "}
          <span className="font-mono">Currency</span> is a different vector from the same token
          under another key.
        </p>
      </Block>

      <Block title="Position counts inside a field, not across the event" note="static sine/cosine encoding">
        <Formula>
          PE(pos, 2i) = sin(pos / 10000^(2i/d)), PE(pos, 2i+1) = cos(pos / 10000^(2i/d)), d = {model.d}
        </Formula>
        <div className="mt-3 overflow-x-auto">
          <table className="text-left font-mono text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-4 font-medium">pos</th>
                {[0, 1, 2, 3].map((dim) => (
                  <th key={dim} className="py-1 pr-4 font-medium">
                    dim {dim}
                  </th>
                ))}
                <th className="py-1 font-medium">…</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((pos) => (
                <tr key={pos} className={cn("border-t border-border/60", pos > maxPos && "opacity-45")}>
                  <td className="py-1 pr-4 text-foreground">{pos}</td>
                  {[0, 1, 2, 3].map((dim) => (
                    <td key={dim} className="py-1 pr-4 text-foreground">
                      {fmt(sinusoid(pos, dim, model.d), 3)}
                    </td>
                  ))}
                  <td className="py-1 text-muted-foreground">{model.d - 4} more</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {maxPos === 0
            ? "Every value in this event is a single token, so every pair gets position 0. "
            : "The three Description tokens (met, al, plan) get positions 0, 1 and 2. Every other value is a single token at position 0. "}
          The order of fields within an event carries no position at all. Time is handled
          separately, later, through RoPE.
        </p>
      </Block>

      <PaperFacts
        items={[
          {
            text: `One shared lookup table E holds both keys and values: about ${VALUE_VOCAB.toLocaleString()} value tokens plus about ${KEY_VOCAB} key tokens, each a row of ${model.d} numbers in ${model.name}.`,
            ref: "§2.3.1, Fig. 4",
          },
          { text: "Profile state tokens are embedded the same way, with a learnable [USR] token prepended in place of [EVT].", ref: "§2.3.1" },
          {
            text: "In Figure 3 of the paper, the tokens of this event map to integer IDs such as Type → 6148 and card_payment → 27021.",
            ref: "Fig. 3",
          },
        ]}
      />
    </div>
  );
};

/* 4. Event Encoder */

const encoderFacts = (model: ModelConfig, layers: number) =>
  `${layers} bidirectional Transformer ${layers === 1 ? "layer" : "layers"} in ${model.name}: width d = ${model.d}, feed-forward ${model.dffn}, ${model.heads} attention heads, GELU, pre-norm, dropout 0.1.`;

export const EventStage = ({ model, selected, onSelectEvent }: StageProps) => {
  const tokenGroups = EVENTS.flatMap((event, index) =>
    Array.from({ length: toPairs(event.fields).length + 1 }, () => index),
  );
  const calendar = calendarFeatures(EVENTS[selected].ts);
  const selectedTokens = toPairs(EVENTS[selected].fields).length + 1;

  return (
    <div className="pv-stage">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <Block title="Who can attend to whom" note={`${tokenGroups.length} tokens, ${EVENTS.length} events`}>
          <AttentionGrid groups={tokenGroups} canAttend={(row, col) => tokenGroups[row] === tokenGroups[col]} />
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
            {EVENTS.map((event, index) => (
              <span key={event.ts}>
                Event {index + 1}: {toPairs(event.fields).length + 1} tokens
              </span>
            ))}
          </div>
        </Block>

        <Block title="Each event is encoded on its own">
          <p className="text-sm leading-6 text-muted-foreground">
            Each row and column of the grid is one token, counting the [EVT] token of every event.
            A filled cell means the row token can attend to the column token. Tokens attend in both
            directions, but only inside their own event, so the pattern is a set of separate
            blocks. Nothing crosses from one event to another at this stage.
          </p>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            The encoder returns one output vector per token and uses them in two ways:
          </p>
          <ul className="mt-2 space-y-2 text-sm leading-6 text-muted-foreground">
            <li>
              <span className="font-mono text-foreground"><M>ẑₑ</M></span>: all token outputs, kept for the
              MLM head during pre-training. For event {selected + 1} that is {selectedTokens} × {model.d}.
            </li>
            <li>
              <span className="font-mono text-foreground"><M>z′ₑ</M></span>: only the output at{" "}
              <Tok kind="special">[EVT]</Tok>, one vector of size {model.d} that summarises the
              whole event. For this history: {EVENTS.length} × {model.d}.
            </li>
          </ul>
        </Block>
      </div>

      <EventPicker selected={selected} onSelectEvent={onSelectEvent} />

      <Block title={`Calendar features are added after encoding (event ${selected + 1})`} note={formatTs(EVENTS[selected].ts)}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-4 font-medium">feature</th>
                <th className="py-1.5 pr-4 font-medium">value</th>
                <th className="py-1.5 pr-4 font-medium">period</th>
                <th className="py-1.5 pr-4 font-medium">sin(2π·value/period)</th>
                <th className="py-1.5 font-medium">cos(2π·value/period)</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs text-foreground">
              {calendar.map((feature) => (
                <tr key={feature.name} className="border-t border-border/60">
                  <td className="py-1.5 pr-4 font-sans text-muted-foreground">{feature.name}</td>
                  <td className="py-1.5 pr-4">{feature.value}</td>
                  <td className="py-1.5 pr-4">{feature.period}</td>
                  <td className="py-1.5 pr-4">{fmt(feature.sin, 3)}</td>
                  <td className="py-1.5">{fmt(feature.cos, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3">
          <Formula>
            6 numbers → 2-layer MLP → zₜ ∈ ℝ^{model.d}, then zₑ = z′ₑ + zₜ
          </Formula>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Sine and cosine make the cycle continuous: 23:00 and 00:00 end up close together. The
          periods are fixed to the calendar and are not learned. The paper names the three
          features but not the exact periods, so the 24, 7 and 31 used here are our assumption.
        </p>
      </Block>

      <PaperFacts
        items={[
          { text: encoderFacts(model, model.eventLayers), ref: "§2.3, Table 1" },
          {
            text: "This is the deepest of the three encoders in every model size (5 of 8 layers in S, 16 of 25 in M, 45 of 72 in L).",
            ref: "Table 1",
          },
          {
            text: "Events have different lengths. All event tokens are packed into one flat buffer and run through a variable-length attention kernel, with no padding. Together with dynamic batching this is 2–5× faster than a padded baseline.",
            ref: "§2.4",
          },
          { text: "Calendar features are used only for event-history entries, not for life-long events in the profile.", ref: "§2.2" },
        ]}
      />
    </div>
  );
};

/* 5. Profile State Encoder */

export const ProfileStage = ({ model }: StageProps) => {
  const pairs = toPairs(PROFILE);
  const groups = Array.from({ length: pairs.length + 1 }, () => 0);

  return (
    <div className="pv-stage">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Block title="Profile tokens and their time coordinate tₐ" note={`${pairs.length} pairs + [USR]`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">key</th>
                  <th className="py-1.5 pr-3 font-medium">value</th>
                  <th className="py-1.5 pr-3 font-medium">time since the event</th>
                  <th className="py-1.5 font-medium">tₐ = 8·ln(1 + t/8)</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                <tr className="border-t border-border/60">
                  <td className="py-1.5 pr-3" colSpan={2}>
                    <Tok kind="special">[USR]</Tok>
                  </td>
                  <td className="py-1.5 pr-3 text-muted-foreground">not a life-long event</td>
                  <td className="py-1.5 font-mono text-foreground">0</td>
                </tr>
                {pairs.map((pair) => {
                  const time = timeSinceLifelong(pair.field);
                  return (
                    <tr key={pair.value} className="border-t border-border/60">
                      <td className="py-1.5 pr-3">
                        <Tok kind="key">{pair.key}</Tok>
                      </td>
                      <td className="py-1.5 pr-3">
                        <Tok kind={pair.type}>{pair.value}</Tok>
                      </td>
                      <td className="py-1.5 pr-3 text-muted-foreground">
                        {pair.field.lifelongTs ? formatDuration(time.seconds) : "not a life-long event"}
                      </td>
                      <td className="py-1.5 font-mono text-foreground">
                        {pair.field.lifelongTs ? <Tok kind="time">{fmt(time.value)}</Tok> : "0"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Block>

        <Block title="Attention pattern" note="every token sees every token">
          <AttentionGrid groups={groups} canAttend={() => true} cell={16} />
        </Block>
      </div>

      <Block title="Output: one vector for the whole profile">
        <Formula>
          xₐ ∈ ℝ^({pairs.length + 1} × {model.d}) → Profile State Encoder → zₐ = output at [USR] ∈ ℝ^(1 × {model.d})
        </Formula>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Only the <Tok kind="special">[USR]</Tok> output moves on to the History Encoder. The time
          coordinate tₐ is measured from each life-long event to the evaluation point and enters
          attention through RoPE, in the same way tₑ does in the History Encoder (step 6 has an
          interactive view). It is kept separate from the within-field position used in the token
          embedding, because the two have different meanings and scales.
        </p>
      </Block>

      <PaperFacts
        items={[
          { text: encoderFacts(model, model.profileLayers), ref: "§2.3.2, Table 1" },
          {
            text: "Profile attributes such as plan, region or balance quantile add context that the event history alone does not contain.",
            ref: "§2.1.2",
          },
          {
            text: "High-activity users can have tens of thousands of events, so histories are truncated. Life-long events keep early milestones, such as account age, visible to the model.",
            ref: "§2.1.2",
          },
          { text: "The profile sequence is truncated to at most 200 tokens.", ref: "§2.4" },
        ]}
      />
    </div>
  );
};

/* 6. History Encoder */

const RopeExplorer = ({ model, times, labels }: { model: ModelConfig; times: number[]; labels: string[] }) => {
  const [i, setI] = useState(1);
  const [j, setJ] = useState(labels.length - 1);
  const [k, setK] = useState(Math.round(model.d / 8));
  const pairCount = model.d / 2;
  const pairIndex = Math.min(k, pairCount - 1);
  const theta = 10000 ** ((-2 * pairIndex) / model.d);
  const angleI = times[i] * theta;
  const angleJ = times[j] * theta;
  const relative = angleI - angleJ;
  const radius = 62;
  const tip = (angle: number) => ({ x: 80 + radius * Math.cos(angle), y: 80 - radius * Math.sin(angle) });
  const tipI = tip(angleI);
  const tipJ = tip(angleJ);

  const picker = (value: number, onChange: (index: number) => void, name: string) => (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
      <span className="w-14 text-xs text-muted-foreground">{name}</span>
      {labels.map((label, index) => (
        <button
          key={label}
          type="button"
          aria-pressed={index === value}
          onClick={() => onChange(index)}
          className={cn(
            "border-b pb-0.5 font-mono text-xs transition-colors",
            index === value
              ? "border-[var(--pv-accent)] font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <Block title="How time enters attention: RoPE" note="pick two positions and a dimension pair">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[auto_minmax(0,1fr)]">
        <svg viewBox="0 0 160 160" className="h-40 w-40" role="img" aria-label="Rotation of two tokens">
          <circle cx={80} cy={80} r={radius} fill="none" stroke="hsl(var(--border))" />
          <line x1={80} y1={80} x2={80 + radius} y2={80} stroke="hsl(var(--border))" strokeDasharray="3 3" />
          <line x1={80} y1={80} x2={tipI.x} y2={tipI.y} stroke="var(--pv-accent)" strokeWidth={2.5} />
          <circle cx={tipI.x} cy={tipI.y} r={4} fill="var(--pv-accent)" />
          <line x1={80} y1={80} x2={tipJ.x} y2={tipJ.y} stroke="hsl(var(--foreground))" strokeWidth={2.5} />
          <circle cx={tipJ.x} cy={tipJ.y} r={4} fill="hsl(var(--foreground))" />
        </svg>
        <div className="space-y-3">
          {picker(i, setI, "query i")}
          {picker(j, setJ, "key j")}
          <div className="flex flex-wrap items-center gap-3">
            <span className="w-14 text-xs text-muted-foreground">pair k</span>
            <input
              type="range"
              min={0}
              max={pairCount - 1}
              step={1}
              value={pairIndex}
              onChange={(event) => setK(Number(event.target.value))}
              aria-label="Dimension pair"
              className="w-full max-w-[260px] accent-[var(--pv-accent)]"
            />
            <span className="font-mono text-xs text-foreground">
              k = {pairIndex} of {pairCount}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 font-mono text-xs text-foreground sm:grid-cols-2">
            <span><M>θₖ = 10000^(−2k/d) = </M>{theta.toExponential(3)}</span>
            <span>
              <M>tᵢ = </M>{fmt(times[i])}<M>, tⱼ = </M>{fmt(times[j])}
            </span>
            <span className="text-[var(--pv-accent)]"><M>angleᵢ = tᵢ·θₖ = </M>{fmt(angleI, 3)} rad</span>
            <span><M>angleⱼ = tⱼ·θₖ = </M>{fmt(angleJ, 3)} rad</span>
            <span className="sm:col-span-2"><M>relative angle = (tᵢ − tⱼ)·θₖ = </M>{fmt(relative, 3)} rad</span>
          </div>
        </div>
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        RoPE splits each query and key vector into {pairCount} pairs of dimensions and rotates pair
        k by the angle t·θₖ. When attention takes the dot product of a query and a key, only the
        relative angle is left, so the score depends on the two tokens' content and on how far
        apart they are in soft-log time. Standard RoPE rotates by an integer position. PRAGMA
        rotates by the continuous time t. The base 10000 is the standard RoPE value. The paper
        cites RoPE without stating its base, so that number is our assumption.
      </p>
    </Block>
  );
};

export const HistoryStage = ({ model }: StageProps) => {
  const times = [0, ...EVENTS.map((event) => timeToLastEvent(event).value)];
  const labels = ["[USR]", ...EVENTS.map((_, index) => `[EVT]${index + 1}`)];
  const groups = labels.map(() => 0);

  return (
    <div className="pv-stage">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Block title="Input: one vector per event, plus the profile" note={`z = [zₐ : zₑ] ∈ ℝ^(${labels.length} × ${model.d})`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">position</th>
                  <th className="py-1.5 pr-3 font-medium">comes from</th>
                  <th className="py-1.5 pr-3 font-medium">time to last event</th>
                  <th className="py-1.5 font-medium">tₑ</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {labels.map((label, index) => (
                  <tr key={label} className="border-t border-border/60">
                    <td className="py-1.5 pr-3">
                      <Tok kind="special">{label}</Tok>
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {index === 0
                        ? "zₐ from the Profile State Encoder"
                        : `zₑ of event ${index} (${EVENTS[index - 1].fields[0].raw})`}
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {index === 0 ? "set to 0" : formatDuration(timeToLastEvent(EVENTS[index - 1]).seconds)}
                    </td>
                    <td className="py-1.5">
                      <Tok kind="time">{fmt(times[index])}</Tok>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Events 2 and 3 are 77 seconds apart, but both are about 2.2 days before the last event,
            so their tₑ values agree to two decimals. The soft logarithm keeps fine resolution only
            close to the most recent event.
          </p>
        </Block>

        <Block title="Attention pattern" note="every position sees every position">
          <AttentionGrid groups={groups} canAttend={() => true} cell={20} />
        </Block>
      </div>

      <RopeExplorer key={model.d} model={model} times={times} labels={labels} />

      <Block title="Output: the user-record representation">
        <Formula>
          zₕ ∈ ℝ^({labels.length} × {model.d}), zₕ[0] = [USR], zₕ[1] … zₕ[{EVENTS.length}] = the [EVT] positions
        </Formula>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          This is the first point where events see each other and the profile. A card payment can
          now be read in the context of the top-up before it and the plan the user is on. zₕ feeds
          the MLM head during pre-training and is the embedding used downstream.
        </p>
      </Block>

      <PaperFacts
        items={[
          { text: encoderFacts(model, model.historyLayers), ref: "§2.3.4, Table 1" },
          {
            text: "The sequence here is short because each event has already been compressed to one vector. A history of 1,000 events is 1,001 positions, however many fields the events have.",
            ref: "§2.3.4",
          },
          { text: "Users with more than 6,500 events keep only the most recent ones. Users with zero events are dropped.", ref: "§2.4" },
          {
            text: "Batches are built from users with the same number of events, so this encoder always gets a rectangular tensor with no padding.",
            ref: "§2.4",
          },
        ]}
      />
    </div>
  );
};

/* 7. Head */

type Masking = "token" | "event" | "key";

interface FlatToken {
  event: number;
  key: string;
  value: string;
  type: "num" | "cat" | "text";
}

const FLAT_TOKENS: FlatToken[] = EVENTS.flatMap((event, index) =>
  toPairs(event.fields).map((pair) => ({ event: index, key: pair.key, value: pair.value, type: pair.type })),
);

const maskedSet = (strategy: Masking, seed: number) => {
  const random = mulberry32(seed * 7919 + strategy.length);
  const masked = new Set<number>();
  if (strategy === "token") {
    FLAT_TOKENS.forEach((_, index) => {
      if (random() < 0.15) masked.add(index);
    });
    if (masked.size === 0) masked.add(Math.floor(random() * FLAT_TOKENS.length));
  } else if (strategy === "event") {
    const target = Math.floor(random() * EVENTS.length);
    FLAT_TOKENS.forEach((token, index) => {
      if (token.event === target) masked.add(index);
    });
  } else {
    const keys = [...new Set(FLAT_TOKENS.map((token) => token.key))];
    const target = keys[Math.floor(random() * keys.length)];
    FLAT_TOKENS.forEach((token, index) => {
      if (token.key === target) masked.add(index);
    });
  }
  return masked;
};

const maskingNotes: Record<Masking, string> = {
  token:
    "Token-level: every token is masked independently with probability 15%. The model fills single gaps from the rest of the event and the history.",
  event:
    "Event-level: a whole event is masked (10% probability per event in training; this demo always masks one). Nothing inside the event can help, so the model has to predict it from the other events and the profile.",
  key: "Key-level: all values of a chosen key are masked (10% probability in training; this demo always picks one key). The keys stay visible, so the model learns to predict a value given its key and the context.",
};

const MlmHead = ({ model }: { model: ModelConfig }) => {
  const [strategy, setStrategy] = useState<Masking>("token");
  const [seed, setSeed] = useState(3);
  const masked = useMemo(() => maskedSet(strategy, seed), [strategy, seed]);
  const [picked, setPicked] = useState<number | null>(null);
  const target = picked !== null && masked.has(picked) ? picked : [...masked][0];
  const token = FLAT_TOKENS[target];

  return (
    <div className="pv-stage">
      <Block title="Masking: hide tokens, then ask the model to restore them" note="click a masked token">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<Masking>
            label="Masking strategy"
            value={strategy}
            onChange={(value) => {
              setStrategy(value);
              setPicked(null);
            }}
            options={[
              { value: "token", label: "Token 15%" },
              { value: "event", label: "Event 10%" },
              { value: "key", label: "Key 10%" },
            ]}
          />
          <button
            type="button"
            onClick={() => {
              setSeed((value) => value + 1);
              setPicked(null);
            }}
            className="text-sm text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground"
          >
            Resample
          </button>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{maskingNotes[strategy]}</p>

        <div className="mt-4 space-y-2">
          {EVENTS.map((event, eventIndex) => (
            <div key={event.ts} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Tok kind="special" className={cn(eventIndex === token.event && "ring-2 ring-[var(--pv-accent)]")}>
                [EVT]{eventIndex + 1}
              </Tok>
              {FLAT_TOKENS.map((flat, index) =>
                flat.event !== eventIndex ? null : (
                  <span key={index} className="inline-flex items-center gap-1">
                    <Tok kind="key">{flat.key}</Tok>
                    {masked.has(index) ? (
                      <button type="button" onClick={() => setPicked(index)} aria-label={`Masked value of ${flat.key}`}>
                        <Tok kind="mask" className={cn(index === target && "ring-2 ring-[var(--pv-accent)] ring-offset-1 ring-offset-background")}>
                          [MASK]
                        </Tok>
                      </button>
                    ) : (
                      <Tok kind={flat.type}>{flat.value}</Tok>
                    )}
                  </span>
                ),
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Masking is applied to event tokens only, never to the profile. This demo masks value
          tokens. The paper does not say whether key tokens are also masked in the token-level and
          event-level strategies.
        </p>
      </Block>

      <Block
        title={`Predicting the selected token: ${token.key} of event ${token.event + 1}`}
        note={`answer: ${token.value}`}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[
            {
              name: "ẑₑ at the masked position",
              from: "Event Encoder",
              gives: "Local context: the other fields of the same event.",
            },
            {
              name: `zₕ at [EVT]${token.event + 1}`,
              from: "History Encoder",
              gives: "Cross-event context: what happened before and after.",
            },
            {
              name: "zₕ at [USR]",
              from: "History Encoder",
              gives: "User-level context: the profile and the history as a whole.",
            },
          ].map((source) => (
            <div key={source.name} className="border-t border-foreground/50 pt-3">
              <div className="font-mono text-sm text-foreground"><M>{source.name}</M></div>
              <div className="mt-1 text-xs text-muted-foreground">
                {source.from} · {model.d} numbers
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{source.gives}</p>
            </div>
          ))}
        </div>
        <div className="mt-3">
          <Formula>
            concat → ℝ^{3 * model.d} → linear → ℝ^{model.d} → dot product with every row of E → one
            score per vocabulary token → cross-entropy with label smoothing against "{token.value}"
          </Formula>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          The output is matched against the same embedding table E that was used for the input, so
          no separate output vocabulary matrix is needed.
        </p>
      </Block>

      <PaperFacts
        items={[
          { text: "The objective is masked modelling as in BERT: reconstruct the original tokens at the masked positions.", ref: "§2.3.5" },
          {
            text: "Three masking sources are combined: individual tokens (15%), whole events (10%) and all values of selected keys (10%).",
            ref: "§2.3.5",
          },
          {
            text: "A small fraction of selected positions is replaced with [UNK] in place of [MASK]. These positions are excluded from the loss, so they act as input dropout and reduce reliance on [MASK], which never appears at inference.",
            ref: "§2.3.5",
          },
          {
            text: `Pre-training ${model.name} used ${model.gpus} GPUs with bf16 mixed precision and the Muon optimiser combined with AdamW, and took ${model.trainTime}.`,
            ref: "§2.4",
          },
        ]}
      />
    </div>
  );
};

type ProbeInput = "usr" | "evt" | "both";

const ProbeHead = ({ model }: { model: ModelConfig }) => {
  const [input, setInput] = useState<ProbeInput>("usr");
  const dims = input === "both" ? 2 * model.d : model.d;
  const description: Record<ProbeInput, string> = {
    usr: "zₕ at [USR]",
    evt: `zₕ at the final [EVT] (event ${EVENTS.length})`,
    both: `zₕ at [USR] and at the final [EVT], concatenated`,
  };

  return (
    <div className="pv-stage">
      <Block title="Embedding probe: freeze the backbone, train only a linear model" note="choose the embedding">
        <Segmented<ProbeInput>
          label="Probe input"
          value={input}
          onChange={setInput}
          options={[
            { value: "usr", label: "[USR]" },
            { value: "evt", label: "final [EVT]" },
            { value: "both", label: "both" },
          ]}
        />
        <ol className="mt-4 space-y-2 text-sm leading-6 text-muted-foreground">
          <li>1. Run each record through the frozen backbone once.</li>
          <li>
            2. Take {description[input]}: a fixed vector of{" "}
            <span className="font-mono text-foreground">{dims}</span> numbers per record.
          </li>
          <li>3. Standard-scale the embeddings, because the architecture is pre-norm.</li>
          <li>4. Fit logistic or linear regression on the training split with L-BFGS.</li>
        </ol>
        <div className="mt-3">
          <Formula>prediction = w · scale(embedding) + b, with {dims} weights and 1 bias trained per output</Formula>
        </div>
      </Block>
      <PaperFacts
        items={[
          { text: "The paper evaluates the [USR] token, the final [EVT] token, and a combination of both.", ref: "§3.1.1" },
          { text: "Fitting a probe typically takes a couple of minutes and is robust to hyper-parameters.", ref: "§3.1.1" },
          {
            text: "Probing is used for fast iteration: to check whether a new feature helps, to pick a checkpoint, or to decide whether a task is worth fine-tuning for.",
            ref: "§3.1.1",
          },
        ]}
      />
    </div>
  );
};

const LoraHead = ({ model }: { model: ModelConfig }) => {
  const rank = 8;
  const full = model.d * model.d;
  const lora = 2 * rank * model.d;

  return (
    <div className="pv-stage">
      <Block title="LoRA: train small low-rank updates, keep the backbone frozen" note="rank 8, α = 8">
        <Formula>W′ = W + (α / r) · B · A, with A ∈ ℝ^(r × d), B ∈ ℝ^(d × r), r = 8, α = 8</Formula>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="border-t border-foreground/50 pt-3">
            <div className="text-xs text-muted-foreground">One d × d projection in {model.name}, frozen</div>
            <div className="mt-1 font-mono text-lg text-foreground">{full.toLocaleString()} weights</div>
            <div className="mt-2 h-2 bg-muted-foreground/40" />
          </div>
          <div className="border-t border-foreground/50 pt-3">
            <div className="text-xs text-muted-foreground">Its LoRA update A and B, trained</div>
            <div className="mt-1 font-mono text-lg text-foreground">
              {lora.toLocaleString()} weights ({fmt((100 * lora) / full, 1)}%)
            </div>
            <div className="mt-2 h-2 bg-muted">
              <div className="h-2 bg-[var(--pv-accent)]" style={{ width: `${(100 * lora) / full}%` }} />
            </div>
          </div>
        </div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          The count above is 2·r·d = 2 · {rank} · {model.d} for a single {model.d} × {model.d}{" "}
          matrix. A task-specific head on top of zₕ is trained together with the adapters.
        </p>
      </Block>
      <PaperFacts
        items={[
          { text: "LoRA is applied to the query, key and value projections and to the MLP layers of the encoder layers.", ref: "§3.1.2" },
          { text: "In total about 2–4% of the model's weights are updated. The rest of the backbone stays frozen, which reduces the risk of catastrophic forgetting.", ref: "§2.3.5, §3.1.2" },
          { text: "Rank 8 with α = 8 is the default. On smaller datasets the rank is swept over 4, 8 and 16.", ref: "§3.1.2" },
          {
            text: "Fine-tuning uses the Adam optimiser, typically takes one-eighth of the pre-training wall-clock time, and converges in 12 hours to a few days.",
            ref: "§3.1.2",
          },
        ]}
      />
    </div>
  );
};

export const HeadStage = ({ model, mode }: StageProps) => {
  if (mode === "mlm") return <MlmHead model={model} />;
  if (mode === "probe") return <ProbeHead model={model} />;
  return <LoraHead model={model} />;
};
