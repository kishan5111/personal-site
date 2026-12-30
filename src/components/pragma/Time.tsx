// Everything about time: the soft logarithm, the rotation it drives (RoPE) and the calendar features.
import type { ReactNode } from "react";
import { formatDuration, formatTs, softLog, type CalendarFeature } from "@/lib/pragma";
import { rotatePairs, type EncoderTrace, type Vec } from "@/lib/pragma-model";
import { cn } from "@/lib/utils";
import { BG, INK, K, MONO, MUTED, Q, RULE, TIME, pressable } from "./flow";
import { Strip } from "./shared";

export interface Moment {
  name: string;
  seconds: number;
  t: number;
}
export type TimeTab = "log" | "rope";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const calendarText = (c: CalendarFeature, i: number) => (i === 1 ? WEEKDAYS[c.value] : i === 0 ? `${c.value}:00` : `day ${c.value}`);
/** Longest soft-log time on the scale, a little over two years. */
const T_MAX = softLog(800 * 86400);

/** Slider position ↔ seconds, log scale from one minute to 90 days. */
const toSlider = (seconds: number) => Math.log(Math.max(60, seconds) / 60) / Math.log((90 * 86400) / 60);
const fromSlider = (value: number) => 60 * ((90 * 86400) / 60) ** value;

const Clock = ({ x, y, r, sin, cos }: { x: number; y: number; r: number; sin: number; cos: number }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill={BG} stroke={RULE} strokeWidth={1.3} />
    <path d={`M${x} ${y}L${x + r * sin} ${y - r * cos}`} stroke={TIME} strokeWidth={1.8} />
    <circle cx={x + r * sin} cy={y - r * cos} r={r > 16 ? 3 : 2.4} fill={TIME} />
  </g>
);

const Frame = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <rect className="pv-press-frame" x={x} y={y} width={w} height={h} rx={7} fill={TIME} fillOpacity={0.07} stroke={TIME} strokeOpacity={0.45} />
);

/** Overview: calendar features on their way to the ⊕ after the Event Encoder. */
export const CalendarCard = ({ x, y, plusX, plusY, calendar, onOpen }: { x: number; y: number; plusX: number; plusY: number; calendar: CalendarFeature[]; onOpen: () => void }) => (
  <g {...pressable("Open the calendar features", onOpen)}>
    <path d={`M${plusX} ${y}V${plusY + 10}`} stroke={TIME} strokeWidth={1.6} fill="none" />
    <path d={`M${plusX - 4} ${plusY + 16}l4 -6 4 6`} stroke={TIME} strokeWidth={1.6} fill="none" />
    <Frame x={x} y={y} w={164} h={96} />
    <text x={x + 12} y={y + 19} fontSize={13} fontWeight={600} fill={INK} className="pv-press-text">Calendar</text>
    {calendar.map((c, i) => (
      <g key={c.name}>
        <Clock x={x + 30 + i * 52} y={y + 43} r={13} sin={c.sin} cos={c.cos} />
        <text x={x + 30 + i * 52} y={y + 70} fontSize={10} fontFamily={MONO} fill={INK} textAnchor="middle">{calendarText(c, i)}</text>
      </g>
    ))}
    <text x={x + 82} y={y + 87} fontSize={10.5} fill={MUTED} textAnchor="middle">sin, cos → MLP → added</text>
  </g>
);

