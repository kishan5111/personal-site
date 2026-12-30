import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  calendarFeatures,
  formatDuration,
  formatTs,
  secondsBetween,
  softLog,
  toPairs,
  type Field,
  type ValueType,
} from "@/lib/pragma";
import { EXAMPLES, OPTIONS, describeToken, subwordsOf, type Example, type TokenGroup } from "@/lib/pragma-examples";
import { ToyPragma, type EncoderName, type ModelToken } from "@/lib/pragma-model";
import { Encoder, Glass, Plus } from "./Encoder";
import { ACCENT, BG, EXPANDED, INK, MONO, MUTED, TALL, TIME, band, clamp, curve, pressable } from "./flow";
import { Strip, Tip, useEased, type TipHandle } from "./shared";
import { CalendarCard, CalendarPanel, TimeCard, TimePanel, type Moment, type TimeTab } from "./Time";

const W = 1560;
const USER = "var(--pv-user)";
const valueColor: Record<ValueType, string> = { cat: "var(--pv-cat)", num: "var(--pv-num)", text: "var(--pv-text)" };

type Lane = "profile" | "event";
type Panel = { kind: "token"; lane: Lane; row: number } | { kind: "embed"; lane: Lane } | { kind: "mlp" | "calendar" | "head" } | { kind: "time"; side: "profile" | "history"; tab: TimeTab } | null;
/** The expanded encoder; null shows the whole architecture. */
type Focus = EncoderName | null;
type Active = { side: EncoderName; row: number } | null;
interface Row extends ModelToken {
  label: string;
  field?: Field;
  type?: ValueType;
  /** Seconds since a profile milestone. */
  seconds?: number;
}

const maskId = (event: number, row: number) => `${event}:${row}`;

