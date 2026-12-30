"""Train the small PRAGMA-shaped model used by /pragma-visualizer.

Architecture follows arXiv:2604.08649: Profile State Encoder, Event Encoder and
History Encoder, pre-norm GELU Transformers with PRAGMA-S's layer counts (1/5/2) and
3 heads, but width 48 instead of 192. Trained with the paper's masking rates on
synthetic records generated below. It has no connection to Revolut's weights or data.

    pip install torch numpy && python scripts/pragma-toy/train.py [minutes]

Writes public/pragma/toy.bin (float16 weights) and toy.json (vocab, layout, checks).
"""
import json, math, random, sys, time
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

OUT = Path(__file__).resolve().parents[2] / "public" / "pragma"
MINUTES = float(sys.argv[1]) if len(sys.argv) > 1 else 6
D, HEADS, FFN = 48, 3, 192
LAYERS = {"profile": 1, "event": 5, "history": 2}
MAX_EVENTS, MAX_TOK, MAX_PROF = 8, 10, 8
rng = random.Random(0)
torch.manual_seed(0)

# ---------- vocabulary ----------
SPECIAL = ["[PAD]", "[MASK]", "[UNK]", "[EVT]", "[USR]"]
KEYS = ["Type", "Direction", "Amount", "Currency", "Fee", "Description", "MCC", "Channel",
        "Symbol", "Screen", "Plan", "Region", "Balance quantile", "Insurance", "Lifelong"]
# name: (subwords, mcc, how the amount is drawn, typical hour)
MERCHANTS = {
    "coffee shop": (["coffee", "shop"], "5814", (3.6, 0.25), 8),
    "grocery store": (["gro", "cery", "store"], "5411", (42, 0.5), 18),
    "taxi trip": (["taxi", "trip"], "4121", (16, 0.4), 22),
    "hotel stay": (["hotel", "stay"], "7011", (190, 0.4), 15),
    "restaurant": (["rest", "aurant"], "5812", (48, 0.4), 20),
    "pharmacy": (["pharm", "acy"], "5912", (11, 0.4), 12),
    "gym club": (["gym", "club"], "7997", "gym", 9),
    "music sub": (["music", "sub"], "5815", "music", 6),
    "video sub": (["video", "sub"], "4899", "video", 6),
}
PLAN_WORDS = {"plus": ["plus"], "premium": ["pre", "mium"], "metal": ["met", "al"]}
PLAN_PRICE = {"plus": 3.99, "premium": 7.99, "metal": 14.99}
REGIONS = {"uk": "gbp", "fr": "eur", "de": "eur", "es": "eur", "us": "usd", "pl": "pln"}
GYM, MUSIC, VIDEO = [18, 24, 34, 49, 75], [4.99, 9.99, 16.99], [6.99, 12.99, 22.99]
CHANNELS = ["email", "push", "sms"]
SYMBOLS = ["AAPL", "NVDA", "TSLA", "MSFT"]
SCREENS = ["home", "analytics", "cards", "trading", "savings"]
VALUES = (["topup", "card_payment", "message_sent", "trade", "screen_view", "transfer", "in", "out"]
          + sorted(set(REGIONS.values())) + [f"perc_{i}" for i in range(101)]
          + sorted({w for m in MERCHANTS.values() for w in m[0]} | {w for p in PLAN_WORDS.values() for w in p} | {"plan"})
          + sorted({m[1] for m in MERCHANTS.values()} | {"6012"}) + CHANNELS + SYMBOLS + SCREENS
          + ["standard", "premium", "metal"] + list(REGIONS) + [f"q{i}" for i in range(1, 11)]
          + ["none", "phone", "travel", "first_topup", "first_card_payment"])
VOCAB = SPECIAL + ["key:" + k for k in KEYS] + list(dict.fromkeys(VALUES))
ID = {v: i for i, v in enumerate(VOCAB)}
PAD, MASK, UNK, EVT, USR = range(5)


def bucket(amount):  # same toy percentile boundaries as src/lib/pragma.ts
    if amount == 0:
        return "perc_0"
    z = (math.log(amount) - 3.791) / 1.5
    return f"perc_{min(100, max(1, math.ceil(100 * 0.5 * (1 + math.erf(z / math.sqrt(2))))))}"


# ---------- synthetic users ----------
def draw(m, s):
    return round(math.exp(rng.gauss(math.log(m), s)), 2)


