import { useEffect, useState, type ComponentType } from "react";
import {
  MODELS,
  STAGES,
  estimateParams,
  type Mode,
  type ModelSize,
  type StageId,
} from "@/lib/pragma";
import { Explorer } from "@/components/pragma/Explorer";
import {
  EmbedStage,
  EventStage,
  HeadStage,
  HistoryStage,
  ProfileStage,
  RecordStage,
  TokensStage,
  type StageProps,
} from "@/components/pragma/stages";
import { Block, Segmented } from "@/components/pragma/ui";

const PAPER_URL = "https://arxiv.org/abs/2604.08649";

const stagePanels: Record<StageId, { component: ComponentType<StageProps>; summary: string }> = {
  record: {
    component: RecordStage,
    summary:
      "The input is one user record: a timestamped history of events plus a snapshot of the user's profile, cut off at an evaluation point.",
  },
  tokens: {
    component: TokensStage,
    summary:
      "Each field is split into a key token, one or more value tokens, and time. Numbers, categories and text are each tokenised differently.",
  },
  embed: {
    component: EmbedStage,
    summary:
      "Every key–value pair turns into one vector: the key embedding plus the value embedding plus a position within the field.",
  },
  event: {
    component: EventStage,
    summary:
      "A Transformer reads each event separately and compresses it into a single [EVT] vector. Calendar features are then added to it.",
  },
  profile: {
    component: ProfileStage,
    summary:
      "A second, smaller Transformer reads the profile tokens and compresses them into a single [USR] vector.",
  },
  history: {
    component: HistoryStage,
    summary:
      "A third Transformer reads the [USR] vector and all [EVT] vectors together. This is where events are put in the context of each other.",
  },
  head: {
    component: HeadStage,
    summary:
      "What sits on top depends on the stage of the model's life: a masked-token head for pre-training, a linear probe, or LoRA fine-tuning.",
  },
};

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "mlm", label: "Pre-training" },
  { value: "probe", label: "Embedding probe" },
  { value: "lora", label: "LoRA fine-tuning" },
];

const ControlLabel = ({ children }: { children: string }) => (
  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{children}</span>
);

const ParameterEstimate = ({ size }: { size: ModelSize }) => {
  const model = MODELS[size];
  const { parts, total } = estimateParams(model);
  const largest = parts.reduce((best, part) => (part.value > best.value ? part : best));
  const shades = [0.85, 0.55, 0.3, 0.14];

  return (
    <Block title={`Where ${model.name}'s parameters are`} note="our estimate, the paper reports only the totals">
      <div className="flex h-5 w-full gap-px">
        {parts.map((part, index) => (
          <div
            key={part.name}
            title={part.name}
            style={{ width: `${(100 * part.value) / total}%`, background: `hsl(var(--foreground) / ${shades[index]})` }}
          />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-1.5 text-sm sm:grid-cols-2">
        {parts.map((part, index) => (
          <div key={part.name} className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-1.5">
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <span className="h-2.5 w-2.5" style={{ background: `hsl(var(--foreground) / ${shades[index]})` }} />
              {part.name}
            </span>
            <span className="font-mono text-foreground">
              {(part.value / 1e6).toFixed(1)} M · {((100 * part.value) / total).toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-muted-foreground">
        Estimated total: {(total / 1e6).toFixed(0)} M, against the {model.params} the paper reports.
        We count 4·d² attention weights and 2·d·d_ffn feed-forward weights per layer, plus the
        embedding table. Biases, layer norms, the calendar MLP and the heads are left out. The
        largest part of {model.name} is the {largest.name.replace("Embedding table", "embedding table")}, at{" "}
        {((100 * largest.value) / total).toFixed(0)}% of the estimate.
      </p>
    </Block>
  );
};

const PragmaVisualizer = () => {
  const [size, setSize] = useState<ModelSize>("S");
  const [mode, setMode] = useState<Mode>("mlm");
  const [selected, setSelected] = useState(1);
  const [open, setOpen] = useState<StageId>("tokens");
  const model = MODELS[size];
  const Panel = stagePanels[open].component;
  const openIndex = STAGES.findIndex((item) => item.id === open);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "PRAGMA Visualizer | Kishan Vavdara";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="pv mx-auto max-w-[1480px] px-5 pb-24 pt-2 md:px-8">
      <section aria-label="Interactive model">
        <Explorer />
      </section>

      <section className="mt-14 max-w-3xl border-t border-foreground/70 pt-6">
        <h2 className="font-article text-[1.9rem] font-semibold leading-tight tracking-tight text-foreground">
          How PRAGMA reads a bank account
        </h2>
        <p className="mt-4 font-article text-lg leading-8 text-foreground/85">
          PRAGMA is Revolut's foundation model for banking event sequences: an encoder-only
          Transformer that reads a user's events and profile and outputs an embedding used for
          credit scoring, fraud detection, lifetime value and other tasks. It works on two levels.
          First every event is turned into tokens and compressed into one vector. Then the vectors
          of all events, plus one for the profile, are read together.
        </p>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          Everything follows the paper,{" "}
          <a
            href={PAPER_URL}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline decoration-[var(--pv-accent)] underline-offset-4"
          >
            PRAGMA: Revolut Foundation Model
          </a>
          . The sections below go through it step by step, with references and with the sizes of
          the real models.
        </p>
      </section>

      <section className="pt-12" aria-label="Step details">
        <nav aria-label="Steps" className="flex flex-wrap gap-x-6 gap-y-2 border-y border-border py-3 text-sm">
          {STAGES.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === open}
              onClick={() => setOpen(item.id)}
              className={
                item.id === open
                  ? "border-b-2 border-[var(--pv-accent)] pb-0.5 font-semibold text-foreground"
                  : "border-b-2 border-transparent pb-0.5 text-muted-foreground transition-colors hover:text-foreground"
              }
            >
              <span className="mr-1.5 font-mono text-xs text-[var(--pv-accent)]">{index + 1}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="mt-10 max-w-3xl">
          <div className="font-mono text-sm text-[var(--pv-accent)]">{String(openIndex + 1).padStart(2, "0")}</div>
          <h2 className="mt-1 font-article text-[1.9rem] font-semibold leading-tight tracking-tight text-foreground">
            {STAGES[openIndex].label}
          </h2>
          <p className="mt-3 font-article text-lg leading-8 text-foreground/85">{stagePanels[open].summary}</p>
        </div>

        <div className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <ControlLabel>Model</ControlLabel>
          <Segmented<ModelSize>
            label="Model size"
            value={size}
            onChange={setSize}
            options={(Object.keys(MODELS) as ModelSize[]).map((key) => ({ value: key, label: `${MODELS[key].name} · ${MODELS[key].params}` }))}
          />
        </div>
        {open === "head" && (
          <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <ControlLabel>Used for</ControlLabel>
            <Segmented<Mode> label="Mode" value={mode} onChange={setMode} options={MODE_OPTIONS} />
          </div>
        )}

        <div className="mt-8">
          <Panel model={model} mode={mode} selected={selected} onSelectEvent={setSelected} />
        </div>
      </section>

      <section className="pt-16">
        <ParameterEstimate size={size} />
      </section>
    </div>
  );
};

export default PragmaVisualizer;