const useToy = () => {
  const [model, setModel] = useState<ToyPragma | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    ToyPragma.load().then(
      (loaded) => live && setModel(loaded),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  return { model, failed };
};

const buildRecord = (example: Example, masked: Set<string>) => {
  const last = example.events.reduce((latest, event) => (event.ts > latest ? event.ts : latest), "");
  const evaluation = new Date(Date.parse(last) + 3_600_000).toISOString();
  const events = example.events.map((event, index) => {
    const rows: Row[] = [
      { key: null, value: "[EVT]", pos: 0, label: "[EVT]" },
      ...toPairs(event.fields).map((pair, i) => {
        const value = masked.has(maskId(index, i + 1)) ? "[MASK]" : pair.value;
        return { key: pair.key, value, pos: pair.pos, label: value, field: pair.field, type: pair.type };
      }),
    ];
    const seconds = secondsBetween(event.ts, last);
    const calendar = calendarFeatures(event.ts);
    return { event, name: event.fields[0].raw, rows, seconds, t: softLog(seconds), calendar, truth: toPairs(event.fields).map((pair) => pair.value) };
  });
  const profile: Row[] = [
    { key: null, value: "[USR]", pos: 0, t: 0, label: "[USR]" },
    ...toPairs(example.profile).map((pair) => ({
      key: pair.key,
      value: pair.value,
      pos: 0,
      seconds: pair.field.lifelongTs ? secondsBetween(pair.field.lifelongTs, evaluation) : 0,
      t: pair.field.lifelongTs ? softLog(secondsBetween(pair.field.lifelongTs, evaluation)) : 0,
      label: pair.value,
      field: pair.field,
      type: pair.type,
    })),
  ];
  return { events, profile };
};

/* Guided tour */

interface View {
  selected: number;
  focus: Focus;
  attention: boolean;
  panel: Panel;
  pinned: Active;
  layer: number;
  head: number;
}
const tour = ({ mask, look }: Example): { title: string; text: string; view: View }[] => {
  const base: View = { selected: mask.event, focus: "event", attention: false, panel: null, pinned: null, layer: 0, head: 0 };
  const token: Active = { side: "event", row: mask.row };
  return [
    { title: "The whole model", text: "One user goes in on the left. The profile and each event have their own encoder, and both come out as single vectors. The History Encoder reads those vectors together. One value is hidden behind [MASK], and the model has to restore it on the right.", view: { ...base, focus: null } },
    { title: "Embedding", text: "Every token becomes one vector: the embedding of its key plus the embedding of its value plus a position inside the field. The strips are the model's real numbers.", view: { ...base, focus: null, panel: { kind: "embed", lane: "event" }, pinned: token } },
    { title: "Profile State Encoder", text: "Plan, region, balance and first milestones pass through one layer of attention and MLP. Only [USR] is kept: one vector for the whole profile. Milestones carry their own time: how long ago they happened, through the same soft log and RoPE.", view: { ...base, focus: "profile", pinned: { side: "profile", row: 0 } } },
    { title: "Event Encoder: query, key, value", text: "The same kind of layer, five times, on one event. Each vector is turned into a query (what am I looking for), a key (what can I be found by) and a value (what do I hand over). Hover any row to follow it through.", view: { ...base, pinned: token } },
    { title: "Attention", text: "Compare every query with every key, divide by √dₖ, and turn each row into weights that sum to 1. Hover any dot to read the numbers. In this head the hidden token mostly reads the description and the merchant code of its own event.", view: { ...base, layer: 2, head: 1, attention: true, pinned: token } },
    { title: "MLP", text: "Then each row goes alone through an MLP: 48 numbers are widened to 192, passed through GELU, and brought back to 48. Attention moves information between rows, the MLP processes it within one row.", view: { ...base, panel: { kind: "mlp" }, pinned: token } },
    { title: "Add the calendar", text: "After five layers only the [EVT] row goes on: one vector for the whole event. The hour, weekday and day of month are added to it here.", view: { ...base, focus: null, panel: { kind: "calendar" }, pinned: { side: "event", row: 0 } } },
    { title: "How long ago? The soft log", text: "The History Encoder also needs the distance from each event to the latest one. Seconds range from zero to many millions, so they are squeezed first: t = 8·ln(1 + s/8).", view: { ...base, selected: look.source, focus: null, panel: { kind: "time", side: "history", tab: "log" } } },
    { title: "RoPE: time as a rotation", text: "That t is not added to the vectors. It turns the queries and keys. When a query meets a key, what remains is how far apart the two are in time.", view: { ...base, focus: null, panel: { kind: "time", side: "history", tab: "rope" } } },
    { title: "History Encoder", text: "Now each row is a whole event, plus [USR] for the profile. The layer is the same as before, with one extra step: the RoPE strips turn every query and key by its time before they are compared.", view: { ...base, focus: "history", pinned: { side: "history", row: mask.event + 1 } } },
    { title: "Where does it look?", text: `The highlighted row is the event with the hidden value. ${look.text} Switch heads and layers to compare.`, view: { ...base, focus: "history", attention: true, pinned: { side: "history", row: mask.event + 1 } } },
    { title: "Prediction", text: `There is one prediction, made from three vectors: [USR] for the user, [EVT] for the event with the hidden value, and the hidden token's own output. They are joined into one vector and compared with every token in the vocabulary. Now try it: ${look.next}`, view: { ...base, focus: null, panel: { kind: "head" } } },
  ];
};

const Popover = ({ title, left, wide, onClose, children }: { title: string; left: number; wide?: boolean; onClose: () => void; children: React.ReactNode }) => (
  <div
    role="dialog"
    aria-label={title}
    className={cn("absolute z-30 max-h-[88%] w-[400px] overflow-y-auto rounded-xl border border-border bg-background px-5 py-4 shadow-[0_12px_48px_-12px_rgb(0_0_0/0.28)]", wide && "max-h-full md:w-[720px]")}
    style={{ left: `clamp(0px, ${left}%, calc(100% - ${wide ? 728 : 408}px))`, top: wide ? 0 : "11%" }}
  >
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h3 className="font-article text-[19px] font-semibold tracking-tight text-foreground">{title}</h3>
      <button type="button" onClick={onClose} aria-label="Close" className="text-lg leading-none text-muted-foreground hover:text-foreground">
        ×
      </button>
    </div>
    {children}
  </div>
);

const Line = ({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) => (
  <div className="mb-2.5">
    <div className="mb-1 flex justify-between gap-3 font-mono text-[11px]">
      <span className="text-foreground">{label}</span>
      {note && <span className="text-muted-foreground">{note}</span>}
    </div>
    {children}
  </div>
);
const Say = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] leading-[1.55] text-muted-foreground">{children}</p>;

const option = (on: boolean) =>
  cn(
    "rounded border px-2 py-1 font-mono text-[11.5px] transition-colors",
    on ? "border-[var(--pv-accent)] text-[var(--pv-accent)]" : "border-border text-foreground hover:border-foreground/50",
  );

export const Explorer = () => {
  const { model, failed } = useToy();
  const [exampleIndex, setExampleIndex] = useState(0);
  const [record, setRecord] = useState<Example>(EXAMPLES[0]);
  const [masked, setMasked] = useState(() => new Set([maskId(EXAMPLES[0].mask.event, EXAMPLES[0].mask.row)]));
  const [target, setTarget] = useState(EXAMPLES[0].mask);
  const [selected, setSelected] = useState(EXAMPLES[0].mask.event);
  const [focus, setFocus] = useState<Focus>(null);
  const [attention, setAttention] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [hovered, setHovered] = useState<Active>(null);
  const [pinned, setPinned] = useState<Active>(null);
  const [view, setView] = useState<Record<EncoderName, { layer: number; head: number }>>({
    profile: { layer: 0, head: 0 },
    event: { layer: 0, head: 0 },
    history: { layer: 0, head: 0 },
  });
  const [step, setStep] = useState<number | null>(0);
  const [ropeKey, setRopeKey] = useState<number | null>(null);
  const tip = useRef<TipHandle>(null);
  useEffect(() => tip.current?.hide(), [panel]);

  // Each encoder's share of the layout; whatever is left over is the overview.
  const fe = useEased(focus === "event" ? 1 : 0);
  const fp = useEased(focus === "profile" ? 1 : 0);
  const fh = useEased(focus === "history" ? 1 : 0);
  const a = useEased(attention ? 1 : 0);

  const { events, profile } = useMemo(() => buildRecord(record, masked), [record, masked]);
  const trace = useMemo(
    () => model?.run(events.map((event) => ({ tokens: event.rows, calendar: event.calendar.flatMap((c) => [c.sin, c.cos]), t: event.t })), profile),
    [model, events, profile],
  );
  const hasTarget = masked.has(maskId(target.event, target.row));
  const prediction = useMemo(
    () => (model && trace && hasTarget ? model.predict(trace, target.event, target.row) : null),
    [model, trace, hasTarget, target],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (panel) setPanel(null);
      else if (attention) setAttention(false);
      else setFocus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, attention]);

  if (failed) return <p className="py-20 text-center text-muted-foreground">The model file could not be loaded. Reload the page to try again.</p>;
  if (!model || !trace) return <div className="flex h-[70vh] items-center justify-center text-sm text-muted-foreground">Loading the model (0.5 MB)…</div>;

  const lanes = {
    profile: { rows: profile, trace: trace.profile, embeds: trace.profileEmbeds },
    event: { rows: events[selected].rows, trace: trace.events[selected], embeds: trace.embeds[selected] },
  };
  const rows = lanes.event.rows;
  const slots = ["[USR]", ...events.map((_, i) => `[EVT]${i + 1}`)];
  const slot = selected + 1;
  const targetEvent = events[target.event];
  const truth = targetEvent.truth[target.row - 1];
  const targetKey = targetEvent.rows[target.row]?.key;
  const targetHere = hasTarget && selected === target.event;
  const active = hovered ?? pinned;
  const activeRow = (side: EncoderName) => (active?.side === side && active.row < (side === "history" ? slots.length : lanes[side].rows.length) ? active.row : null);

  /* actions */
  const pin = (side: EncoderName) => (row: number) => setPinned((old) => (old?.side === side && old.row === row ? null : { side, row }));
  const hover = (side: EncoderName) => (row: number | null) => setHovered(row === null ? null : { side, row });
  const select = (index: number) => {
    setSelected(index);
    setRopeKey(null);
    setPanel(null);
    setPinned(null);
    setHovered(null);
  };
  const openEncoder = (side: Focus) => {
    if (focus !== side) setAttention(false);
    setFocus(side);
    // Keep the caption in step with what is open.
    if (step !== null) setStep(side === null ? 0 : { profile: 2, event: 3, history: 9 }[side]);
    setPanel(null);
    setHovered(null);
    tip.current?.hide();
  };
  const goTo = (index: number, example = record) => {
    const { view: next } = tour(example)[index];
    setStep(index);
    setRopeKey(null);
    setSelected(next.selected);
    setFocus(next.focus);
    setAttention(next.attention);
    setPanel(next.panel);
    setPinned(next.pinned);
    setHovered(null);
    setView((old) => ({ ...old, event: { layer: next.layer, head: next.head }, history: { layer: example.look.layer, head: example.look.head } }));
  };
  const loadExample = (index: number) => {
    const next = EXAMPLES[index];
    setExampleIndex(index);
    setRecord(next);
    setMasked(new Set([maskId(next.mask.event, next.mask.row)]));
    setTarget(next.mask);
    select(next.mask.event);
    if (step !== null) goTo(step, next);
  };
  const toggleMask = (row: number) => {
    const id = maskId(selected, row);
    const next = new Set(masked);
    if (next.delete(id)) {
      const other = [...next][0]?.split(":").map(Number);
      if (other) setTarget({ event: other[0], row: other[1] });
    } else {
      next.add(id);
      setTarget({ event: selected, row });
    }
    setMasked(next);
  };
  const editField = (lane: Lane, field: Field, raw: string) => {
    const change = (fields: Field[]) => fields.map((old) => (old === field ? { ...old, raw, subwords: old.type === "text" ? subwordsOf(raw) : undefined } : old));
    if (field.type === "text") {
      // The number of tokens can change, so masks in this event no longer line up.
      const next = new Set([...masked].filter((id) => !id.startsWith(`${selected}:`)));
      setMasked(next);
      setPanel(null);
    }
    setRecord((old) =>
      lane === "profile"
        ? { ...old, profile: change(old.profile) }
        : { ...old, events: old.events.map((event, i) => (i === selected ? { ...event, fields: change(event.fields) } : event)) },
    );
  };
  const setAge = (seconds: number) => {
    const last = Date.parse(events.find((event) => event.seconds === 0)!.event.ts);
    const ts = new Date(last - seconds * 1000).toISOString().replace(/\.\d+Z/, "Z");
    setRecord((old) => ({ ...old, events: old.events.map((event, i) => (i === selected ? { ...event, ts } : event)) }));
  };

  /* layout: overview, event expanded, profile expanded, history expanded */
  const rest = clamp(1 - fe - fp - fh);
  const mix = (overview: number, event: number, prof: number, history: number) => overview * rest + event * fe + prof * fp + history * fh;
  const openPitch = (n: number) => Math.min(46, TALL / n);
  const geo = {
    profile: { top: mix(56, 8, 104, 100), pitch: mix(20, 3, openPitch(profile.length), 23) },
    event: { top: mix(262, 148, 622, 346), pitch: mix(20, openPitch(rows.length), 2.8, 23) },
    history: { top: mix(112, 148, 104, 104), pitch: mix(41, 44, 44, openPitch(slots.length)) },
  };
  const e1 = 220;
  const w1 = mix(445, EXPANDED, EXPANDED, 110);
  const e1R = e1 + w1 + 12;
  const seq = e1R + 146;
  const w2 = mix(445, 110, 110, EXPANDED);
  const e2R = seq + w2 + 12;
  const listTop = mix(96, 148, 104, 104);
  const railY = mix(514, 650, 668, 606);
  const H = railY + 26;
  // Room above the diagram for the column headings of the overview.
  const headroom = 50 * rest;
  const Y = (lane: Lane, i: number) => geo[lane].top + geo[lane].pitch * (i + 0.5);
  const S = (i: number) => geo.history.top + geo.history.pitch * (i + 0.5);
  const slotBar = geo.history.pitch * 0.74;
  const listX = e2R + 126;
  const plusY = Y("event", 0) + (S(slot) - Y("event", 0)) * 0.11;
  // Likely tokens only, always including the true one; the rest is summed up in one line.
  const shown = prediction?.top.filter((item, i) => i < 3 || (i < 6 && item.p >= 0.01)) ?? [];
  if (prediction && !shown.some((item) => item.token === truth)) shown.push(prediction.top.find((item) => item.token === truth)!);
  const others = 1 - shown.reduce((sum, item) => sum + item.p, 0);
  const percent = (value: number) => `${(100 * value).toFixed(value < 0.0995 ? 1 : 0)}%`;
  const at = (x: number) => (100 * x) / W;
  const steps = tour(record);
  const moments: Moment[] = [{ name: "[USR]", seconds: 0, t: 0 }, ...events.map((event, i) => ({ name: `[EVT]${i + 1}`, seconds: event.seconds, t: event.t }))];
  const milestones: Moment[] = profile.map((row) => ({ name: row.seconds ? row.value.replace("_payment", "") : row.key ? row.key.replace(" quantile", "") : row.value, seconds: row.seconds ?? 0, t: row.t ?? 0 }));
  const headX = e2R + 46;
  const hX = e2R + 96;
  const headY = listTop + 146;
  const seg = 42;
  const cardY = 388;
  const columns = [
    { x: 24, end: 210, title: "Tokens", text: "every field, split up" },
    { x: e1 + 54, end: e1R, title: "Encode", text: "profile and events, separately" },
    { x: e1R + 24, end: seq + 12, title: "Add time", text: "when it happened" },
    { x: seq + 54, end: e2R - 66, title: "Read the history", text: "all events in context" },
    { x: headX - 24, end: W - 2, title: "Predict", text: "the hidden value" },
  ];
  // The three vectors the head joins, top to bottom.
  const inputs = [
    { name: "[USR]", y: headY - seg, color: USER, vec: prediction?.user, text: "The profile's position after the History Encoder: context about the whole user." },
    { name: `[EVT]${target.event + 1}`, y: headY, color: ACCENT, vec: prediction?.event, text: "The position of the event that contains the hidden token, after the History Encoder: context from other events." },
    { name: "[MASK]", y: headY + seg, color: ACCENT, vec: prediction?.local, text: "The hidden token's own output from the Event Encoder: context from inside its event." },
  ];

  return (
    <div>
      {/* The user record */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <h1 className="font-article text-2xl font-semibold tracking-tight text-foreground">
          PRAGMA <span className="text-[var(--pv-accent)]">explainer</span>
        </h1>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Example
          <select
            value={exampleIndex}
            onChange={(event) => loadExample(Number(event.target.value))}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-sm font-medium text-foreground"
          >
            {EXAMPLES.map((example, index) => (
              <option key={example.name} value={index}>{example.name}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => loadExample(exampleIndex)} className="text-sm text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground">
          Reset
        </button>
        <p className="min-w-[280px] max-w-2xl flex-1 [text-wrap:balance] text-[13px] leading-5 text-muted-foreground">{record.hint}</p>
      </div>

      <div className="mt-3 flex items-stretch overflow-x-auto pb-1" role="group" aria-label="User record">
        {[-1, ...events.map((_, i) => i)].map((index) => {
          const item = index < 0 ? null : events[index];
          const current = item ? index === selected : focus === "profile";
          // A hidden value stays hidden here too.
          const show = (...keys: string[]) => {
            const field = item?.event.fields.find((one) => keys.includes(one.key));
            return field && (item!.rows.some((row) => row.field === field && row.value === "[MASK]") ? "?" : field.raw);
          };
          const amount = show("Amount");
          const isMasked = item && [...masked].some((id) => id.startsWith(`${index}:`));
          return (
            <button
              key={index}
              type="button"
              aria-pressed={current}
              onClick={() => (item ? select(index) : openEncoder(focus === "profile" ? null : "profile"))}
              className={cn(
                "min-w-[132px] flex-1 border-t-2 px-3 py-1.5 text-left transition-colors",
                current ? "border-[var(--pv-accent)] bg-[var(--pv-wash)]" : "border-border hover:border-foreground/50",
              )}
            >
              <span className="block truncate font-mono text-[12.5px] font-semibold text-foreground">
                {item ? item.name : "profile"}
                {isMasked && <span className="ml-1.5 text-[var(--pv-accent)]">?</span>}
              </span>
              <span className="block truncate text-[11.5px] text-muted-foreground">
                {item
                  ? `${show("Description", "Symbol", "Screen") ?? item.event.source}${amount ? ` ${amount}` : ""}, ${item.seconds === 0 ? "latest" : `${formatDuration(item.seconds)} earlier`}`
                  : "plan, region, milestones"}
              </span>
            </button>
          );
        })}
      </div>

      {/* Guided tour */}
      <div className="mb-1 mt-2 flex min-h-[80px] flex-col items-start gap-3 sm:flex-row sm:gap-5">
        {step === null ? (
          <button type="button" onClick={() => goTo(0)} className="text-sm font-semibold text-[var(--pv-accent)]">Start the guided tour →</button>
        ) : (
          <>
            <div className="min-w-0 flex-1" aria-live="polite">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <h2 className="font-article text-[20px] font-semibold leading-7 tracking-tight text-foreground">{steps[step].title}</h2>
                <div className="flex items-center" role="group" aria-label={`Step ${step + 1} of ${steps.length}`}>
                  {steps.map((item, i) => (
                    <button key={item.title} type="button" title={item.title} aria-label={`Step ${i + 1}: ${item.title}`} aria-current={i === step ? "step" : undefined} onClick={() => goTo(i)} className="group px-[2px] py-2">
                      <span className={cn("block h-[4px] rounded-full transition-all", i === step ? "w-7 bg-foreground" : i < step ? "w-3.5 bg-foreground/50" : "w-3.5 bg-foreground/15 group-hover:bg-foreground/40")} />
                    </button>
                  ))}
                </div>
              </div>
              <p className="max-w-4xl [text-wrap:pretty] text-[14.5px] leading-6 text-muted-foreground">{steps[step].text}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-sm">
              <button type="button" disabled={step === 0} onClick={() => goTo(step - 1)} className="rounded-md border border-border px-3 py-1.5 text-foreground disabled:opacity-40">Back</button>
              {step < steps.length - 1 ? (
                <button type="button" onClick={() => goTo(step + 1)} className="rounded-md bg-foreground px-3 py-1.5 font-semibold text-background">Next</button>
              ) : (
                <button type="button" onClick={() => { setStep(null); setPanel(null); setPinned(null); }} className="rounded-md bg-foreground px-3 py-1.5 font-semibold text-background">Done</button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="overflow-x-auto">
        <div className="relative mx-auto" style={{ width: `min(100%, calc((100svh - 288px) * ${(W / (H + headroom)).toFixed(4)}))`, minWidth: 1100 + 60 * (1 - rest) }}>
          <svg viewBox={`0 ${-headroom} ${W} ${H + headroom}`} className="block w-full select-none" role="group" aria-label="PRAGMA model, live">
            <defs>
              <linearGradient id="pv-in"><stop offset="0" stopColor="hsl(var(--foreground))" stopOpacity="0" /><stop offset="1" stopColor="hsl(var(--foreground))" stopOpacity="0.14" /></linearGradient>
              <linearGradient id="pv-out"><stop offset="0" stopColor="var(--pv-accent)" stopOpacity="0.3" /><stop offset="1" stopColor="var(--pv-accent)" stopOpacity="0.03" /></linearGradient>
            </defs>

            {/* Column headings, a legend and the two ways time enters: overview only */}
            {rest > 0.5 && (
              <g opacity={clamp(rest * 2 - 1)} pointerEvents={rest < 1 ? "none" : undefined}>
                {columns.map((column, i) => (
                  <g key={column.title}>
                    <path d={`M${column.x} -46H${column.end}`} stroke={INK} strokeOpacity={0.75} strokeWidth={1.2} />
                    <text x={column.x} y={-26} fontSize={15} fontWeight={700} fill={INK}><tspan fontFamily={MONO} fontSize={12.5} fontWeight={500} fill={MUTED}>{i + 1}</tspan><tspan dx={7}>{column.title}</tspan></text>
                    <text x={column.x + 16} y={-10} fontSize={11.5} fill={MUTED}>{column.text}</text>
                  </g>
                ))}
                {([["category", valueColor.cat, 0.3], ["number", valueColor.num, 0.3], ["text", valueColor.text, 0.3], ["hidden", ACCENT, 1]] as const).map(([name, color, opacity], i) => (
                  <g key={name}>
                    <rect x={98 + i * 82} y={railY + 7} width={12} height={12} rx={3} fill={color} fillOpacity={opacity} />
                    <text x={115 + i * 82} y={railY + 17} fontSize={11.5} fill={MUTED}>{name}</text>
                  </g>
                ))}
                <CalendarCard x={e1R + 21} y={cardY} plusX={e1R + 30} plusY={plusY} calendar={events[selected].calendar} onOpen={() => setPanel({ kind: "calendar" })} />
                <TimeCard x={seq + 54} y={cardY} w={Math.max(200, w2 - 108)} into={geo.history.top + geo.history.pitch * slots.length + 10} moments={moments.slice(1)} selected={selected} onOpen={(tab) => setPanel({ kind: "time", side: "history", tab })} />
              </g>
            )}

            {/* Tokens of the profile and of the selected event */}
            {(["profile", "event"] as const).map((lane) => {
              const { rows: laneRows, embeds } = lanes[lane];
              const { top, pitch } = geo[lane];
              const line = clamp((13 - pitch) / 6);
              const chip = Math.min(24, pitch * 0.86);
              const on = activeRow(lane);
              const expanded = lane === "event" ? fe : fp;
              return (
                <g key={lane}>
                  {line > 0 && (
                    <text x={206} y={top + (pitch * laneRows.length) / 2 + 4.5} fontSize={12.5} fontFamily={MONO} fontWeight={600} fill={INK} textAnchor="end" opacity={line}>
                      {lane === "event" ? `[EVT]${selected + 1} ${events[selected].name}` : `profile, ${laneRows.length} tokens`}
                    </text>
                  )}
                  {line < 1 && (
                    <g opacity={1 - line}>
                      <g {...pressable(`Open the ${lane} embedding`, () => setPanel({ kind: "embed", lane }))}>
                        <rect x={60} y={top - 13 - 18 - expanded * 60} width={154} height={26} fill="transparent" />
                        <text x={98} y={top - 13 - expanded * 61} fontSize={15 + 2 * expanded} fontWeight={600} fill={INK} className="pv-press-text">
                          {expanded > 0.5 ? "Embedding" : lane === "event" ? `Event ${selected + 1}` : "Profile"}
                        </text>
                        <Glass x={98 + (expanded > 0.5 ? 98 : lane === "event" ? 58 : 50)} y={top - 13 - expanded * 61} />
                      </g>
                      {expanded > 0.5 && <text x={98} y={top - 34} fontSize={11.5} fill={MUTED}>click a token to edit it</text>}
                      {laneRows.map((row, i) => {
                        const isMasked = row.value === "[MASK]";
                        const isTarget = lane === "event" && targetHere && target.row === i;
                        const text = row.value.length > 15 ? `${row.value.slice(0, 14)}…` : row.value;
                        const y = Y(lane, i);
                        return (
                          <g
                            key={i}
                            opacity={on !== null && on !== i ? 0.35 : 1}
                            style={{ transition: "opacity .15s" }}
                            onMouseEnter={() => setHovered({ side: lane, row: i })}
                            onMouseMove={(event) =>
                              tip.current?.show(event, {
                                title: row.key ? `${row.key}: ${row.field?.raw}` : `${row.value}, a learned summary token`,
                                sub: row.key ? `token ${row.value} · id ${model.id(row.value)}` : `id ${model.id(row.value)}`,
                                vec: embeds[i].sum,
                                text: !row.key
                                  ? "It has no content of its own. It collects information from the other rows."
                                  : isMasked
                                    ? "Hidden from the model. Click to reveal or change it."
                                    : row.field?.lifelongTs
                                      ? `A milestone with its own time, t = ${(row.t ?? 0).toFixed(1)}.`
                                      : row.type === "num"
                                        ? "Numbers become a percentile bucket. Click to change the amount."
                                        : row.type === "text"
                                          ? "Text is split into subwords, with the key repeated for each. Click to change it."
                                          : "A category is one token. Click to change it.",
                              })
                            }
                            onMouseLeave={() => {
                              setHovered(null);
                              tip.current?.hide();
                            }}
                          >
                            {row.key && row.pos === 0 && (
                              <text x={90} y={y + 4} fontSize={11.5} fill={MUTED} textAnchor="end">
                                {row.key === "Balance quantile" ? "Balance" : row.key}
                              </text>
                            )}
                            <g {...pressable(row.key ? `Edit ${row.key} ${row.value}` : `${row.value}`, () => (row.key ? setPanel({ kind: "token", lane, row: i }) : pin(lane)(i)))}>
                              <rect className="pv-press-frame" x={98} y={y - chip / 2} width={112} height={chip} rx={4} fill={isMasked ? ACCENT : row.type ? valueColor[row.type] : INK} fillOpacity={isMasked || !row.type ? 1 : 0.3} stroke={isTarget ? ACCENT : "transparent"} strokeWidth={1.5} />
                              <text x={106} y={y + 4} fontSize={text.length > 13 ? 10.5 : 11.5} fontFamily={MONO} fontWeight={isMasked ? 700 : 500} fill={isMasked || !row.type ? BG : INK}>{text}</text>
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  )}
                </g>
              );
            })}

            {/* What leaves the two encoders: one summary row each, plus the masked token's own output */}
            {targetHere && (() => {
              const y = Y("event", target.row);
              const path = `M${e1R} ${y}h4q8 0 8 8V${railY - 10}q0 10 10 10H${headX - 3}q10 0 10 -10V${headY + seg * 1.5}`;
              return (
                <g onMouseMove={(event) => tip.current?.show(event, { title: "Straight to the prediction head", sub: "48 numbers", vec: lanes.event.trace.output[target.row], text: "The masked token's own output skips the History Encoder." })} onMouseLeave={() => tip.current?.hide()}>
                  <path d={path} fill="none" stroke={ACCENT} strokeWidth={5} strokeOpacity={0.22} />
                  <path className="pv-dash" d={path} fill="none" stroke={ACCENT} strokeWidth={1.4} />
                  <text x={e1R + 30} y={railY + 17} fontSize={11.5} fill={ACCENT}>the hidden token's own output goes straight to the head</text>
                </g>
              );
            })()}
            {([["profile", 0], ["event", slot]] as const).map(([lane, to]) => (
              <g key={lane}>
                <path d={band(e1R, Y(lane, 0), Math.max(8, geo[lane].pitch * 0.74), seq, S(to), slotBar)} fill={to ? ACCENT : USER} fillOpacity={0.2} />
                <path className="pv-dash" d={curve(e1R, Y(lane, 0), seq, S(to))} fill="none" stroke={to ? ACCENT : USER} strokeWidth={1.4} />
              </g>
            ))}
            <g {...pressable("Open calendar", () => setPanel({ kind: "calendar" }))} onMouseMove={(event) => tip.current?.show(event, { title: "Add the calendar vector", sub: "zₑ = z′ₑ + zₜ", vec: trace.zt[selected], text: "Hour, weekday and day of month as sin/cos, through a small MLP. Click to open." })} onMouseLeave={() => tip.current?.hide()}>
              <rect x={e1R + 18} y={plusY - 14} width={24} height={28} fill="transparent" />
              {rest < 0.5 && <rect x={e1R + 18} y={Y("event", 0) - 42} width={64} height={plusY - Y("event", 0) + 56} fill="transparent" />}
              <Plus x={e1R + 30} y={plusY} />
              <text x={e1R + 22} y={Y("event", 0) - 28} fontSize={12.5} fontWeight={600} fill={TIME} stroke={BG} strokeWidth={3} paintOrder="stroke" className="pv-press-text" opacity={fe + fh} pointerEvents={rest > 0.5 ? "none" : undefined}>Calendar</text>
            </g>

            {/* The sequence of events */}
            {slots.map((name, i) => {
              const here = i === slot || i === 0;
              const event = i ? events[i - 1] : null;
              return (
                <g
                  key={name}
                  {...pressable(`Show ${name}`, () => (i ? select(i - 1) : openEncoder("profile")))}
                  onMouseEnter={() => setHovered({ side: "history", row: i })}
                  onMouseMove={(mouse) => tip.current?.show(mouse, { title: event ? `${name}: ${event.name}` : "[USR]: the profile", sub: event ? `t = ${event.t.toFixed(2)}, ${event.seconds ? `${formatDuration(event.seconds)} before the latest event` : "the latest event"}` : "t = 0", vec: trace.history.layers[0].input[i], text: "One vector per event. Click to see how this one was made." })}
                  onMouseLeave={() => {
                    setHovered(null);
                    tip.current?.hide();
                  }}
                >
                  {!here && <rect x={seq - 92} y={S(i) - slotBar / 2} width={92} height={slotBar} fill="url(#pv-in)" />}
                  <text x={seq - 8} y={S(i) - 1} fontSize={11.5} fontFamily={MONO} fontWeight={600} fill={here ? (i ? ACCENT : USER) : INK} textAnchor="end" className="pv-press-text" stroke={BG} strokeWidth={3} paintOrder="stroke">{name}</text>
                  <text x={seq - 8} y={S(i) + 12} fontSize={10.5} fontFamily={MONO} fill={TIME} textAnchor="end" stroke={BG} strokeWidth={3} paintOrder="stroke">t={(event?.t ?? 0).toFixed(1)}</text>
                </g>
              );
            })}

            {([
              { name: "profile", title: "Profile State Encoder", x: e1, width: w1, expand: fp, trace: trace.profile, labels: profile.map((row) => row.label), times: profile.map((row) => row.t ?? 0), note: "one vector for the user" },
              { name: "event", title: "Event Encoder", x: e1, width: w1, expand: fe, trace: lanes.event.trace, labels: rows.map((row) => row.label), times: null, note: `runs once per event, ${events.length} times here` },
              { name: "history", title: "History Encoder", x: seq, width: w2, expand: fh, trace: trace.history, labels: slots, times: [0, ...events.map((event) => event.t)], note: "reads all events together" },
            ] as const).map((encoder) => {
              const { name } = encoder;
              const used = (row: number) =>
                name === "history" ? hasTarget && (row === 0 || row === target.event + 1) : row === 0 || (name === "event" && targetHere && row === target.row);
              return (
                <Encoder
                  key={name}
                  {...encoder}
                  labels={[...encoder.labels]}
                  times={encoder.times && [...encoder.times]}
                  top={geo[name].top}
                  pitch={geo[name].pitch}
                  attention={focus === name ? a : 0}
                  layer={view[name].layer}
                  head={view[name].head}
                  active={activeRow(name)}
                  onActive={hover(name)}
                  onPin={pin(name)}
                  onLayer={(layer) => setView((old) => ({ ...old, [name]: { ...old[name], layer } }))}
                  onHead={(head) => setView((old) => ({ ...old, [name]: { ...old[name], head } }))}
                  onExpand={() => openEncoder(name)}
                  onCollapse={() => openEncoder(null)}
                  onAttention={() => { setAttention(!attention); setPanel(null); }}
                  onMlp={() => setPanel({ kind: "mlp" })}
                  onTime={() => name !== "event" && setPanel({ kind: "time", side: name, tab: "rope" })}
                  outputWeight={(row) => (used(row) ? 1 : 0.1)}
                  outputColor={(row) => (used(row) ? (name !== "event" && row === 0 ? USER : ACCENT) : INK)}
                  tip={tip}
                />
              );
            })}

            {/* MLM head: three vectors are joined into one, which is compared with the vocabulary */}
            <g {...pressable("Open the prediction head", () => prediction && setPanel({ kind: "head" }))}>
              <rect x={headX - 26} y={listTop - 92} width={104} height={26} fill="transparent" />
              <text x={headX - 22} y={listTop - 74} fontSize={15.5} fontWeight={600} fill={INK} className="pv-press-text">Head</text>
              <Glass x={headX + 20} y={listTop - 74} />
            </g>
            <text x={listX + 8} y={listTop - 74} fontSize={15.5} fontWeight={600} fill={INK}>Prediction</text>
            {prediction ? (
              <>
                <text x={listX + 8} y={listTop - 54} fontSize={11.5} fill={MUTED}>What is the hidden</text>
                <text x={listX + 8} y={listTop - 39} fontSize={11.5} fill={MUTED}>{targetKey} of event {target.event + 1}?</text>
                {inputs.slice(0, 2).map((input, i) => (
                  <path key={input.name} d={band(e2R, S(i ? target.event + 1 : 0), slotBar, headX, input.y, seg - 3)} fill={input.color} fillOpacity={0.2} />
                ))}
                {inputs.map((input) => (
                  <g key={input.name} onMouseMove={(event) => tip.current?.show(event, { title: `${input.name} goes into the head`, sub: "48 numbers", vec: input.vec, text: input.text })} onMouseLeave={() => tip.current?.hide()}>
                    <rect x={headX} y={input.y - (seg - 3) / 2} width={14} height={seg - 3} rx={2} fill={input.color} />
                    <text x={headX - 4} y={input.y + 3.5} fontSize={10} fontFamily={MONO} fontWeight={600} fill={input.color} textAnchor="end" stroke={BG} strokeWidth={3} paintOrder="stroke">{input.name}</text>
                  </g>
                ))}
                <text x={headX + 7} y={headY - seg * 1.5 - 8} fontSize={10.5} fill={MUTED} textAnchor="middle">join</text>
                <g {...pressable("Open the joined vector", () => setPanel({ kind: "head" }))} onMouseMove={(event) => tip.current?.show(event, { title: "One vector for the hidden token", sub: "3 × 48 = 144 → linear → 48", vec: prediction.hidden, text: `It is compared with the embedding of each of the ${model.meta.vocab.length} tokens in the vocabulary. One prediction comes out.` })} onMouseLeave={() => tip.current?.hide()}>
                  <path d={band(headX + 14, headY, seg * 3 - 3, hX, headY, 48)} fill={INK} fillOpacity={0.1} />
                  <rect className="pv-press-frame" x={hX} y={headY - 24} width={13} height={48} rx={2} fill={INK} />
                </g>
                <text x={hX + 6} y={headY - 32} fontSize={10.5} fill={MUTED} textAnchor="middle">linear</text>
                <path d={band(hX + 13, headY, 48, listX, listTop + 6 + (shown.length + 1) * 21, (shown.length + 1) * 42)} fill={INK} fillOpacity={0.07} />
                {shown.map((item, i) => {
                  const right = item.token === truth;
                  const y = listTop + 18 + i * 42;
                  const about = describeToken(item.token);
                  return (
                    <g key={item.token} onMouseMove={(event) => tip.current?.show(event, { title: item.token, sub: `score ${item.logit.toFixed(2)} → ${percent(item.p)}`, text: `${about.text[0].toUpperCase()}${about.text.slice(1)}.${right ? " This is the value that was hidden." : ""}` })} onMouseLeave={() => tip.current?.hide()}>
                      <rect x={listX} y={y - 13} width={154} height={40} fill="transparent" />
                      <text x={listX + 8} y={y} fontSize={12.5} fontFamily={MONO} fontWeight={right ? 700 : 500} fill={right ? ACCENT : INK}>{item.token.replace("key:", "")}{right ? " ✓" : ""}</text>
                      <text x={listX + 152} y={y} fontSize={12} fontFamily={MONO} fontWeight={right ? 700 : 400} fill={right ? ACCENT : INK} textAnchor="end">{percent(item.p)}</text>
                      <text x={listX + 8} y={y + 13} fontSize={10.5} fill={MUTED}>{about.text}</text>
                      <rect x={listX + 8} y={y + 18} width={144} height={4} rx={1} fill={INK} fillOpacity={0.08} />
                      <rect x={listX + 8} y={y + 18} width={Math.max(1, 144 * item.p)} height={4} rx={1} fill={right ? ACCENT : INK} fillOpacity={right ? 1 : 0.5} style={{ transition: "width .3s" }} />
                    </g>
                  );
                })}
                <g {...pressable("Show the whole vocabulary", () => setPanel({ kind: "head" }))}>
                  <rect x={listX} y={listTop + 5 + shown.length * 42} width={154} height={24} fill="transparent" />
                  <text x={listX + 8} y={listTop + 20 + shown.length * 42} fontSize={11.5} fill={MUTED} className="pv-press-text">{model.meta.vocab.length - shown.length} other tokens</text>
                  <text x={listX + 152} y={listTop + 20 + shown.length * 42} fontSize={12} fontFamily={MONO} fill={MUTED} textAnchor="end">{percent(others)}</text>
                </g>
              </>
            ) : (
              ["Nothing is hidden.", "Click a token of an", "event and hide it to", "see what the model", "would fill in."].map((line, i) => (
                <text key={line} x={listX + 8} y={listTop + 10 + i * 18} fontSize={12.5} fill={MUTED}>{line}</text>
              ))
            )}
          </svg>

          {/* Zoom panels */}
          {panel?.kind === "token" && lanes[panel.lane].rows[panel.row]?.field && (() => {
            const { lane } = panel;
            const row = lanes[lane].rows[panel.row];
            const field = row.field!;
            const isMasked = row.value === "[MASK]";
            return (
              <Popover title={`${field.key}: ${field.raw}`} left={at(222)} onClose={() => setPanel(null)}>
                {lane === "event" && (
                  <button type="button" onClick={() => toggleMask(panel.row)} className={cn("mb-4 w-full rounded-md px-3 py-2 text-sm font-semibold", isMasked ? "border border-[var(--pv-accent)] text-[var(--pv-accent)]" : "bg-[var(--pv-accent)] text-background")}>
                    {isMasked ? "Reveal this token" : "Hide it and let the model guess"}
                  </button>
                )}
                {field.type === "num" ? (
                  <>
                    <input type="range" aria-label={field.key} min={0} max={1} step={0.002} value={Number(field.raw) ? Math.log(Number(field.raw)) / Math.log(3000) : 0} onChange={(event) => editField(lane, field, Number(event.target.value) ? (3000 ** Number(event.target.value)).toFixed(2) : "0.00")} className="w-full accent-[var(--pv-accent)]" />
                    <div className="mb-3 mt-1 flex justify-between font-mono text-xs text-foreground">
                      <span>{field.raw}</span>
                      <span>→ {toPairs([field])[0].value}</span>
                    </div>
                    <Say>A number becomes one of 100 percentile buckets, plus one bucket for exactly zero. Nearby amounts share a token. The bucket edges here are ours, because Revolut's are not published.</Say>
                  </>
                ) : field.lifelongTs ? (
                  <Say>A milestone from {formatTs(field.lifelongTs)}. It keeps its own time, t = {(row.t ?? 0).toFixed(1)}, which rotates its query and key in the Profile State Encoder.</Say>
                ) : (
                  <>
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {(OPTIONS[field.key] ?? [field.raw]).map((value) => (
                        <button key={value} type="button" aria-pressed={value === field.raw} onClick={() => editField(lane, field, value)} className={option(value === field.raw)}>{value}</button>
                      ))}
                    </div>
                    <Say>{field.type === "text" ? `Text is split into subwords: ${subwordsOf(field.raw).join(" + ")}. The key is repeated for each one.` : "A category maps to one token. Pick another value and watch the attention and the prediction change."}</Say>
                  </>
                )}
              </Popover>
            );
          })()}

          {panel?.kind === "embed" && (() => {
            const { lane } = panel;
            const index = activeRow(lane) ?? (lane === "event" && targetHere ? target.row : 0);
            const row = lanes[lane].rows[index];
            const e = lanes[lane].embeds[index];
            const max = Math.max(...e.sum.map(Math.abs));
            return (
              <Popover title="Embedding" left={at(232)} onClose={() => setPanel(null)}>
                <div className="mb-3 flex flex-wrap gap-1">
                  {lanes[lane].rows.map((item, i) => (
                    <button key={i} type="button" onClick={() => setPinned({ side: lane, row: i })} className={option(i === index)}>{item.value}</button>
                  ))}
                </div>
                {e.key && <Line label={`E(${row.key})`} note={`id ${model.id(`key:${row.key}`)}`}><Strip vec={e.key} max={max} /></Line>}
                <Line label={`${e.key ? "+ " : ""}E(${row.value})`} note={`id ${model.id(row.value)}`}><Strip vec={e.value} max={max} /></Line>
                {e.pos && <Line label={`+ position ${row.pos}`} note="fixed sin/cos"><Strip vec={e.pos} max={max} /></Line>}
                <Line label="= x" note="48 numbers"><Strip vec={e.sum} max={max} height={20} /></Line>
                <Say>{e.key ? "Key and value come from the same lookup table. The position only counts subwords inside one field, so the order of fields does not matter." : "This token has its own learned vector and no key or position."}</Say>
              </Popover>
            );
          })()}

          {panel?.kind === "mlp" && focus && (() => {
            const name = focus;
            const encoder = name === "history" ? trace.history : lanes[name].trace;
            const names = name === "history" ? slots : lanes[name].rows.map((row) => row.value);
            const index = activeRow(name) ?? (name === "history" ? target.event + 1 : name === "event" && targetHere ? target.row : 0);
            const layerIndex = Math.min(view[name].layer, encoder.layers.length - 1);
            const layer = encoder.layers[layerIndex];
            const hidden = layer.hidden[index];
            const max = Math.max(...hidden.map(Math.abs));
            const firing = hidden.filter((value) => value > 0.1 * max).length;
            return (
              <Popover title={`MLP, layer ${layerIndex + 1}`} left={at((name === "history" ? seq : e1) + 150)} onClose={() => setPanel(null)}>
                <div className="mb-3 flex flex-wrap gap-1">
                  {names.map((item, i) => (
                    <button key={i} type="button" onClick={() => setPinned({ side: name, row: i })} className={option(i === index)}>{item}</button>
                  ))}
                </div>
                <Line label="in" note="48 numbers"><Strip vec={layer.mid[index]} /></Line>
                <Line label="× W₁, then GELU" note={`192 units, ${firing} clearly on`}>
                  <div className="grid gap-px" style={{ gridTemplateColumns: "repeat(24, 1fr)" }}>
                    {Array.from(hidden, (value, i) => (
                      <div key={i} title={`unit ${i + 1}: ${value.toFixed(3)}`} className="aspect-square rounded-[1px]" style={{ background: value < 0 ? "var(--pv-q)" : "var(--pv-mlp)", opacity: 0.07 + 0.93 * Math.min(1, Math.abs(value) / max) }} />
                    ))}
                  </div>
                </Line>
                <Line label="× W₂" note="48 numbers"><Strip vec={layer.mlpOut[index]} /></Line>
                <Line label="in + out" note="residual sum"><Strip vec={layer.output[index]} height={20} /></Line>
                <Say>The same MLP is applied to every row separately. GELU lets positive units through and nearly silences negative ones.</Say>
              </Popover>
            );
          })()}

          {panel?.kind === "calendar" && (
            <Popover title={`Calendar of event ${selected + 1}`} left={at(e1R + 200)} onClose={() => setPanel(null)}>
              <CalendarPanel ts={events[selected].event.ts} calendar={events[selected].calendar} before={lanes.event.trace.output[0]} zt={trace.zt[selected]} after={trace.history.layers[0].input[slot]} />
            </Popover>
          )}

          {panel?.kind === "time" && (() => {
            const { side, tab } = panel;
            const history = side === "history";
            const list = history ? moments : milestones;
            const encoder = history ? trace.history : trace.profile;
            const oldest = list.reduce((best, m, i) => (m.t > list[best].t ? i : best), 0);
            const current = activeRow(side);
            const query = history ? slot : tab === "log" && !list[current ?? 0].t ? oldest : (current ?? 0);
            return (
              <Popover title={history ? "Time in the History Encoder" : "Time in the Profile State Encoder"} wide left={history && focus === null ? at(20) : at(e1 + 40)} onClose={() => setPanel(null)}>
                <TimePanel
                  tab={tab}
                  onTab={(next) => setPanel({ ...panel, tab: next })}
                  moments={list}
                  origin={history ? "before the latest event" : "since the milestone"}
                  trace={encoder}
                  layer={Math.min(view[side].layer, encoder.layers.length - 1)}
                  head={view[side].head}
                  query={query}
                  keyRow={Math.min(list.length - 1, ropeKey ?? (history ? record.look.source + 1 : oldest))}
                  onQuery={(i) => (history ? i > 0 && setSelected(i - 1) : setPinned({ side, row: i }))}
                  onKey={setRopeKey}
                  onHead={(head) => setView((old) => ({ ...old, [side]: { ...old[side], head } }))}
                  onAge={history ? setAge : undefined}
                />
              </Popover>
            );
          })()}

          {panel?.kind === "head" && prediction && (
            <Popover title="From vectors to a prediction" wide left={at(e2R - 830)} onClose={() => setPanel(null)}>
              <div className="grid gap-x-7 gap-y-4 md:grid-cols-[280px_1fr]">
              <div>
              <div className="mb-1.5 text-[13px] font-semibold text-foreground">1. Join three vectors</div>
              {inputs.map((input) => (
                <Line key={input.name} label={input.name} note={input.name === "[MASK]" ? "Event Encoder output" : "History Encoder output"}><Strip vec={input.vec!} /></Line>
              ))}
              <Line label="144 → linear → 48" note="one vector h"><Strip vec={prediction.hidden} height={20} /></Line>
              </div>
              <div>
              <div className="mb-1 text-[13px] font-semibold text-foreground">2. Compare h with every token in the vocabulary</div>
              <Say>Score = dot product with the token's embedding, from the same table used at the input. Softmax turns the {model.meta.vocab.length} scores into probabilities. Stronger colour means more likely.</Say>
              {(["amounts", "categories", "subwords", "keys", "special"] as TokenGroup[]).map((group) => {
                const members = model.meta.vocab.filter((token) => describeToken(token).group === group);
                const total = members.reduce((sum, token) => sum + prediction.p(token), 0);
                return (
                  <div key={group} className="mt-2.5">
                    <div className="mb-1 flex justify-between font-mono text-[11px]">
                      <span className="text-foreground">{group} <span className="text-muted-foreground">({members.length})</span></span>
                      <span className="text-muted-foreground">{percent(total)}</span>
                    </div>
                    <div className="flex flex-wrap gap-[2px]">
                      {members.map((token) => {
                        const p = prediction.p(token);
                        return (
                          <div
                            key={token}
                            onMouseMove={(event) => tip.current?.show(event, { title: token.replace("key:", ""), sub: percent(p), text: `${describeToken(token).text}${token === truth ? ", the hidden value" : ""}` })}
                            onMouseLeave={() => tip.current?.hide()}
                            className="h-[10px] w-[10px] rounded-[1px]"
                            style={{ background: `color-mix(in srgb, var(--pv-accent) ${Math.round(100 * Math.sqrt(p))}%, hsl(var(--foreground) / 0.09))`, outline: token === truth ? "1.5px solid hsl(var(--foreground))" : undefined }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <p className="mt-3 text-[13px] leading-[1.55] text-muted-foreground">PRAGMA's real vocabulary has about 28,000 value tokens. The outlined cell is the hidden value.</p>
              </div>
              </div>
            </Popover>
          )}
        </div>
      </div>

      <Tip ref={tip} />
      <p className="mt-6 max-w-4xl text-[13px] leading-6 text-muted-foreground">
        <span className="font-semibold text-foreground">What is running here.</span> Every number comes from a small model we trained ourselves, running in your browser. It has the layer counts and heads of PRAGMA-S
        (profile {model.meta.layers.profile}, event {model.meta.layers.event}, history {model.meta.layers.history}, 3 heads) but is 48 numbers wide instead of 192, with {Math.round(model.meta.params / 1000)}k parameters instead of 10M.
        It was trained with the paper's masking rates on {model.meta.users.toLocaleString("en-US")} synthetic users. Revolut's weights are not public, so its attention patterns and predictions show how the architecture works, not what PRAGMA itself learned.
      </p>
    </div>
  );
};
