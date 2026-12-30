import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Vec } from "@/lib/pragma-model";

export interface TipData {
  title: string;
  sub?: string;
  text?: string;
  vec?: Vec;
}
export interface TipHandle {
  show: (event: { clientX: number; clientY: number }, data: TipData) => void;
  hide: () => void;
}

/** One row of numbers as colour: blue is negative, orange is positive. */
export const Strip = ({ vec, height = 14, max }: { vec: Vec; height?: number; max?: number }) => {
  const scale = max ?? Math.max(1e-6, ...vec.map(Math.abs));
  return (
    <div className="flex w-full overflow-hidden rounded-[2px]" style={{ height }}>
      {Array.from(vec, (value, index) => (
        <div
          key={index}
          title={value.toFixed(3)}
          className="flex-1"
          style={{ background: value < 0 ? "var(--pv-q)" : "var(--pv-accent)", opacity: 0.06 + 0.94 * Math.min(1, Math.abs(value) / scale) }}
        />
      ))}
    </div>
  );
};

/** Follows the pointer. Keeps its own state so moving the mouse does not redraw the diagram. */
export const Tip = forwardRef<TipHandle>((_, ref) => {
  const [state, setState] = useState<{ x: number; y: number; data: TipData } | null>(null);
  useImperativeHandle(ref, () => ({
    show: (event, data) => setState({ x: event.clientX, y: event.clientY, data }),
    hide: () => setState(null),
  }));
  if (!state) return null;
  const { x, y, data } = state;
  const left = Math.max(8, Math.min(x + 16, window.innerWidth - 300));
  const below = y < window.innerHeight - 190;
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[60] w-[284px] rounded-md border border-border bg-background px-3 py-2.5 shadow-lg"
      style={{ left, top: below ? y + 16 : undefined, bottom: below ? undefined : window.innerHeight - y + 14 }}
    >
      <div className="text-[13px] font-semibold text-foreground">{data.title}</div>
      {data.sub && <div className="font-mono text-[11px] text-muted-foreground">{data.sub}</div>}
      {data.vec && (
        <div className="mt-2">
          <Strip vec={data.vec} />
          <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
            [{Array.from(data.vec.slice(0, 5), (value) => value.toFixed(2)).join(", ")}, …]
          </div>
        </div>
      )}
      {data.text && <div className="mt-1.5 text-xs leading-[1.5] text-muted-foreground">{data.text}</div>}
    </div>
  );
});
Tip.displayName = "Tip";

/** Eases a number toward its target, for layout transitions. */
// eslint-disable-next-line react-refresh/only-export-components
export const useEased = (target: number, ms = 480) => {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = still ? 1 : Math.min(1, Math.max(0, (now - start) / ms));
      current.current = from + (target - from) * (1 - (1 - t) ** 3);
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return value;
};