/** Overview: time to the latest event, squeezed by the soft log, then used as a rotation angle. */
export const TimeCard = ({ x, y, w, into, moments, selected, onOpen }: { x: number; y: number; w: number; into: number; moments: Moment[]; selected: number; onOpen: (tab: TimeTab) => void }) => {
  const left = x + 14;
  const span = w - 144;
  const max = Math.max(1, ...moments.map((m) => m.seconds));
  const cx = x + w - 46;
  const angle = moments[selected].t * 0.01;
  return (
    <g>
      <path d={`M${cx} ${y}V${into + 5}`} stroke={TIME} strokeWidth={1.6} />
      <path d={`M${cx - 4} ${into + 11}l4 -6 4 6`} stroke={TIME} strokeWidth={1.6} fill="none" />
      <Frame x={x} y={y} w={w} h={96} />
      <g {...pressable("Open the soft-log time", () => onOpen("log"))}>
        <rect x={x} y={y} width={w - 96} height={96} fill="transparent" />
        <text x={left} y={y + 19} fontSize={13} fontWeight={600} fill={INK} className="pv-press-text">
          Time <tspan dx={5} fontSize={11.5} fontWeight={500} fontFamily={MONO} fill={TIME}>t = 8·ln(1 + s/8)</tspan>
        </text>
        {[["s", 38], ["t", 74]].map(([name, dy]) => (
          <g key={name}>
            <path d={`M${left + 14} ${y + Number(dy)}h${span}`} stroke={MUTED} strokeOpacity={0.6} />
            <text x={left} y={y + Number(dy) + 4} fontSize={11.5} fontFamily={MONO} fill={INK}>{name}</text>
          </g>
        ))}
        {moments.map((m, i) => {
          const a = left + 14 + (span * m.seconds) / max;
          const b = left + 14 + (span * m.t) / softLog(max);
          return (
            <g key={m.name} opacity={i === selected ? 1 : 0.5}>
              <path d={`M${a} ${y + 38}L${b} ${y + 74}`} stroke={TIME} strokeWidth={i === selected ? 1.8 : 1} />
              <circle cx={a} cy={y + 38} r={3} fill={TIME} />
              <circle cx={b} cy={y + 74} r={3} fill={TIME} />
            </g>
          );
        })}
        <text x={left + 14} y={y + 89} fontSize={9.5} fill={MUTED}>latest</text>
        <text x={left + 14 + span} y={y + 89} fontSize={9.5} fill={MUTED} textAnchor="end">oldest</text>
      </g>
      <g {...pressable("Open RoPE", () => onOpen("rope"))}>
        <rect x={x + w - 92} y={y} width={92} height={96} fill="transparent" />
        <text x={cx} y={y + 19} fontSize={13} fontWeight={600} fill={INK} textAnchor="middle" className="pv-press-text">RoPE</text>
        <circle cx={cx} cy={y + 47} r={19} fill={BG} stroke={RULE} strokeWidth={1.3} />
        <path d={`M${cx} ${y + 47}h19`} stroke={MUTED} strokeWidth={1.4} strokeDasharray="2 2.5" />
        <path d={`M${cx} ${y + 47}L${cx + 19 * Math.cos(angle)} ${y + 47 - 19 * Math.sin(angle)}`} stroke={TIME} strokeWidth={2} />
        <path d={`M${cx + 9} ${y + 47}A9 9 0 0 0 ${cx + 9 * Math.cos(angle)} ${y + 47 - 9 * Math.sin(angle)}`} stroke={TIME} fill="none" />
        <text x={cx} y={y + 87} fontSize={10.5} fill={MUTED} textAnchor="middle">turns Q and K</text>
      </g>
    </g>
  );
};

/* Panels */

const Small = ({ children }: { children: ReactNode }) => <p className="text-[13px] leading-[1.6] text-muted-foreground">{children}</p>;

export const CalendarPanel = ({ ts, calendar, before, zt, after }: { ts: string; calendar: CalendarFeature[]; before: Vec; zt: Vec; after: Vec }) => (
  <>
    <Small>Some habits follow the clock and the calendar: salary on day 25, coffee at 8:00. So hour, weekday and day of month are placed on circles, where 23:00 sits next to 0:00.</Small>
    <div className="my-3 font-mono text-[13px] font-semibold text-foreground">{formatTs(ts)}</div>
    <div className="mb-3 grid grid-cols-3 gap-2">
      {calendar.map((c, i) => (
        <div key={c.name} className="text-center">
          <svg viewBox="-26 -26 52 52" className="mx-auto h-[70px] w-[70px]" role="img" aria-label={`${c.name}: sin ${c.sin.toFixed(2)}, cos ${c.cos.toFixed(2)}`}>
            <Clock x={0} y={0} r={20} sin={c.sin} cos={c.cos} />
          </svg>
          <div className="text-[13px] font-semibold text-foreground">{calendarText(c, i)}</div>
          <div className="font-mono text-[10.5px] text-muted-foreground">sin {c.sin.toFixed(2)}<br />cos {c.cos.toFixed(2)}</div>
        </div>
      ))}
    </div>
    {([["Event Encoder, [EVT]", "z′ₑ", before], ["+ calendar, 6 → 2-layer MLP → 48", "zₜ", zt], ["= into the History Encoder", "zₑ", after]] as const).map(([label, note, vec]) => (
      <div key={note} className="mb-2">
        <div className="mb-1 flex justify-between font-mono text-[11px] text-foreground"><span>{label}</span><span className="text-muted-foreground">{note}</span></div>
        <Strip vec={vec} />
      </div>
    ))}
    <Small>Only events get this. Profile milestones do not.</Small>
  </>
);

