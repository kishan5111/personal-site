// Geometry, colours and small helpers shared by the live diagram.
import type { KeyboardEvent } from "react";

export const TALL = 480;
export const EXPANDED = 780;
export const INK = "hsl(var(--foreground))";
export const MUTED = "hsl(var(--muted-foreground))";
export const RULE = "hsl(var(--border))";
export const BG = "hsl(var(--background))";
export const ACCENT = "var(--pv-accent)";
export const Q = "var(--pv-q)";
export const K = "var(--pv-k)";
export const V = "var(--pv-v)";
/** Attention weights and what they carry. */
export const ATT = "var(--pv-attn)";
export const TIME = "var(--pv-time)";
export const MLP = "var(--pv-mlp)";
export const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (t: number) => Math.min(1, Math.max(0, t));

export const band = (x1: number, y1: number, h1: number, x2: number, y2: number, h2: number) => {
  const m = (x1 + x2) / 2;
  return `M${x1} ${y1 - h1 / 2}C${m} ${y1 - h1 / 2} ${m} ${y2 - h2 / 2} ${x2} ${y2 - h2 / 2}V${y2 + h2 / 2}C${m} ${y2 + h2 / 2} ${m} ${y1 + h1 / 2} ${x1} ${y1 + h1 / 2}Z`;
};
export const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const m = (x1 + x2) / 2;
  return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
};

export const pressable = (label: string, action: () => void) => ({
  role: "button" as const,
  tabIndex: 0,
  "aria-label": label,
  className: "pv-press",
  onClick: action,
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  },
});