def make_user():
    region = rng.choice(list(REGIONS)); home = REGIONS[region]
    plan = rng.choice(["standard", "plus", "premium", "metal"]); q = rng.randint(1, 10)
    gym, music, video = rng.choice(GYM), rng.choice(MUSIC), rng.choice(VIDEO)
    channel, symbol = rng.choice(CHANNELS), rng.choice(SYMBOLS)
    # A small set of habits per user, so events repeat and history is informative.
    habits = rng.sample(["merchant", "gym", "music", "video", "topup", "trade", "message", "screen", "transfer", "plan"], rng.randint(2, 5))
    if plan == "standard" and "plan" in habits:
        habits.remove("plan")
    favourite = rng.choice(list(MERCHANTS)[:6])
    end = datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=rng.randint(0, 300 * 86400))
    n = rng.randint(2, MAX_EVENTS); t = end; stamps = []
    for _ in range(n):
        stamps.append(t); t -= timedelta(seconds=math.exp(rng.uniform(math.log(20), math.log(30 * 86400))))
    stamps.reverse()
    away = rng.random() < 0.25; away_from = rng.randint(0, n - 1); currency_away = rng.choice(["gbp", "eur", "usd", "pln"])
    events, previous = [], None
    for i, ts in enumerate(stamps):
        currency = currency_away if away and i >= away_from else home
        kind = rng.choice(habits)
        if previous == "trade" and rng.random() < 0.6: kind = "screen"
        elif previous == "plan" and rng.random() < 0.6: kind = "message"
        f = []; hour = None
        if kind in ("merchant", "gym", "music", "video"):
            name = {"gym": "gym club", "music": "music sub", "video": "video sub"}.get(kind) or (favourite if rng.random() < 0.6 else rng.choice(list(MERCHANTS)[:6]))
            words, mcc, dist, hour = MERCHANTS[name]
            amount = {"gym": gym, "music": music, "video": video}.get(kind) or draw(*dist)
            fee = 0 if currency == home or plan in ("premium", "metal") or rng.random() < 0.2 else round(amount * 0.01, 2)
            f = [("Type", "card_payment"), ("Direction", "out"), ("Amount", bucket(amount)), ("Currency", currency), ("Fee", bucket(fee)),
                 *[("Description", w) for w in words], ("MCC", mcc)]
        elif kind == "plan":
            f = [("Type", "card_payment"), ("Direction", "out"), ("Amount", bucket(PLAN_PRICE[plan])), ("Currency", home), ("Fee", "perc_0"),
                 *[("Description", w) for w in PLAN_WORDS[plan] + ["plan"]], ("MCC", "6012")]
        elif kind == "topup":
            f = [("Type", "topup"), ("Direction", "in"), ("Amount", bucket(max(5, draw(20 * 1.6 ** q, 0.2)))), ("Currency", home), ("Fee", "perc_0")]
        elif kind == "transfer":
            f = [("Type", "transfer"), ("Direction", rng.choice(["in", "out"])), ("Amount", bucket(draw(12 * 1.5 ** q, 0.4))), ("Currency", home)]
        elif kind == "trade":
            f = [("Type", "trade"), ("Direction", rng.choice(["out", "out", "in"])), ("Symbol", symbol if rng.random() < 0.85 else rng.choice(SYMBOLS)),
                 ("Amount", bucket(draw(25 * 1.5 ** q, 0.3))), ("Currency", "usd")]
        elif kind == "message":
            f = [("Type", "message_sent"), ("Channel", channel if rng.random() < 0.9 else rng.choice(CHANNELS))]
        else:
            screen = {"trade": rng.choice(["trading", "analytics"]), "topup": "home", "merchant": "cards"}.get(previous) or rng.choice(SCREENS)
            f = [("Type", "screen_view"), ("Screen", screen)]
        if hour is not None and rng.random() < 0.8:
            ts = ts.replace(hour=(hour + rng.choice([-1, 0, 0, 1])) % 24)
        events.append((ts, f)); previous = kind
    events.sort(key=lambda e: e[0])
    evaluation = events[-1][0] + timedelta(seconds=rng.uniform(60, 86400))
    first = events[0][0] - timedelta(days=rng.uniform(5, 1200))
    profile = [("Plan", plan, 0), ("Region", region, 0), ("Currency", home, 0), ("Balance quantile", f"q{q}", 0),
               ("Insurance", rng.choice(["none", "none", "phone", "travel"]), 0),
               ("Lifelong", "first_topup", (evaluation - first).total_seconds()),
               ("Lifelong", "first_card_payment", (evaluation - first).total_seconds() - rng.uniform(0, 4 * 86400))]
    return events, profile


def soft_log(s):
    return 8 * math.log(1 + s / 8)