const chip = (on: boolean) =>
  cn("rounded px-1.5 py-0.5 font-mono text-[11.5px] transition-colors", on ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground");

const TICKS: [string, number][] = [["1 s", 1], ["1 min", 60], ["1 hour", 3600], ["1 day", 86400], ["1 month", 30 * 86400], ["1 year", 365 * 86400]];

const SoftLog = ({ moments, selected, onSelect, onAge, origin }: { moments: Moment[]; selected: number; onSelect: (i: number) => void; onAge?: (seconds: number) => void; origin: string }) => {
  const now = moments[selected];
  const max = Math.max(86400, ...moments.map((m) => m.seconds));
  const X = (share: number) => 20 + 640 * share;
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="font-mono text-[17px] font-semibold text-[var(--pv-time)]">t = 8 · ln(1 + s / 8)</div>
        <div className="font-mono text-[12.5px] text-foreground">
          {now.name}: 8 · ln(1 + {Math.round(now.seconds).toLocaleString("en-US")} / 8) = <b>{now.t.toFixed(1)}</b>
        </div>
      </div>
      <svg viewBox="0 0 680 206" className="mt-3 block w-full" role="img" aria-label="Seconds on a linear scale mapped to soft-log time">
        <text x={20} y={13} fontSize={12} fontWeight={600} fill={INK}>s, plain seconds {origin}</text>
        <path d="M20 46H660" stroke={MUTED} />
        <path d="M20 146H660" stroke={MUTED} />
        <text x={660} y={13} fontSize={11} fill={MUTED} textAnchor="end">full width = {formatDuration(max)}</text>
        {TICKS.map(([name, s]) => (
          <g key={name}>
            <path d={`M${X(softLog(s) / T_MAX)} 146v6`} stroke={MUTED} />
            <text x={X(softLog(s) / T_MAX)} y={165} fontSize={11} fill={INK} textAnchor="middle">{name}</text>
            <text x={X(softLog(s) / T_MAX)} y={179} fontSize={10.5} fontFamily={MONO} fill={MUTED} textAnchor="middle">{softLog(s).toFixed(1)}</text>
          </g>
        ))}
        <text x={20} y={202} fontSize={12} fontWeight={600} fill={INK}>t, after the soft log</text>
        {/* one minute and one hour, for comparison */}
        {[60, 3600].map((s) => <path key={s} d={`M${X(s / max)} 46L${X(softLog(s) / T_MAX)} 146`} stroke={MUTED} strokeDasharray="3 3" strokeOpacity={0.7} />)}
        {moments.map((m, i) => (
          <g key={m.name} {...pressable(`Select ${m.name}`, () => onSelect(i))} opacity={i === selected ? 1 : 0.55}>
            <path d={`M${X(m.seconds / max)} 46L${X(m.t / T_MAX)} 146`} stroke="transparent" strokeWidth={10} />
            <path d={`M${X(m.seconds / max)} 46L${X(m.t / T_MAX)} 146`} stroke={TIME} strokeWidth={i === selected ? 2.5 : 1.3} />
            <circle cx={X(m.seconds / max)} cy={46} r={i === selected ? 5.5 : 4} fill={TIME} />
            <circle cx={X(m.t / T_MAX)} cy={146} r={i === selected ? 5.5 : 4} fill={TIME} />
            {i === selected && <text x={Math.min(640, Math.max(40, X(m.seconds / max)))} y={35} fontSize={11.5} fontFamily={MONO} fontWeight={600} fill={TIME} textAnchor="middle">{m.name}</text>}
          </g>
        ))}
      </svg>
      {onAge && now.seconds > 0 && (
        <label className="mt-2 flex items-center gap-3 text-[13px] text-foreground">
          <span className="shrink-0">Move {now.name}</span>
          <input type="range" aria-label="Time before the latest event" min={0} max={1} step={0.002} value={toSlider(now.seconds)} onChange={(change) => onAge(Math.round(fromSlider(Number(change.target.value))))} className="w-full accent-[var(--pv-time)]" />
          <span className="w-24 shrink-0 text-right font-mono text-xs">{formatDuration(now.seconds)}</span>
        </label>
      )}
      <div className="mt-3">
        <Small>
          On the plain scale, one minute and one hour (dashed) start at practically the same point. After the soft log they are {(softLog(3600) - softLog(60)).toFixed(0)} apart, while a month and a year are only {(softLog(365 * 86400) - softLog(30 * 86400)).toFixed(0)} apart. Recent time keeps its detail, old time is compressed. Well below 8 seconds, t is almost equal to s.
        </Small>
      </div>
    </>
  );
};

