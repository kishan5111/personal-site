// Synthetic user records for the visualizer. Every value is in the small model's vocabulary.
import { EVENTS, PROFILE, amountPercentile, type Field, type RecordEvent } from "./pragma";

export interface Example {
  name: string;
  /** What to look for. */
  hint: string;
  events: RecordEvent[];
  profile: Field[];
  /** Token masked at the start: event index and token row (row 0 is [EVT]). */
  mask: { event: number; row: number };
  /** The History Encoder head worth looking at, and what to try next. */
  look: { layer: number; head: number; text: string; next: string; /** An earlier event worth comparing with. */ source: number };
}

const DESCRIPTIONS: Record<string, { subwords: string[]; mcc: string }> = {
  "coffee shop": { subwords: ["coffee", "shop"], mcc: "5814" },
  "grocery store": { subwords: ["gro", "cery", "store"], mcc: "5411" },
  "taxi trip": { subwords: ["taxi", "trip"], mcc: "4121" },
  "hotel stay": { subwords: ["hotel", "stay"], mcc: "7011" },
  restaurant: { subwords: ["rest", "aurant"], mcc: "5812" },
  pharmacy: { subwords: ["pharm", "acy"], mcc: "5912" },
  "gym club": { subwords: ["gym", "club"], mcc: "7997" },
  "music sub": { subwords: ["music", "sub"], mcc: "5815" },
  "video sub": { subwords: ["video", "sub"], mcc: "4899" },
  "metal plan": { subwords: ["met", "al", "plan"], mcc: "6012" },
  "premium plan": { subwords: ["pre", "mium", "plan"], mcc: "6012" },
};

export const subwordsOf = (description: string) => DESCRIPTIONS[description]?.subwords ?? [description];

/** Values offered when editing a field. */
export const OPTIONS: Record<string, string[]> = {
  Type: ["card_payment", "topup", "transfer", "trade", "message_sent", "screen_view"],
  Direction: ["in", "out"],
  Currency: ["gbp", "eur", "usd", "pln"],
  Description: Object.keys(DESCRIPTIONS),
  MCC: [...new Set(Object.values(DESCRIPTIONS).map((item) => item.mcc))],
  Channel: ["email", "push", "sms"],
  Symbol: ["AAPL", "NVDA", "TSLA", "MSFT"],
  Screen: ["home", "analytics", "cards", "trading", "savings"],
  Plan: ["standard", "plus", "premium", "metal"],
  Region: ["uk", "fr", "de", "es", "us", "pl"],
  "Balance quantile": Array.from({ length: 10 }, (_, i) => `q${i + 1}`),
  Insurance: ["none", "phone", "travel"],
};

/** Upper edge of a percentile bucket under the toy boundaries, found by bisection. */
const bucketEdge = (percentile: number) => {
  let lo = 0.0001;
  let hi = 1e6;
  for (let i = 0; i < 60; i++) {
    const mid = Math.sqrt(lo * hi);
    if (amountPercentile(mid) < percentile / 100) lo = mid;
    else hi = mid;
  }
  return hi;
};
const money = (value: number) => (value < 10 ? value.toFixed(2) : value.toFixed(value < 100 ? 1 : 0));

export type TokenGroup = "amounts" | "categories" | "subwords" | "keys" | "special";
const CATEGORY = new Map(Object.entries(OPTIONS).flatMap(([key, values]) => (key === "Description" ? [] : values.map((value): [string, string] => [value, key]))));

/** What a vocabulary entry stands for, in plain words. */
export const describeToken = (token: string): { group: TokenGroup; text: string } => {
  if (token.startsWith("[")) return { group: "special", text: "special token" };
  if (token.startsWith("key:")) return { group: "keys", text: "field name" };
  if (token.startsWith("perc_")) {
    const n = Number(token.slice(5));
    if (n === 0) return { group: "amounts", text: "exactly 0" };
    if (n === 1) return { group: "amounts", text: `amount up to ${money(bucketEdge(1))}` };
    if (n === 100) return { group: "amounts", text: `amount over ${money(bucketEdge(99))}` };
    return { group: "amounts", text: `amount ${money(bucketEdge(n - 1))} to ${money(bucketEdge(n))}` };
  }
  if (token.startsWith("first_")) return { group: "categories", text: "milestone" };
  const key = CATEGORY.get(token);
  return key ? { group: "categories", text: key === "MCC" ? "merchant code" : key.toLowerCase() } : { group: "subwords", text: "piece of a description" };
};

const cat = (key: string, raw: string): Field => ({ key, raw, type: "cat" });
const num = (key: string, raw: string): Field => ({ key, raw, type: "num" });