def calendar(ts):
    out = []
    for v, p in ((ts.hour, 24), ((ts.weekday() + 1) % 7, 7), (ts.day, 31)):
        out += [math.sin(2 * math.pi * v / p), math.cos(2 * math.pi * v / p)]
    return out


def encode(events, profile):
    k = np.zeros((MAX_EVENTS, MAX_TOK), np.int64); v = k.copy(); pos = k.copy()
    cal = np.zeros((MAX_EVENTS, 6), np.float32); t = np.zeros(MAX_EVENTS + 1, np.float32)
    for i, (ts, f) in enumerate(events):
        v[i, 0] = EVT; cal[i] = calendar(ts); t[i + 1] = soft_log((events[-1][0] - ts).total_seconds()); last = None; p = 0
        for j, (key, val) in enumerate(f):
            p = p + 1 if key == last else 0; last = key
            k[i, j + 1], v[i, j + 1], pos[i, j + 1] = ID["key:" + key], ID[val], p
    pk = np.zeros(MAX_PROF, np.int64); pv = pk.copy(); pt = np.zeros(MAX_PROF, np.float32); pv[0] = USR
    for j, (key, val, sec) in enumerate(profile):
        pk[j + 1], pv[j + 1], pt[j + 1] = ID["key:" + key], ID[val], soft_log(sec) if sec else 0
    return k, v, pos, cal, t, pk, pv, pt