/** One pair of numbers as an arrow. All arrows have the same length; faint ones are small pairs. */
const Dial = ({ before, after, scale, color }: { before: [number, number]; after: [number, number]; scale: number; color: string }) => {
  const size = Math.hypot(...after) || 1;
  const end = ([a, b]: [number, number], r: number) => `${((r * a) / size).toFixed(2)} ${((-r * b) / size).toFixed(2)}`;
  return (
    <svg viewBox="-27 -27 54 54" className="mx-auto block h-[46px] w-[46px]" aria-hidden="true">
      <circle r={25} fill="none" stroke={RULE} />
      <g opacity={0.35 + 0.65 * Math.min(1, size / scale)}>
        <path d={`M0 0L${end(before, 23)}`} stroke={MUTED} strokeWidth={1.8} strokeDasharray="3 2.5" />
        <path d={`M0 0L${end(after, 23)}`} stroke={color} strokeWidth={3} strokeLinecap="round" />
      </g>
    </svg>
  );
};

/** q · k as the key moves back in time while the query stays where it is. */
const ScoreCurve = ({ q, k, t }: { q: Vec; k: Vec; t: number }) => {
  const score = (at: number) => rotatePairs(k, at).reduce((sum, value, i) => sum + value * q[i], 0);
  const points = Array.from({ length: 361 }, (_, i) => ({ at: (T_MAX * i) / 360, value: score((T_MAX * i) / 360) }));
  const values = points.map((point) => point.value);
  const lo = Math.min(...values);
  const range = Math.max(...values) - lo || 1;
  const X = (at: number) => 34 + (348 * at) / T_MAX;
  const Y = (value: number) => 84 - (64 * (value - lo)) / range;
  return (
    <svg viewBox="0 0 400 106" className="block w-full" role="img" aria-label={`Score of this pair for other key times; now ${score(t).toFixed(2)} at t = ${t.toFixed(1)}`}>
      {[lo, lo + range].map((value) => <text key={value} x={29} y={Y(value) + 4} fontSize={10} fontFamily={MONO} fill={MUTED} textAnchor="end">{value.toFixed(0)}</text>)}
      <path d="M34 90H382" stroke={RULE} />
      {TICKS.slice(1).map(([name, s]) => <text key={name} x={X(softLog(s))} y={103} fontSize={10} fill={MUTED} textAnchor="middle">{name}</text>)}
      <path d={points.map((point, i) => `${i ? "L" : "M"}${X(point.at).toFixed(1)} ${Y(point.value).toFixed(1)}`).join("")} fill="none" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={`M${X(t)} 90V${Y(score(t))}`} stroke={TIME} strokeWidth={1.4} strokeDasharray="3 2" />
      <circle cx={X(t)} cy={Y(score(t))} r={5} fill={TIME} stroke={BG} strokeWidth={1.5} />
    </svg>
  );
};

