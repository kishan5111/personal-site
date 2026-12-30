import type { RefObject } from "react";
import type { EncoderTrace } from "@/lib/pragma-model";
import { ACCENT, ATT, BG, EXPANDED, INK, K, MLP, MONO, MUTED, Q, RULE, TALL, TIME, V, band, clamp, curve, lerp, pressable } from "./flow";
import type { TipData, TipHandle } from "./shared";

export const Glass = ({ x, y, color = MUTED }: { x: number; y: number; color?: string }) => (
  <g stroke={color} strokeWidth={1.4} fill="none">
    <circle cx={x + 6} cy={y - 5} r={5.5} />
    <path d={`M${x + 10} ${y - 1}l4 4M${x + 3.5} ${y - 5}h5M${x + 6} ${y - 7.5}v5`} />
  </g>
);

export const Plus = ({ x, y }: { x: number; y: number }) => (
  <g>
    <circle cx={x} cy={y} r={8} fill={BG} stroke={INK} strokeWidth={1.1} />
    <path d={`M${x - 4} ${y}h8M${x} ${y - 4}v8`} stroke={INK} strokeWidth={1.3} />
  </g>
);

const Stepper = ({ x, y, text, name, onStep }: { x: number; y: number; text: string; name: string; onStep: (by: number) => void }) => (
  <g>
    <text x={x} y={y} fontSize={13} fontWeight={600} fill={MUTED}>{text}</text>
    {[-1, 1].map((by, index) => {
      const bx = x + text.length * 6.9 + 8 + index * 24;
      return (
        <g key={by} {...pressable(`${by < 0 ? "Previous" : "Next"} ${name}`, () => onStep(by))}>
          <rect x={bx} y={y - 14} width={20} height={19} rx={4} fill={BG} stroke={RULE} />
          <path d={by < 0 ? `M${bx + 12} ${y - 9}l-4.5 4.5 4.5 4.5` : `M${bx + 8} ${y - 9}l4.5 4.5-4.5 4.5`} fill="none" stroke={INK} strokeWidth={1.5} />
        </g>
      );
    })}
  </g>
);

export interface EncoderProps {
  x: number;
  /** Top of the first row, distance between rows, and total width. All of them animate. */
  top: number;
  pitch: number;
  width: number;
  /** Short line under the title in the overview. */
  note: string;
  /** 0 = collapsed, 1 = expanded */
  expand: number;
  /** 0 = only the attention weights, 1 = dot product, scaling and softmax side by side */
  attention: number;
  title: string;
  trace: EncoderTrace;
  labels: string[];
  /** Time coordinate of each row, when attention is rotated by it. */
  times: number[] | null;
  layer: number;
  head: number;
  active: number | null;
  onActive: (row: number | null) => void;
  onPin: (row: number) => void;
  onLayer: (layer: number) => void;
  onHead: (head: number) => void;
  onExpand: () => void;
  onCollapse: () => void;
  onAttention: () => void;
  onMlp: () => void;
  onTime: () => void;
  /** How visible each output row is: only some outputs are used further on. */
  outputWeight: (row: number) => number;
  outputColor: (row: number) => string;
  tip: RefObject<TipHandle>;
}