# ---------- model ----------
POS = torch.zeros(8, D)
for p_ in range(8):
    for i_ in range(D // 2):
        POS[p_, 2 * i_] = math.sin(p_ / 10000 ** (2 * i_ / D)); POS[p_, 2 * i_ + 1] = math.cos(p_ / 10000 ** (2 * i_ / D))


def rope(x, t):  # x [B,H,N,h], t [B,N]
    h = x.shape[-1]
    theta = 10000 ** (-torch.arange(0, h, 2, device=x.device, dtype=x.dtype) / h)
    a = t[:, None, :, None] * theta
    c, s = a.cos(), a.sin(); e, o = x[..., 0::2], x[..., 1::2]
    return torch.stack([e * c - o * s, e * s + o * c], -1).flatten(-2)


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.ln1, self.qkv, self.proj = nn.LayerNorm(D), nn.Linear(D, 3 * D), nn.Linear(D, D)
        self.ln2, self.up, self.down = nn.LayerNorm(D), nn.Linear(D, FFN), nn.Linear(FFN, D)

    def forward(self, x, mask, t):
        B, N, _ = x.shape
        q, k, v = (z.view(B, N, HEADS, -1).transpose(1, 2) for z in self.qkv(self.ln1(x)).chunk(3, -1))
        if t is not None: q, k = rope(q, t), rope(k, t)
        a = F.scaled_dot_product_attention(q, k, v, attn_mask=mask[:, None, None, :])
        x = x + self.proj(a.transpose(1, 2).reshape(B, N, D))
        return x + self.down(F.gelu(self.up(self.ln2(x))))


class Encoder(nn.Module):
    def __init__(self, n):
        super().__init__(); self.blocks = nn.ModuleList(Block() for _ in range(n)); self.ln = nn.LayerNorm(D)

    def forward(self, x, mask, t=None):
        for b in self.blocks: x = b(x, mask, t)
        return self.ln(x)


class Pragma(nn.Module):
    def __init__(self):
        super().__init__()
        self.emb = nn.Embedding(len(VOCAB), D); nn.init.normal_(self.emb.weight, std=0.3)
        self.profile, self.event, self.history = (Encoder(LAYERS[n]) for n in ("profile", "event", "history"))
        self.cal1, self.cal2 = nn.Linear(6, D), nn.Linear(D, D)
        self.head = nn.Linear(3 * D, D)
        self.register_buffer("pos", POS, persistent=False)

    def tokens(self, k, v, pos):  # [EVT]/[USR] have no key and no position
        e = self.emb(v); has = (k > 0)[..., None]
        return torch.where(has, e + self.emb(k) + self.pos[pos], e)

    def forward(self, k, v, pos, cal, t, pk, pv, pt):
        B, E, L = k.shape
        x = self.tokens(k, v, pos).view(B * E, L, D); real = (v > 0).view(B * E, L)
        keep = real[:, 0]; zhat = x.new_zeros(B * E, L, D)
        zhat[keep] = self.event(x[keep], real[keep]).to(zhat.dtype)
        zhat = zhat.view(B, E, L, D)
        ze = zhat[:, :, 0] + self.cal2(F.gelu(self.cal1(cal)))
        za = self.profile(self.tokens(pk, pv, pk * 0), pv > 0, pt)[:, :1]
        m = torch.cat([torch.ones(B, 1, dtype=torch.bool, device=k.device), v[:, :, 0] > 0], 1)
        zh = self.history(torch.cat([za, ze], 1), m, t)
        return zhat, zh

    def logits(self, zhat, zh, b, e, l):
        return self.head(torch.cat([zhat[b, e, l], zh[b, e + 1], zh[b, 0]], -1)) @ self.emb.weight.T


def corrupt(k, v):
    r = lambda *s: torch.rand(*s, device=v.device)
    is_value = k > 0
    chosen = (r(v.shape) < 0.15) | (r(v.shape[:2])[..., None] < 0.10) | (r(v.shape[0], len(VOCAB)) < 0.10).gather(1, k.flatten(1)).view(k.shape)
    chosen &= is_value; unk = chosen & (r(v.shape) < 0.05)
    return torch.where(unk, UNK, torch.where(chosen, MASK, v)), chosen & ~unk


def main():
    t0 = time.time()
    data = [torch.tensor(np.stack(c)) for c in zip(*(encode(*make_user()) for _ in range(62000)))]
    print(f"data {time.time() - t0:.0f}s, vocab {len(VOCAB)}", flush=True)
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    test = [c[60000:].to(dev) for c in data]; train = [c[:60000].to(dev) for c in data]
    net = Pragma().to(dev); n_par = sum(p.numel() for p in net.parameters()); print("params", n_par, dev, flush=True)
    opt = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=0.01, betas=(0.9, 0.98))
    start, step, limit = time.time(), 0, MINUTES * 60
    while (el := time.time() - start) < limit:
        lr = 2e-3 * min(1, (step + 1) / 300) * (0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * el / limit)))
        for g in opt.param_groups: g["lr"] = lr
        idx = torch.randint(0, 60000, (384,), device=dev); b = [c[idx] for c in train]
        vm, lab = corrupt(b[0], b[1]); w = lab.nonzero(as_tuple=True)
        zhat, zh = net(b[0], vm, *b[2:])
        loss = F.cross_entropy(net.logits(zhat, zh, *w), b[1][w], label_smoothing=0.03)
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step(); step += 1
        if step % 500 == 0: print(f"{step} {el:.0f}s loss {loss.item():.3f}", flush=True)
    net.eval()
    with torch.no_grad():
        vm, lab = corrupt(test[0], test[1]); w = lab.nonzero(as_tuple=True)
        pred = net.logits(*net(test[0], vm, *test[2:]), *w).argmax(-1); ok = pred == test[1][w]; keys = test[0][w]
        acc = {key: round(ok[keys == ID["key:" + key]].float().mean().item(), 3) for key in KEYS[:10]}
    print("top-1 on held-out masked tokens", acc, "all", round(ok.float().mean().item(), 3), "steps", step, flush=True)

    # ---------- export ----------
    net = net.cpu().float(); state = {n: p.half().float() for n, p in net.state_dict().items()}; net.load_state_dict(state)
    layout, blobs, off = {}, [], 0
    for n, p in state.items():
        layout[n] = [off, list(p.shape)]; off += p.numel(); blobs.append(p.numpy().astype("<f2").ravel())
    OUT.mkdir(parents=True, exist_ok=True); np.concatenate(blobs).tofile(OUT / "toy.bin")
    # One fixed case so the browser implementation can be checked against PyTorch.
    c = [x[60001:60002] for x in data]; vm = c[1].clone(); vm[0, 0, 3] = MASK
    with torch.no_grad():
        zhat, zh = net(c[0], vm, *c[2:]); lg = net.logits(zhat, zh, *(torch.tensor([x]) for x in (0, 0, 3)))[0]
    check = dict(k=c[0][0].tolist(), v=vm[0].tolist(), pos=c[2][0].tolist(), cal=c[3][0].tolist(), t=c[4][0].tolist(),
                 pk=c[5][0].tolist(), pv=c[6][0].tolist(), pt=c[7][0].tolist(), logits=[round(x, 4) for x in lg.tolist()])
    json.dump(dict(d=D, heads=HEADS, ffn=FFN, layers=LAYERS, params=n_par, users=60000, steps=step, accuracy=acc,
                   vocab=VOCAB, layout=layout), open(OUT / "toy.json", "w"), separators=(",", ":"))
    json.dump(check, open(Path(__file__).parent / "check.json", "w"), separators=(",", ":"))


main()