const pay = (ts: string, description: string, amount: string, currency: string, fee = "0.00"): RecordEvent => ({
  source: "transactions",
  ts,
  fields: [
    cat("Type", "card_payment"),
    cat("Direction", "out"),
    num("Amount", amount),
    cat("Currency", currency),
    num("Fee", fee),
    { key: "Description", raw: description, type: "text", subwords: subwordsOf(description) },
    cat("MCC", DESCRIPTIONS[description].mcc),
  ],
});
const topup = (ts: string, amount: string, currency: string): RecordEvent => ({
  source: "transactions",
  ts,
  fields: [cat("Type", "topup"), cat("Direction", "in"), num("Amount", amount), cat("Currency", currency), num("Fee", "0.00")],
});
const trade = (ts: string, symbol: string, amount: string): RecordEvent => ({
  source: "trading",
  ts,
  fields: [cat("Type", "trade"), cat("Direction", "out"), cat("Symbol", symbol), num("Amount", amount), cat("Currency", "usd")],
});
const view = (ts: string, screen: string): RecordEvent => ({ source: "app", ts, fields: [cat("Type", "screen_view"), cat("Screen", screen)] });

const profile = (plan: string, region: string, currency: string, quantile: string): Field[] => [
  cat("Plan", plan),
  cat("Region", region),
  cat("Currency", currency),
  cat("Balance quantile", quantile),
  cat("Insurance", "none"),
  { key: "Lifelong", raw: "first_topup", type: "cat", lifelongTs: "2023-11-02T12:09:04Z" },
  { key: "Lifelong", raw: "first_card_payment", type: "cat", lifelongTs: "2023-11-05T19:41:30Z" },
];

export const EXAMPLES: Example[] = [
  {
    name: "Gym membership",
    hint: "The masked amount cannot be guessed from its own event. The same gym was paid a month earlier, so the History Encoder has to find it.",
    mask: { event: 4, row: 3 },
    look: { layer: 1, head: 0, text: "This head puts nearly all its weight on [EVT]1, the gym payment from a month earlier, and skips the coffee and the top-up.", next: "Open event 1 at the top and change its amount to about 24. The prediction for event 5 follows it.", source: 0 },
    profile: profile("standard", "uk", "gbp", "q5"),
    events: [
      pay("2025-02-12T09:04:11Z", "gym club", "49.00", "gbp"),
      topup("2025-02-25T17:30:20Z", "180.00", "gbp"),
      pay("2025-03-04T08:12:45Z", "coffee shop", "3.80", "gbp"),
      pay("2025-03-08T08:41:02Z", "coffee shop", "4.10", "gbp"),
      pay("2025-03-12T09:06:37Z", "gym club", "49.00", "gbp"),
    ],
  },
  {
    name: "Metal plan",
    hint: "The paper's own example event (Figure 3). Description and MCC already say what this payment is, so the Event Encoder is enough.",
    mask: { event: 1, row: 3 },
    look: { layer: 0, head: 0, text: "Nothing here is needed for the answer. The words met, al, plan and the code 6012 already give it away inside the event.", next: "Change the description to gym club and hide the amount again. The model has no earlier gym payment to copy, so it becomes unsure.", source: 0 },
    profile: PROFILE,
    events: EVENTS,
  },
  {
    name: "Trip abroad",
    hint: "A UK user paying in euros. Profile says gbp, the recent events say eur: the masked currency depends on which one wins.",
    mask: { event: 4, row: 4 },
    look: { layer: 0, head: 0, text: "This head looks mostly at [EVT]2, the first payment made in euros.", next: "Set the currency of events 2 to 4 back to gbp. The prediction flips to gbp.", source: 1 },
    profile: profile("premium", "uk", "gbp", "q7"),
    events: [
      pay("2025-06-02T18:20:11Z", "grocery store", "38.20", "gbp"),
      pay("2025-06-10T21:44:09Z", "taxi trip", "19.50", "eur"),
      pay("2025-06-10T22:31:50Z", "hotel stay", "210.00", "eur"),
      pay("2025-06-11T20:15:27Z", "restaurant", "54.00", "eur"),
      pay("2025-06-12T08:05:33Z", "coffee shop", "3.40", "eur"),
    ],
  },
  {
    name: "Stock trader",
    hint: "This user keeps buying the same stock. The masked symbol has to come from the earlier trades.",
    mask: { event: 4, row: 3 },
    look: { layer: 0, head: 2, text: "This head splits its weight between [EVT]1 and [EVT]4, the two earlier trades, and ignores the rest.", next: "Change the symbol in those two trades and watch the prediction move with them.", source: 0 },
    profile: profile("metal", "us", "usd", "q8"),
    events: [
      trade("2025-04-01T14:31:00Z", "NVDA", "640.00"),
      view("2025-04-01T14:33:10Z", "trading"),
      topup("2025-04-09T09:20:41Z", "900.00", "usd"),
      trade("2025-04-09T13:45:12Z", "NVDA", "520.00"),
      trade("2025-04-15T15:02:58Z", "NVDA", "700.00"),
    ],
  },
];