export const Encoder = (props: EncoderProps) => {
  const { x, top, pitch, width, note, expand, attention: a, title, trace, labels, times, layer, head, active, tip } = props;
  const n = labels.length;
  const bar = pitch * 0.74;
  const Y = (i: number) => top + pitch * (i + 0.5);
  const open = clamp(expand * 2 - 1);
  const shut = clamp(1 - expand * 2);
  // The collapsed card has three forms: roomy, narrow, and a single line.
  const line = clamp((13 - pitch) / 6);
  const roomy = clamp((width - 230) / 120) * (1 - line);
  const narrow = clamp((230 - width) / 80) * (1 - line);
  const cardH = Math.max(28, pitch * n + 12);
  const middle = top + (pitch * n) / 2;
  const now = trace.layers[layer];
  const h = now.heads[head];
  const layers = trace.layers.length;
  const dk = h.q[0].length;
  const d = now.input[0].length;

  const on = (row: number, data: TipData) => ({
    onMouseEnter: () => props.onActive(row),
    onMouseMove: (event: React.MouseEvent) => tip.current?.show(event, data),
    onMouseLeave: () => {
      props.onActive(null);
      tip.current?.hide();
    },
    onClick: () => props.onPin(row),
    style: { cursor: "pointer" },
  });
  const hint = (data: TipData) => ({
    onMouseMove: (event: React.MouseEvent) => tip.current?.show(event, data),
    onMouseLeave: () => tip.current?.hide(),
  });
  const dim = (row: number) => (active === null || active === row ? 1 : 0.14);
  // For the row being read, keys and values fade by how much attention they receive.
  const source = (row: number) => (active === null ? 1 : 0.1 + 0.9 * Math.min(1, h.weights[active][row] * 1.6));
  const move = { transition: "opacity .15s" };

  // Horizontal positions, relative to x.
  const qkv = 66;
  const cardL = 128;
  const cardR = lerp(472, 694, a);
  const post = lerp(508, 726, a);
  const mlp = lerp(590, 748, a);
  const out = lerp(660, 764, a);
  const later = 1 - 0.86 * a;

  const slot = TALL / n;
  const tallY = (i: number) => top + slot * (i + 0.5);
  const cell = (slot * 0.92) / 3;
  const cellY = (i: number, which: number) => tallY(i) + (which - 1) * cell;

  const mp = Math.min(20, lerp(145, 118, a) / n);
  const size = n * mp;
  const mx = cardL + 130;
  const my = top + 184;
  const step = 134;
  const listPitch = Math.min(12, 108 / n);
  const listK = (i: number) => top + 42 + i * listPitch;
  const listQ = (i: number) => my + (i + 0.5) * mp;
  const listV = (i: number) => top + 364 + i * listPitch;
  const tick = cardL + 86;
  const outTick = cardR - 36;
  const soft = mx + 2 * step * a;

  const matrix = (left: number, values: number[][], kind: "dot" | "scaled" | "weights", opacity: number) => {
    const flat = values.flat();
    const lo = kind === "weights" ? 0 : Math.min(...flat);
    const hi = kind === "weights" ? 1 : Math.max(...flat);
    return (
      <g opacity={opacity} pointerEvents={opacity < 0.5 ? "none" : undefined}>
        {values.map((row, i) =>
          row.map((value, j) => {
            const strength = (value - lo) / (hi - lo || 1);
            const formula =
              kind === "dot" ? `q · k = ${value.toFixed(2)}` : kind === "scaled" ? `${h.dot[i][j].toFixed(2)} ÷ √${dk} = ${value.toFixed(2)}` : `weight ${(100 * value).toFixed(1)}%`;
            return (
              <g key={`${i}-${j}`} {...on(i, {
                title: `${labels[i]} → ${labels[j]}`,
                sub: formula,
                text: `${kind === "weights" ? `${labels[i]} takes ${(100 * value).toFixed(1)}% of its new content from ${labels[j]}.` : `How well the query of ${labels[i]} matches the key of ${labels[j]}.`}${times ? ` They are ${Math.abs(times[i] - times[j]).toFixed(1)} apart in soft-log time.` : ""}`,
              })}>
                <rect x={left + j * mp} y={my + i * mp} width={mp} height={mp} fill="transparent" />
                <circle cx={left + (j + 0.5) * mp} cy={my + (i + 0.5) * mp} r={mp * 0.42} fill={INK} fillOpacity={0.06} />
                <circle cx={left + (j + 0.5) * mp} cy={my + (i + 0.5) * mp} r={mp * 0.42} fill={ATT} fillOpacity={(kind === "weights" ? strength ** 0.7 : strength * 0.9) * dim(i)} style={{ transition: "fill-opacity .25s" }} />
              </g>
            );
          }),
        )}
        {active !== null && <rect x={left - 1.5} y={my + active * mp - 0.5} width={size + 3} height={mp + 1} rx={mp / 2} fill="none" stroke={ACCENT} strokeWidth={1.4} pointerEvents="none" />}
      </g>
    );
  };

  return (
    <g transform={`translate(${x} 0)`}>
      {/* Title when expanded */}
      {open > 0 && (
        <g opacity={open}>
          <text x={0} y={top - 74} fontSize={18} fontWeight={600} fill={INK}>{title}</text>
          <Stepper x={title.length * 9.6 + 14} y={top - 74} text={`Layer ${layer + 1} of ${layers}`} name="layer" onStep={(by) => props.onLayer((layer + by + layers) % layers)} />
          <g {...pressable(`Close the ${title}`, props.onCollapse)}>
            <rect className="pv-press-frame" x={EXPANDED - 74} y={top - 92} width={86} height={25} rx={5} fill={BG} stroke={MUTED} />
            <text x={EXPANDED - 31} y={top - 75} fontSize={13} fontWeight={600} fill={INK} textAnchor="middle">Collapse</text>
          </g>
        </g>
      )}

      {/* Collapsed */}
      {shut > 0 && (
        <g opacity={shut} pointerEvents={shut < 1 ? "none" : undefined}>
          {labels.map((_, i) => (
            <g key={i}>
              <path d={band(8, Y(i), bar, width / 2, Y(i), bar)} fill={INK} fillOpacity={0.08} />
              <path d={band(width / 2, Y(i), bar, width, Y(i), bar)} fill={props.outputColor(i)} fillOpacity={0.05 + 0.13 * props.outputWeight(i)} />
            </g>
          ))}
          <g {...pressable(`Expand the ${title}`, props.onExpand)} {...hint({ title, sub: `${layers} ${layers === 1 ? "layer" : "layers"} · ${n} × ${d} in and out`, text: "Click to expand it and see queries, keys, values, attention and the MLP." })}>
            {(() => {
              const left = lerp(18, 54, roomy);
              const w = width - 2 * left - lerp(4, 0, roomy);
              const sheets = Math.min(4, layers - 1);
              const cy = middle;
              const last = trace.layers[layers - 1].heads;
              const dots = (cx: number, size: number) =>
                last[0].weights.map((row, i) =>
                  row.map((_, j) => {
                    const mean = last.reduce((sum, one) => sum + one.weights[i][j], 0) / last.length;
                    const p = size / n;
                    return <circle key={`${i}-${j}`} cx={cx - size / 2 + (j + 0.5) * p} cy={cy - size / 2 + (i + 0.5) * p} r={p * 0.42} fill={ATT} fillOpacity={0.08 + 0.92 * mean ** 0.7} />;
                  }),
                );
              const box = Math.max(1, Math.min(104, cardH - 74));
              const at = left + w * 0.27;
              const mlpX = left + w * 0.72;
              return (
                <>
                  {Array.from({ length: sheets }, (_, i) => sheets - i).map((i) => (
                    <rect key={i} x={left + i * 3.5} y={middle - cardH / 2 + i * 3.5} width={w} height={cardH} rx={7} fill={BG} stroke={RULE} />
                  ))}
                  <rect className="pv-press-frame" x={left} y={middle - cardH / 2} width={w} height={cardH} rx={7} fill={BG} stroke={MUTED} />
                  {line > 0 && (
                    <text x={width / 2} y={cy + 4.5} fontSize={13} fontWeight={600} fill={INK} textAnchor="middle" opacity={line} className="pv-press-text">
                      {title}
                      <tspan fontWeight={400} fill={MUTED} dx={8}>{layers} {layers === 1 ? "layer" : "layers"}, click to expand</tspan>
                    </text>
                  )}
                  {narrow > 0 && (
                    <g opacity={narrow}>
                      {dots(width / 2 - 2, 58)}
                      <text x={width / 2 - 2} y={middle + cardH / 2 - 10} fontSize={11} fontWeight={600} fill={INK} textAnchor="middle">expand</text>
                    </g>
                  )}
                  {roomy > 0 && (
                    <g opacity={roomy}>
                      <path d={`M${left} ${cy}H${left + w}`} stroke={MUTED} strokeWidth={1.1} />
                      <rect x={at - box / 2 - 7} y={cy - box / 2 - 7} width={box + 14} height={box + 14} rx={5} fill={BG} stroke={RULE} />
                      {dots(at, box)}
                      <text x={at} y={cy - box / 2 - 14} fontSize={12.5} fontWeight={600} fill={ATT} textAnchor="middle">Self-attention</text>
                      <path d={`M${left + 14} ${cy}V${cy + box / 2 + 17}H${left + w * 0.52}V${cy + 8}M${left + w * 0.52 + 16} ${cy}V${cy + box / 2 + 17}H${left + w * 0.91}V${cy + 8}`} fill="none" stroke={MUTED} strokeDasharray="3 3" />
                      <Plus x={left + w * 0.52} y={cy} />
                      <path d={`M${mlpX - 27} ${cy - box * 0.2}L${mlpX - 7} ${cy - box / 2}H${mlpX + 7}L${mlpX + 27} ${cy - box * 0.2}V${cy + box * 0.2}L${mlpX + 7} ${cy + box / 2}H${mlpX - 7}L${mlpX - 27} ${cy + box * 0.2}Z`} fill={BG} />
                      <path d={`M${mlpX - 27} ${cy - box * 0.2}L${mlpX - 7} ${cy - box / 2}H${mlpX + 7}L${mlpX + 27} ${cy - box * 0.2}V${cy + box * 0.2}L${mlpX + 7} ${cy + box / 2}H${mlpX - 7}L${mlpX - 27} ${cy + box * 0.2}Z`} fill={MLP} fillOpacity={0.3} stroke={MLP} />
                      <text x={mlpX} y={cy - box / 2 - 14} fontSize={12.5} fontWeight={600} fill={MLP} textAnchor="middle">MLP</text>
                      <Plus x={left + w * 0.91} y={cy} />
                      <text x={left + 12} y={middle + cardH / 2 - 9} fontSize={11.5} fill={MUTED}>× {layers} {layers === 1 ? "layer" : "layers"}{times && <tspan fill={TIME} fontWeight={600} dx={8}>RoPE by time</tspan>}</text>
                      <text x={left + w - 12} y={middle + cardH / 2 - 9} fontSize={12} fontWeight={600} fill={INK} textAnchor="end">expand +</text>
                    </g>
                  )}
                </>
              );
            })()}
            {roomy > 0 && (
              <text x={54} y={middle - cardH / 2 - 11} fontSize={16} fontWeight={600} fill={INK} opacity={roomy} className="pv-press-text">
                {title}
                <tspan dx={9} fontSize={11.5} fontWeight={400} fill={MUTED}>{note}</tspan>
              </text>
            )}
            {narrow > 0 && (
              <text y={top - 32} fontSize={14} fontWeight={600} fill={INK} textAnchor="middle" opacity={narrow} className="pv-press-text">
                <tspan x={width / 2}>{title.replace(" Encoder", "")}</tspan>
                <tspan x={width / 2} dy={17}>Encoder</tspan>
              </text>
            )}
          </g>
        </g>
      )}

      {/* Expanded */}
      {open > 0 && (
        <g opacity={open} pointerEvents={open < 1 ? "none" : undefined}>
          {/* input → Q, K, V */}
          {labels.map((label, i) => (
            <g key={i} opacity={dim(i)} style={move}>
              <path className="pv-flowband" d={band(12, Y(i), bar, qkv, tallY(i), slot * 0.92)} fill={INK} fillOpacity={0.08} {...on(i, { title: `${label} enters layer ${layer + 1}`, sub: `${d} numbers`, vec: now.input[i], text: "After a LayerNorm, three learned matrices turn this vector into a query, a key and a value." })} />
            </g>
          ))}
          {labels.map((label, i) =>
            [
              { name: "Query", color: Q, vec: h.q[i], y: listQ(i), text: "What this row is looking for." },
              { name: "Key", color: K, vec: h.k[i], y: listK(i), text: "What this row offers to be found by." },
              { name: "Value", color: V, vec: h.v[i], y: listV(i), text: "What this row hands over when it is attended to." },
            ].map((part, which) => {
              const fade = which === 0 ? dim(i) : source(i);
              return (
                <g key={`${i}-${part.name}`} opacity={fade} style={move} {...on(i, { title: `${part.name} of ${label}`, sub: `head ${head + 1} · ${dk} of ${d} numbers`, vec: part.vec, text: part.text + (times && which < 2 ? ` Already rotated by t = ${times[i].toFixed(1)} (RoPE).` : "") })}>
                  <path d={band(qkv + 13, cellY(i, which), cell - 1, tick, part.y, 1.5)} fill={part.color} fillOpacity={0.13} />
                  <path d={curve(qkv + 13, cellY(i, which), tick, part.y)} fill="none" stroke={part.color} strokeWidth={active === i || (active !== null && which > 0 && h.weights[active][i] > 0.25) ? 2 : 1} strokeOpacity={0.65} />
                  <rect x={qkv} y={cellY(i, which) - cell / 2 + 0.5} width={13} height={cell - 1} rx={1.5} fill={part.color} fillOpacity={0.85} />
                  {cell > 12 && <text x={qkv + 6.5} y={cellY(i, which) + 3.5} fontSize={9.5} fontWeight={700} fill={BG} textAnchor="middle" pointerEvents="none">{part.name[0]}</text>}
                </g>
              );
            }),
          )}

          {/* Head card */}
          {Array.from({ length: now.heads.length - 1 }, (_, i) => now.heads.length - 1 - i).map((i) => (
            <rect key={i} x={cardL + i * 6} y={top + i * 6} width={cardR - cardL} height={TALL} rx={8} fill={BG} stroke={RULE} />
          ))}
          <rect x={cardL} y={top} width={cardR - cardL} height={TALL} rx={8} fill={BG} fillOpacity={0.94} stroke="hsl(var(--foreground) / 0.28)" />
          {([["Key", K, listK, h.k], ["Query", Q, listQ, h.q], ["Value", V, listV, h.v]] as const).map(([name, color, list, vecs]) => (
            <g key={name}>
              <text x={tick + 13} y={list(0) - 12} fontSize={13} fontWeight={600} fill={color} textAnchor="end">{name}</text>
              {labels.map((label, i) => (
                <g key={i} opacity={name === "Query" ? dim(i) : source(i)} style={move} {...on(i, { title: `${name} of ${label}`, sub: `head ${head + 1} · ${dk} numbers`, vec: vecs[i] })}>
                  <rect x={cardL + 4} y={list(i) - listPitch / 2} width={tick - cardL + 8} height={listPitch} fill="transparent" />
                  <text x={tick - 5} y={list(i) + 3.2} fontSize={Math.min(10, listPitch - 1)} fill={INK} textAnchor="end">{label.length > 14 ? `${label.slice(0, 13)}…` : label}</text>
                  <rect x={tick} y={list(i) - 1.25} width={12} height={2.5} fill={color} />
                </g>
              ))}
            </g>
          ))}
          {labels.map((_, i) => (
            <g key={i} pointerEvents="none">
              <path d={`M${tick + 12} ${listK(i)}H${mx + (i + 0.5) * mp - 6}q6 0 6 6V${my - 1}`} fill="none" stroke={K} strokeOpacity={0.5 * source(i)} strokeWidth={1.1} />
              <path d={`M${tick + 12} ${listQ(i)}H${mx - 1}`} stroke={Q} strokeOpacity={0.5 * dim(i)} strokeWidth={1.1} />
              <path d={curve(soft + size + 3, listQ(i), outTick, listQ(i))} fill="none" stroke={ATT} strokeOpacity={0.45 * dim(i)} strokeWidth={1.1} />
            </g>
          ))}
          {/* Values into the output, weighted by attention */}
          {active === null ? (
            <g fill={V} fillOpacity={0.1} pointerEvents="none">
              <rect x={tick + 12} y={listV(0) - listPitch / 2} width={soft + size - tick - 14} height={listPitch * n} />
              <path d={band(soft + size - 2, (listV(0) + listV(n - 1)) / 2, listPitch * n, outTick, (listQ(0) + listQ(n - 1)) / 2, size)} />
            </g>
          ) : (
            labels.map((_, j) => (
              <path key={j} d={`M${tick + 12} ${listV(j)}H${soft + size - 30}C${outTick} ${listV(j)} ${soft + size - 10} ${listQ(active)} ${outTick} ${listQ(active)}`} fill="none" stroke={V} strokeOpacity={0.55} strokeWidth={h.weights[active][j] * 13} pointerEvents="none" />
            ))
          )}
          {a > 0 && matrix(mx, h.dot, "dot", a)}
          {a > 0 && matrix(mx + step * a, h.scaled, "scaled", a)}
          {matrix(soft, h.weights, "weights", 1)}
          <g {...pressable(a > 0.5 ? "Close the attention steps" : "Open the attention steps", props.onAttention)}>
            {a < 0.5 ? (
              <g opacity={1 - 2 * a}>
                <rect x={mx - 6} y={my + size + 6} width={130} height={24} fill="transparent" />
                <text x={mx} y={my + size + 23} fontSize={14} fontWeight={600} fill={INK} className="pv-press-text">Attention</text>
                <Glass x={mx + 70} y={my + size + 23} />
              </g>
            ) : (
              <g opacity={2 * a - 1}>
                {[["Dot product", "Q · Kᵀ", mx], ["Scaling", `÷ √${dk}`, mx + step], ["Softmax", "each row sums to 1", mx + 2 * step]].map(([name, formula, left]) => (
                  <g key={name}>
                    <text x={(left as number) + size / 2} y={my + size + 22} fontSize={13} fontWeight={600} fill={INK} textAnchor="middle">{name}</text>
                    <text x={(left as number) + size / 2} y={my + size + 38} fontSize={11} fontFamily={MONO} fill={MUTED} textAnchor="middle">{formula}</text>
                  </g>
                ))}
                <text x={cardR - 14} y={top + 24} fontSize={12.5} fontWeight={600} fill={INK} textAnchor="end">close ×</text>
              </g>
            )}
          </g>
          {/* RoPE: queries and keys pass through a rotation, values do not */}
          {times && (
            <g {...pressable(`Open RoPE of the ${title}`, props.onTime)}>
              {([["Key", listK, listPitch, h.k], ["Query", listQ, mp, h.q]] as const).map(([name, list, rowH, vecs]) => {
                const r = Math.min(6.5, rowH / 2 - 0.6);
                return (
                  <g key={name}>
                    <rect className="pv-press-frame" x={tick + 17} y={list(0) - rowH / 2 - 3} width={20} height={rowH * n + 6} rx={5} fill={BG} stroke={TIME} strokeWidth={1.2} />
                    <rect x={tick + 17} y={list(0) - rowH / 2 - 3} width={20} height={rowH * n + 6} rx={5} fill={TIME} fillOpacity={0.12} />
                    <text x={tick + 18} y={list(0) - 12} fontSize={10.5} fontWeight={700} fill={TIME} className="pv-press-text" stroke={BG} strokeWidth={3} paintOrder="stroke">RoPE</text>
                    {times.map((t, i) => (
                      <g key={i} opacity={name === "Query" ? dim(i) : source(i)} {...hint({ title: `${name} of ${labels[i]}, rotated`, sub: `t = ${t.toFixed(1)}`, vec: vecs[i], text: t ? "Each pair of numbers is turned by t × θ, before queries and keys are compared. Click to see it." : "t = 0, so this one is not turned. Click to see how rotation works." })}>
                        <rect x={tick + 17} y={list(i) - rowH / 2} width={20} height={rowH} fill="transparent" />
                        <circle cx={tick + 27} cy={list(i)} r={r} fill={BG} stroke={TIME} strokeWidth={0.8} />
                        <path d={`M${tick + 27} ${list(i)}l${r * Math.cos(t * 0.01)} ${-r * Math.sin(t * 0.01)}`} stroke={TIME} strokeWidth={1.6} />
                      </g>
                    ))}
                  </g>
                );
              })}
            </g>
          )}
          <text x={outTick + 6} y={listQ(0) - 12} fontSize={13} fontWeight={600} fill={ATT} textAnchor="middle">Out</text>
          <Stepper x={cardR - 142} y={(top + TALL) - 14} text={`Head ${head + 1} of ${now.heads.length}`} name="head" onStep={(by) => props.onHead((head + by + now.heads.length) % now.heads.length)} />

          {/* Out → residual sum → MLP → residual sum */}
          <g opacity={later}>
            {labels.map((label, i) => (
              <g key={i} opacity={dim(i)} style={move}>
                <g {...on(i, { title: `Attention output for ${label}`, sub: `3 heads × ${dk} → ${d} numbers`, vec: now.attnOut[i], text: "The weighted sums of all heads, joined and mixed by one more matrix." })}>
                  <rect x={outTick} y={listQ(i) - 1.25} width={12} height={2.5} fill={ATT} />
                  <path d={band(outTick + 12, listQ(i), 2, post, Y(i), bar)} fill={ATT} fillOpacity={0.16} />
                </g>
                <path className="pv-flowband" d={band(post + 11, Y(i), bar, mlp, tallY(i), slot * 0.9)} fill={MLP} fillOpacity={0.14} {...on(i, { title: `${label} enters the MLP`, sub: `${d} → ${now.hidden[i].length} numbers`, vec: now.mid[i], text: "The attention output has been added to what came in (residual)." })} />
                <path className="pv-flowband" d={band(mlp + 13, tallY(i), slot * 0.9, out, Y(i), bar)} fill={MLP} fillOpacity={0.14} {...on(i, { title: `${label} leaves the MLP`, sub: `${now.hidden[i].length} → ${d} numbers`, vec: now.mlpOut[i] })} />
                <rect x={post} y={Y(i) - bar / 2} width={11} height={bar} rx={1.5} fill={ATT} fillOpacity={0.75} {...on(i, { title: `${label} after attention`, sub: `${d} numbers`, vec: now.mid[i], text: "Input + attention output." })} />
                <rect x={mlp} y={tallY(i) - slot * 0.45} width={13} height={slot * 0.9} rx={1.5} fill={MLP} fillOpacity={0.85} {...on(i, { title: `MLP hidden units of ${label}`, sub: `${now.hidden[i].length} numbers after GELU`, vec: now.hidden[i], text: "Click the MLP title to open it." })} />
                <rect x={out} y={Y(i) - bar / 2} width={11} height={bar} rx={1.5} fill={INK} fillOpacity={0.8} {...on(i, { title: `${label} after layer ${layer + 1}`, sub: `${d} numbers`, vec: now.output[i], text: "Input + attention output + MLP output." })} />
                <path className="pv-flowband" d={band(out + 11, Y(i), bar, EXPANDED, Y(i), bar)} fill={props.outputColor(i)} fillOpacity={0.05 + 0.13 * props.outputWeight(i)} />
              </g>
            ))}
            {/* residual paths, drawn above the rows */}
            {([[20, post + 5.5], [post + 24, out + 5.5]] as const).map(([from, to], index) => (
              <g key={index} {...hint({ title: "Residual connection", text: index ? "What enters the MLP is added back to what leaves it." : "What enters attention is added back to what leaves it, so the layer only has to learn a change." })}>
                <path d={`M${from} ${top + 2}V${top - 10}q0 -8 8 -8H${to - 8}q8 0 8 8V${top - 1}`} fill="none" stroke={MUTED} strokeWidth={1.1} strokeDasharray="3 3" />
                <Plus x={to} y={top - 4} />
              </g>
            ))}
            <text x={30} y={top - 24} fontSize={11} fill={MUTED}>residual</text>
            {layers > 1 && a < 0.5 && (
              <g opacity={1 - 2 * a} {...pressable("Go to the next layer", () => props.onLayer((layer + 1) % layers))}>
                {[0, 1, 2].slice(0, Math.min(3, layers - 1)).map((i) => (
                  <rect key={i} x={out + 40 + i * 13} y={top - 4} width={8} height={pitch * n + 8} rx={3} fill={BG} stroke={MUTED} strokeOpacity={0.6} />
                ))}
                <text x={out + 62} y={top + pitch * n + 24} fontSize={11.5} fill={MUTED} textAnchor="middle" className="pv-press-text">
                  {layer < layers - 1 ? `${layers - 1 - layer} more ${layers - 1 - layer === 1 ? "layer" : "layers"}` : "back to layer 1"}
                </text>
              </g>
            )}
          </g>
          <text x={cardL} y={top - 34} fontSize={14} fontWeight={600} fill={MUTED}>Multi-head self-attention</text>
          <g opacity={later} {...pressable("Open the MLP", props.onMlp)}>
            <rect x={mlp - 22} y={top - 50} width={64} height={24} fill="transparent" />
            <text x={mlp - 14} y={top - 34} fontSize={14} fontWeight={600} fill={MLP} className="pv-press-text">MLP</text>
            <Glass x={mlp + 20} y={top - 34} />
          </g>
        </g>
      )}

      {/* Input and output bars are shared by both states */}
      {labels.map((label, i) => (
        <g key={i} opacity={dim(i)} style={move}>
          <rect x={0} y={Y(i) - bar / 2} width={12} height={bar} rx={1.5} fill={INK} fillOpacity={0.8} {...on(i, { title: `${label}, input`, sub: `${d} numbers`, vec: trace.layers[0].input[i] })} />
          <rect x={width} y={Y(i) - bar / 2} width={12} height={bar} rx={1.5} fill={props.outputColor(i)} fillOpacity={0.18 + 0.82 * props.outputWeight(i)} {...on(i, { title: `${label}, output of the ${title}`, sub: `${d} numbers after ${layers} ${layers === 1 ? "layer" : "layers"}`, vec: trace.output[i], text: props.outputWeight(i) < 1 ? "Not used for the current prediction." : undefined })} />
        </g>
      ))}
    </g>
  );
};