const Rope = ({ moments, trace, layer, head, query, keyRow, onQuery, onKey, onHead }: { moments: Moment[]; trace: EncoderTrace; layer: number; head: number; query: number; keyRow: number; onQuery: (i: number) => void; onKey: (i: number) => void; onHead: (head: number) => void }) => {
  const h = trace.layers[layer].heads[head];
  const rows = [
    { name: "Query", color: Q, index: query, after: h.q[query], onPick: onQuery },
    { name: "Key", color: K, index: keyRow, after: h.k[keyRow], onPick: onKey },
  ].map((row) => ({ ...row, t: moments[row.index].t, before: rotatePairs(row.after, -moments[row.index].t) }));
  const dot = (a: Vec, b: Vec) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const pairs = h.q[0].length / 2;
  const speed = (i: number) => 10000 ** (-i / pairs);
  const shifted = dot(rotatePairs(rows[0].after, 10), rotatePairs(rows[1].after, 10));
  const distance = Math.abs(rows[0].t - rows[1].t);
  return (
    <>
      <Small>
        Inside a head, a query or key is {pairs * 2} numbers. Read as {pairs} pairs, they are {pairs} arrows, and RoPE turns each by <span className="font-mono text-[var(--pv-time)]">t × θ</span>. <span className="text-foreground">Dashed is before, solid is after.</span> Faint arrows are short ones and count less.
      </Small>
      {rows.map((row) => {
        const scale = Math.max(...Array.from({ length: pairs }, (_, i) => Math.hypot(row.after[2 * i], row.after[2 * i + 1])));
        return (
          <div key={row.name} className="mt-2">
            <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1">
              <span className="mr-1.5 w-[42px] text-[13px] font-semibold" style={{ color: row.color }}>{row.name}</span>
              {moments.map((m, i) => (
                <button key={m.name} type="button" aria-pressed={i === row.index} aria-label={`${row.name} ${m.name}`} onClick={() => row.onPick(i)} className={chip(i === row.index)}>{m.name}</button>
              ))}
              <span className="ml-auto font-mono text-xs text-[var(--pv-time)]">t = {row.t.toFixed(1)}</span>
            </div>
            <div className="mt-1 grid" style={{ gridTemplateColumns: `repeat(${pairs}, 1fr)` }}>
              {Array.from({ length: pairs }, (_, i) => (
                <Dial key={i} color={row.color} scale={scale} before={[row.before[2 * i], row.before[2 * i + 1]]} after={[row.after[2 * i], row.after[2 * i + 1]]} />
              ))}
            </div>
          </div>
        );
      })}
      <div className="mt-1 grid text-center font-mono text-[10.5px] text-muted-foreground" style={{ gridTemplateColumns: `repeat(${pairs}, 1fr)` }}>
        {Array.from({ length: pairs }, (_, i) => <span key={i}>θ {speed(i) >= 0.01 ? Number(speed(i).toFixed(3)) : speed(i).toFixed(4)}</span>)}
      </div>
      <div className="mt-2 grid grid-cols-[1fr_230px] gap-5 border-t border-border pt-2.5">
        <div>
          <div className="mb-1 text-[12.5px] font-semibold text-foreground">Score of this pair if the key were at another time</div>
          <ScoreCurve q={rows[0].after} k={rows[1].before} t={rows[1].t} />
        </div>
        <div className="space-y-1 text-[12px] text-muted-foreground">
          <div className="mb-1.5 flex items-center gap-1">
            <span className="mr-1">Layer {layer + 1}, head</span>
            {trace.layers[layer].heads.map((_, i) => <button key={i} type="button" aria-pressed={i === head} aria-label={`Head ${i + 1}`} onClick={() => onHead(i)} className={chip(i === head)}>{i + 1}</button>)}
          </div>
          {([["q · k, not rotated", dot(rows[0].before, rows[1].before)], [`rotated, ${distance.toFixed(1)} apart`, dot(rows[0].after, rows[1].after)], ["both moved 10 further back", shifted]] as const).map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-3">
              <span>{name}</span>
              <span className="font-mono text-[13.5px] font-semibold text-foreground">{value.toFixed(2)}</span>
            </div>
          ))}
          <p className="pt-0.5 text-[11.5px] leading-[1.4]">Only the distance counts. Values are not rotated. θ base 10,000 is the usual choice; the paper does not state it.</p>
        </div>
      </div>
    </>
  );
};

export const TimePanel = (props: {
  tab: TimeTab;
  onTab: (tab: TimeTab) => void;
  moments: Moment[];
  origin: string;
  trace: EncoderTrace;
  layer: number;
  head: number;
  query: number;
  keyRow: number;
  onQuery: (i: number) => void;
  onKey: (i: number) => void;
  onHead: (head: number) => void;
  onAge?: (seconds: number) => void;
}) => (
  <>
    <div className="mb-3 flex gap-5 border-b border-border text-[13.5px]" role="group" aria-label="Steps of time encoding">
      {([["log", "1. Squeeze the seconds"], ["rope", "2. Rotate queries and keys (RoPE)"]] as const).map(([id, name]) => (
        <button key={id} type="button" aria-pressed={props.tab === id} onClick={() => props.onTab(id)} className={cn("-mb-px border-b-2 pb-1.5", props.tab === id ? "border-[var(--pv-time)] font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {name}
        </button>
      ))}
    </div>
    {props.tab === "log" ? (
      <SoftLog moments={props.moments} selected={props.query} onSelect={props.onQuery} onAge={props.onAge} origin={props.origin} />
    ) : (
      <Rope {...props} />
    )}
  </>
);
