import { Children, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TokenKind } from "@/lib/pragma";

// Value-type colours match the token strips on the flow canvas (see .pv in index.css).
const tokenStyles: Record<TokenKind, string> = {
  key: "bg-[color-mix(in_srgb,var(--pv-key)_30%,transparent)] text-foreground",
  num: "bg-[color-mix(in_srgb,var(--pv-num)_26%,transparent)] text-foreground",
  cat: "bg-[color-mix(in_srgb,var(--pv-cat)_24%,transparent)] text-foreground",
  text: "bg-[color-mix(in_srgb,var(--pv-text)_26%,transparent)] text-foreground",
  special: "bg-foreground text-background",
  time: "border border-dashed border-foreground/40 text-foreground",
  mask: "bg-[var(--pv-accent)] text-white dark:text-black",
};

const swatchStyles: Record<TokenKind, string> = {
  key: "bg-[var(--pv-key)]",
  num: "bg-[var(--pv-num)]",
  cat: "bg-[var(--pv-cat)]",
  text: "bg-[var(--pv-text)]",
  special: "bg-foreground",
  time: "border border-dashed border-foreground/60",
  mask: "bg-[var(--pv-accent)]",
};

const tokenLabels: Record<TokenKind, string> = {
  key: "key",
  num: "number → percentile bucket",
  cat: "category → one token",
  text: "text → subwords",
  special: "special token",
  time: "time",
  mask: "[MASK]",
};

export const Tok = ({
  kind,
  children,
  className,
  title,
}: {
  kind: TokenKind;
  children: ReactNode;
  className?: string;
  title?: string;
}) => (
  <span
    title={title}
    className={cn(
      "inline-flex items-center whitespace-nowrap rounded-[3px] px-1.5 py-0.5 font-mono text-xs",
      tokenStyles[kind],
      className,
    )}
  >
    {children}
  </span>
);

export const Legend = ({ kinds }: { kinds: TokenKind[] }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
    {kinds.map((kind) => (
      <span key={kind} className="inline-flex items-center gap-1.5">
        <span className={cn("h-2.5 w-2.5 rounded-[2px]", swatchStyles[kind])} />
        {tokenLabels[kind]}
      </span>
    ))}
  </div>
);

/** A figure: a thin rule, a caption line, then the content. No box. */
export const Block = ({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) => (
  <figure className="min-w-0 border-t border-foreground/70 pt-3">
    <figcaption className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <span className="text-[15px] font-semibold text-foreground">
        <M>{title}</M>
      </span>
      {note && (
        <span className="text-xs text-muted-foreground">
          <M>{note}</M>
        </span>
      )}
    </figcaption>
    {children}
  </figure>
);

const SUBSCRIPTS: Record<string, string> = { "ₐ": "a", "ₑ": "e", "ₕ": "h", "ₜ": "t", "ᵢ": "i", "ⱼ": "j", "ₖ": "k" };

/** Renders Unicode subscript letters as real <sub> elements, which monospace fonts draw badly. */
export const M = ({ children }: { children: ReactNode }) => (
  <>
    {Children.map(children, (child) =>
      typeof child === "string"
        ? child
            .split(/([ₐₑₕₜᵢⱼₖ])/)
            .map((part, index) => (SUBSCRIPTS[part] ? <sub key={index}>{SUBSCRIPTS[part]}</sub> : part))
        : child,
    )}
  </>
);

/** A formula or shape rendered in monospace, marked by an accent rule. */
export const Formula = ({ children }: { children: ReactNode }) => (
  <div className="overflow-x-auto border-l-2 border-[var(--pv-accent)] py-1 pl-3 font-mono text-[13px] leading-6 text-foreground">
    <M>{children}</M>
  </div>
);

/** Facts quoted from the paper, each with its section reference. Sits in the margin on wide screens. */
export const PaperFacts = ({ items }: { items: { text: ReactNode; ref: string }[] }) => (
  <aside className="pv-notes border-t border-border pt-3 xl:border-t-0 xl:pt-0">
    <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
      From the paper
    </div>
    <ul className="space-y-3.5 text-[13px] leading-[1.55] text-muted-foreground">
      {items.map((item, index) => (
        <li key={index}>
          <span className="mr-1.5 whitespace-nowrap font-mono text-[11px] text-[var(--pv-accent)]">{item.ref}</span>
          {item.text}
        </li>
      ))}
    </ul>
  </aside>
);

/** Plain text toggle: the current option is underlined in the accent colour. */
export const Segmented = <T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) => (
  <div role="group" aria-label={label} className="inline-flex flex-wrap items-baseline gap-x-4 gap-y-1">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={option.value === value}
        onClick={() => onChange(option.value)}
        className={cn(
          "border-b-2 pb-0.5 text-sm transition-colors",
          option.value === value
            ? "border-[var(--pv-accent)] font-semibold text-foreground"
            : "border-transparent text-muted-foreground hover:text-foreground",
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
);

/**
 * Square attention-pattern grid: cell (row, col) is lit when token `row` may attend
 * to token `col`. Shows which tokens can see each other, not learned weights.
 */
export const AttentionGrid = ({
  groups,
  canAttend,
  cell = 11,
}: {
  /** Group id for each token; a thin gap is drawn between groups. */
  groups: number[];
  canAttend: (row: number, col: number) => boolean;
  cell?: number;
}) => {
  const n = groups.length;
  const offset = (index: number) => index * cell + groups[index] * 4;
  const size = offset(n - 1) + cell;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      style={{ width: size, maxWidth: "100%" }}
      role="img"
      aria-label="Attention pattern"
    >
      {groups.map((_, row) =>
        groups.map((__, col) => (
          <rect
            key={`${row}-${col}`}
            x={offset(col)}
            y={offset(row)}
            width={cell - 1.5}
            height={cell - 1.5}
            fill={canAttend(row, col) ? "hsl(var(--foreground) / 0.78)" : "hsl(var(--foreground) / 0.08)"}
          />
        )),
      )}
    </svg>
  );
};
