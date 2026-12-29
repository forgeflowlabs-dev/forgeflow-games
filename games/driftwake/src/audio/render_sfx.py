"""
DRIFTWAKE - the spell and battle sounds, rendered offline. [M10 PLACE]

    python src/audio/render_sfx.py [name-prefix ...]

Every sound is LAYERED: a transient (recorded), a body (recorded or struck
modes), a low end, a texture (hundreds of small recorded grains, or shaped
noise) and a tail from a room of its land. Recordings: Kenney "Impact Sounds"
and "RPG Audio", and the "150 Combat Sound Effects" pack by untamedpixels
(spell impacts by lentikula, explosions by Kenney), all CC0, read from LIB below.
Sources per file: assets/sfx/LICENSES.md. Everything else is made here.

Writes assets/sfx/set/<name>_<take>.ogg. To use a better recording, put a file
with the same name there: nothing else has to change (src/audio/soundTable.js).
Deterministic: every take has its own seed.
"""
import os, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy import signal

SR = 48000
LIB = os.environ.get("SFX_LIB", "F:/games/forgeflow-games-assets")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets/sfx/set")
LANDS = ("cold", "sand", "ash")
_cache = {}


def n_(sec): return int(sec * SR)


def load(name):
    """A CC0 recording, mono, trimmed to its onset, peak 1."""
    if name not in _cache:
        for d in ("impact-sounds/Audio", "rpg-audio/Audio"):
            p = f"{LIB}/{d}/{name}.ogg"
            if os.path.exists(p):
                break
        else:
            raise FileNotFoundError(name)
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
        a = np.frombuffer(raw, "<f4").astype(float)
        i = int(np.argmax(np.abs(a) > 0.02 * np.abs(a).max()))
        a = a[max(0, i - 24):]
        _cache[name] = a / np.abs(a).max()
    return _cache[name]


def spell(kind, k):
    """A CC0 spell impact in stereo, peak 1, and the sample its blow lands on."""
    key = f"{kind}{k}"
    if key not in _cache:
        import glob
        pat = {"crunch": f"03_*/explosion_crunch_00{k}_*", "deep": f"03_*/low_frequency_explosion_00{k}_*"}.get(kind, f"04_*/{kind} Spell [Ii]mpact {k + 1}_s0?.wav")
        f = glob.glob(f"{LIB}/combat-sounds-untamedpixels/raw/{pat}")[0]
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
        a = np.frombuffer(raw, "<f4").reshape(-1, 2).astype(float); a = a / np.abs(a).max()
        e = signal.fftconvolve((a ** 2).sum(1), np.ones(960) / 960, "same"); top = int(np.argmax(e))
        d = np.diff(np.sqrt(np.maximum(e[max(0, top - 9600):top + 1], 0)), prepend=0)      # the steepest rise into the loudest part
        _cache[key] = (a, max(0, top - 9600) + int(np.argmax(d)))
    return _cache[key]


class Take:
    """A stereo tape and the tools to lay sounds on it."""

    def __init__(self, sec, land, seed):
        self.d = np.zeros((n_(sec), 2)); self.land = land; self.g = np.random.default_rng(seed)

    # -------------------------------------------------------------- plumbing
    def u(self, a, b): return self.g.uniform(a, b)

    def put(self, x, at=0.0, gain=1.0, pan=0.0):
        """Mono (with pan) or stereo onto the tape."""
        i = n_(at)
        if x.ndim == 1:
            a = (pan + 1) * np.pi / 4
            x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.2
        m = min(len(x), len(self.d) - i)
        if m > 0: self.d[i:i + m] += x[:m] * gain
        return self

    def rec(self, name, rate=1.0, at=0.0, gain=1.0, pan=0.0, cut=None, lp=None, hp=None):
        """A recording at another speed: lower and longer is bigger."""
        k = "%s" % name
        a = load(k)
        x = np.interp(np.arange(0, len(a) - 1, rate), np.arange(len(a)), a)
        if cut: x = x[:n_(cut)] * np.linspace(1, 0, len(x[:n_(cut)])) ** 0.7
        if lp: x = low(x, lp)
        if hp: x = high(x, hp)
        return self.put(x, at, gain, pan)

    def imp(self, kind, k, rate=1.0, at=0.0, gain=1.0, pre=0.01, cut=None, hp=None, lp=None):
        """A recorded spell impact, its blow landing at `at`, with `pre` seconds of its rise before that."""
        a, top = spell(kind, k % (2 if kind == "deep" else 15 if kind == "Healing" else 5))
        i = max(0, top - int(pre * SR * rate)); lead = (top - i) / rate / SR; a = a[i:]
        q = np.arange(0, len(a) - 1, rate); x = np.stack([np.interp(q, np.arange(len(a)), a[:, c]) for c in (0, 1)], 1)
        x[:240] *= np.linspace(0, 1, 240)[:, None]
        if cut:
            m = min(len(x), n_(lead + cut)); x = x[:m] * np.minimum(1, (1 - np.arange(m) / m) / 0.6)[:, None]
        if hp: x = high(x, hp)
        if lp: x = low(x, lp)
        j = at - lead
        if j < 0: x = x[n_(-j):]; j = 0
        return self.put(x, j, gain)

    # ---------------------------------------------------------------- makers
    def white(self, sec): return self.g.standard_normal(n_(sec))

    def air(self, sec, f, width, env, at=0.0, gain=1.0, pan=0.0, wide=True, tilt=0.0):
        """Noise in a moving band. f(u) Hz, width in octaves (or width(u)), env(u); u = 0..1 over the time."""
        outs = []
        for ch in range(2 if wide else 1):
            x = self.white(sec)
            fr, t, Z = signal.stft(x, SR, nperseg=1024, noverlap=768)
            u = np.clip(t / sec, 0, 1)
            fc = np.array([f(q) for q in u]); w = np.array([width(q) if callable(width) else width for q in u])
            lf = np.log2(np.maximum(fr, 20))[:, None] - np.log2(fc)[None, :]
            M = np.exp(-0.5 * (lf / (w[None, :] * 0.5)) ** 2) * 2.0 ** (tilt * lf)
            _, y = signal.istft(Z * M, SR, nperseg=1024, noverlap=768)
            y = y[:n_(sec)]
            y = y / (np.sqrt(np.mean(y ** 2)) + 1e-9) * 0.25
            e = np.array([env(q) for q in np.linspace(0, 1, 400)])
            outs.append(y * np.interp(np.linspace(0, 1, len(y)), np.linspace(0, 1, 400), e))
        if wide:
            m = min(len(outs[0]), len(outs[1])); a, b = outs[0][:m], outs[1][:m]
            x = np.stack([0.8 * a + 0.35 * b, 0.8 * b + 0.35 * a], 1)
            if callable(pan):
                p = np.array([pan(q) for q in np.linspace(0, 1, m)]); x[:, 0] *= np.sqrt(np.clip(1 - p, 0, 2)); x[:, 1] *= np.sqrt(np.clip(1 + p, 0, 2))
                pan = 0
            return self.put(x, at, gain)
        return self.put(outs[0], at, gain, pan)

    def sub(self, f0, f1, dur, at=0.0, gain=1.0, drive=1.6, a=0.004):
        """The weight. Driven, so its overtones carry it on small speakers."""
        n = n_(dur); u = np.arange(n) / n
        f = f1 + (f0 - f1) * np.exp(-u * 5)
        x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-u * 4.2) * np.minimum(1, np.arange(n) / (a * SR)) * np.minimum(1, (1 - u) * 12)
        return self.put(np.tanh(x * drive) / np.tanh(drive), at, gain)

    def ring(self, freqs, decay, at=0.0, gain=1.0, pan=0.0, spread=0.004, soft=0.0008):
        """Struck modes, each a close pair that beats: ice, brass, iron."""
        n = n_(min(4.0, decay * 5)); t = np.arange(n) / SR; x = np.zeros(n)
        for i, f in enumerate(freqs):
            if f > 16000: continue
            d = decay / (1 + 0.55 * i); g = 1 / (1 + 0.7 * i)
            for s in (-1, 1):
                x += g * np.sin(2 * np.pi * f * (1 + s * spread * self.u(0.3, 1)) * t + self.u(0, 6.28)) * np.exp(-t / d)
        x *= np.minimum(1, t / soft)
        return self.put(x / (np.abs(x).max() + 1e-9), at, gain, pan)

    def grains(self, names, n, at, span, rate, gain, fall=1.5, shape=1.0, lp=None, hp=None, cut=0.12):
        """n small recorded pieces scattered in time and across the ears, thinning out."""
        for _ in range(n):
            q = self.u(0, 1) ** shape
            self.rec(names[self.g.integers(len(names))], self.u(*rate), at + q * span, gain * self.u(0.25, 1) * np.exp(-fall * q), self.u(-0.9, 0.9), cut=cut, lp=lp, hp=hp)
        return self

    def spray(self, sec, lo, hi, env, at=0.0, gain=1.0, dens=900):
        """Grit: noise broken into thousands of tiny pieces."""
        n = n_(sec); out = []
        e = np.interp(np.arange(n) / n, np.linspace(0, 1, 200), [env(q) for q in np.linspace(0, 1, 200)])
        for _ in range(2):
            hits = (self.g.random(n) < dens / SR * np.clip(e, 0, 1)) * self.g.uniform(0.2, 1, n) ** 2
            k = np.exp(-np.arange(n_(0.006)) / (0.0014 * SR))
            m = signal.fftconvolve(hits, k)[:n] + 0.12 * e
            x = band(self.g.standard_normal(n) * m, lo, hi)
            out.append(x)
        x = np.stack(out, 1)
        return self.put(x / (np.abs(x).max() + 1e-9), at, gain)

    def fire(self, sec, env, at=0.0, gain=1.0, crackle=26, body=(90, 900)):
        """Flame: a low roar that flutters, and coals that snap."""
        n = n_(sec); e = np.interp(np.arange(n) / n, np.linspace(0, 1, 200), [env(q) for q in np.linspace(0, 1, 200)])
        out = []
        for _ in range(2):
            fl = low(self.g.standard_normal(n), 14); fl = 0.55 + 0.45 * fl / (np.abs(fl).max() + 1e-9)
            r = band(np.cumsum(self.g.standard_normal(n)) * 0.02, *body); r /= np.sqrt(np.mean(r ** 2)) + 1e-9
            h = band(self.g.standard_normal(n), 1200, 5200); h /= np.sqrt(np.mean(h ** 2)) + 1e-9
            out.append((r * 0.26 * fl + h * 0.05 * fl ** 2) * e)
        self.put(np.tanh(np.stack(out, 1) * 1.6), at, gain)
        for _ in range(self.g.poisson(crackle * sec)):
            q = self.u(0, 1); k = n_(self.u(0.002, 0.010)); x = self.g.standard_normal(k * 4) * np.exp(-np.arange(k * 4) / k)
            self.put(band(x, self.u(900, 2500), self.u(3500, 8000)), at + q * sec, gain * 0.7 * self.u(0.2, 1) ** 2 * max(0.05, env(q)), self.u(-0.8, 0.8))
        return self

    def throat(self, dur, pitch, size, env, at=0.0, gain=1.0, rough=0.35, breath=0.4, vowel=(520, 1050, 2500)):
        """A creature's voice: rough pulses through a throat. size > 1 is bigger."""
        n = n_(dur); u = np.arange(n) / n
        f = np.interp(u, np.linspace(0, 1, len(pitch)), pitch)
        jit = low(self.g.standard_normal(n), 34); jit /= np.abs(jit).max()
        ph = np.cumsum(f * (1 + rough * 0.35 * jit)) / SR
        x = 2 * (ph % 1) - 1
        x = x * (1 - rough * 0.5 * (np.sin(2 * np.pi * ph / 2) > 0)) + breath * self.g.standard_normal(n) * 0.6
        y = np.zeros(n)
        for i, fo in enumerate(vowel):
            fo = fo / size; b, a = signal.iirpeak(min(fo, SR * 0.4), 3.2 + i, SR); y += signal.lfilter(b, a, x) * (1.0, 0.7, 0.35)[i]
        y += 0.5 * low(x, 260 / size)
        e = np.interp(u, np.linspace(0, 1, len(env)), env)
        y = np.tanh(y / (np.sqrt(np.mean(y ** 2)) + 1e-9) * 0.7) * e
        return self.put(y, at, gain)

    # -------------------------------------------------------------- the land
    def room(self, wet=0.22, big=1.0):
        """Outdoors, by land: ice throws a bright long answer, dunes swallow it, black rock keeps the low half."""
        sec, bright, pre, taps = {"cold": (1.5, 6500, 0.028, (0.043, 0.071, 0.113, 0.167)), "sand": (0.75, 3000, 0.018, (0.031, 0.058)),
                                  "ash": (1.9, 1700, 0.036, (0.052, 0.083, 0.149, 0.211)), "": (1.0, 4200, 0.022, (0.037, 0.064, 0.101))}[self.land]
        sec *= big; n = n_(sec); t = np.arange(n) / SR
        g = np.random.default_rng(77 + len(self.land)); ir = []
        for ch in range(2):
            x = g.standard_normal(n)
            hi = low(x, bright) * np.exp(-t / (sec * 0.11)); lo = low(x, bright * 0.28) * np.exp(-t / (sec * 0.24)) * 1.6
            y = np.concatenate([np.zeros(n_(pre)), high(hi + lo, 110) * np.minimum(1, t / 0.02)])
            y /= np.sqrt(np.sum(y ** 2))
            for i, tp in enumerate(taps): y[n_(tp * (1 + 0.07 * ch))] += 0.55 / (1 + i) * (1 if (i + ch) % 2 else -1)
            ir.append(y)
        m = self.d.mean(1); dry = self.d
        w = np.stack([signal.fftconvolve(m * 0.5 + dry[:, c] * 0.5, ir[c]) for c in range(2)], 1)
        out = np.zeros((len(w), 2)); out[:len(dry)] = dry; out += w * wet
        self.d = out
        return self

    def done(self, drive=1.4, peak=0.89, hp=30, deep=0.40, clear=0.26):
        """Level it, then balance it: at most `deep` of the energy under 130 Hz and at least `clear` over 500 Hz,
        so it has weight on headphones and is still all there on a laptop speaker."""
        x = high(self.d, hp); x = x / (np.abs(x).max() + 1e-9)
        for _ in range(6):
            q = np.abs(np.fft.rfft(x.mean(1))) ** 2; f = np.fft.rfftfreq(len(x), 1 / SR); tot = q.sum() + 1e-12
            lo, hi = q[f < 130].sum() / tot, q[f > 500].sum() / tot
            if lo <= deep + 0.02 and hi >= clear - 0.02: break
            g = np.fft.rfft(x, axis=0); w = np.ones(len(f))
            if lo > deep: w *= 1 - (1 - np.sqrt(deep * (1 - lo) / (lo * (1 - deep)))) / (1 + (f / 170) ** 3)
            if hi < clear: w *= 1 + (min(3.0, np.sqrt(clear * (1 - hi) / (hi * (1 - clear) + 1e-9))) - 1) / (1 + (430 / np.maximum(f, 1)) ** 3)
            x = np.fft.irfft(g * w[:, None], len(x), axis=0)
        x = x / (np.abs(x).max() + 1e-9)
        x = np.tanh(x * drive) / np.tanh(drive)
        e = np.sqrt(signal.fftconvolve((x ** 2).max(1), np.ones(960) / 960, "same").clip(0)); live = np.nonzero(e > e.max() * 0.0035)[0]
        x = x[:live[-1] + 1] if len(live) else x
        k = min(n_(0.09), len(x) // 3); x[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5
        return x / np.abs(x).max() * peak


def _f(x, kind, f, order=2):
    return signal.sosfilt(signal.butter(order, f, kind, fs=SR, output="sos"), x, axis=0)
def low(x, f): return _f(x, "low", min(f, SR * 0.45))
def high(x, f): return _f(x, "high", f)
def band(x, a, b): return _f(x, "band", [a, min(b, SR * 0.45)])


def pluck(a, k): return lambda u: min(1, u / a) * np.exp(-k * max(0, u - a))
def swell(p, k): return lambda u: (u / p) ** 1.6 if u < p else np.exp(-k * (u - p))
def glide(*f): return lambda u: float(np.exp(np.interp(u, np.linspace(0, 1, len(f)), np.log(f))))

EL = {"cold": "Ice", "sand": "Earth", "ash": "Fire"}; EL2 = {"cold": "Water", "sand": "Wind", "ash": "Earth"}
GLASS_L = [f"impactGlass_light_00{i}" for i in range(5)]
GLASS_M = [f"impactGlass_medium_00{i}" for i in range(5)]
GLASS_H = [f"impactGlass_heavy_00{i}" for i in range(5)]
MINE = [f"impactMining_00{i}" for i in range(5)]
PUNCH = [f"impactPunch_heavy_00{i}" for i in range(5)]
PUNCH_M = [f"impactPunch_medium_00{i}" for i in range(5)]
SOFT = [f"impactSoft_heavy_00{i}" for i in range(5)]
WOOD_H = [f"impactWood_heavy_00{i}" for i in range(5)]
WOOD_L = [f"impactWood_light_00{i}" for i in range(5)]
PLANK = [f"impactPlank_medium_00{i}" for i in range(5)]
METAL_H = [f"impactMetal_heavy_00{i}" for i in range(5)]
METAL_L = [f"impactMetal_light_00{i}" for i in range(5)]
PLATE = [f"impactPlate_heavy_00{i}" for i in range(5)]
BELL = [f"impactBell_heavy_00{i}" for i in range(5)]
CREAK = ["creak1", "creak2", "creak3"]
CLOTH = ["cloth1", "cloth2", "cloth3", "cloth4"]
ICE_MODES = (1, 1.62, 2.41, 3.33, 4.72, 6.1)
BRASS = (1, 1.51, 2.31, 2.98, 4.17)
IRON = (1, 1.43, 2.09, 2.86, 3.71, 5.2)


# ------------------------------------------------------------------ the takes
# fn(t, k): t = Take, k = which take. Each returns nothing; room() and done() follow.

def bolt_cast(t, k):
    L = t.land; p = 1 + 0.05 * (k - 1.5)
    if L == "cold":     # a splinter let go: snap, a thread of ringing ice, cold air behind it
        t.rec(GLASS_L[k % 5], 1.25 * p, 0, 0.55, cut=0.16); t.rec(PUNCH_M[k % 5], 1.5 * p, 0, 0.62, cut=0.12)
        t.air(0.34, glide(1500 * p, 5200, 1700), 1.3, pluck(0.10, 5), 0, 1.7, pan=lambda u: 0.35 - 0.5 * u)
        t.ring([1480 * p * m for m in ICE_MODES[:4]], 0.09, 0.004, 0.24); t.sub(150, 62, 0.20, 0, 0.75)
        t.grains(GLASS_L, 7, 0.03, 0.22, (1.7, 2.6), 0.16)
    elif L == "sand":   # a slung stone in a jet of grit, a thin brass edge
        t.rec(MINE[k % 5], 1.05 * p, 0, 0.6, cut=0.14); t.rec(SOFT[k % 5], 1.5 * p, 0, 0.6, cut=0.16)
        t.air(0.32, glide(620 * p, 2500, 700), 1.6, pluck(0.12, 5), 0, 1.6, pan=lambda u: 0.35 - 0.5 * u)
        t.spray(0.42, 1800, 8500, pluck(0.05, 6), 0.0, 0.42, 1500); t.ring([830 * p * m for m in BRASS[:3]], 0.07, 0.003, 0.13); t.sub(128, 54, 0.22, 0, 0.8)
    else:               # a coal thrown: the fwoomp of it catching
        t.rec(WOOD_L[k % 5], 0.8 * p, 0, 0.4, cut=0.10); t.rec(PUNCH[k % 5], 1.0 * p, 0, 0.62, cut=0.2)
        t.air(0.40, glide(240 * p, 900, 300), 2.0, pluck(0.13, 4.5), 0, 1.9, pan=lambda u: 0.35 - 0.5 * u)
        t.fire(0.5, pluck(0.08, 5), 0.01, 0.75, 34); t.sub(112, 44, 0.28, 0, 0.9)
    t.imp(EL[L], k, 1.45 * p, 0.0, 0.30, 0.0, 0.28, hp=160); t.room(0.16)


def bolt_hit(t, k):
    L = t.land; p = 1 + 0.06 * (k - 1.5)
    if L == "cold":
        t.rec(GLASS_H[k % 5], 0.95 * p, 0, 0.62, cut=0.5); t.rec(PUNCH[k % 5], 1.0 * p, 0, 0.8, cut=0.3); t.sub(120, 46, 0.24, 0, 0.85)
        t.grains(GLASS_L + GLASS_M, 16, 0.02, 0.42, (1.1, 2.4), 0.26, 2.2); t.air(0.3, glide(4200, 1400), 1.8, pluck(0.02, 7), 0, 0.7)
    elif L == "sand":
        t.rec(MINE[k % 5], 0.72 * p, 0, 0.7, cut=0.35); t.rec(SOFT[k % 5], 0.95 * p, 0, 0.8); t.sub(105, 42, 0.26, 0, 0.85)
        t.spray(0.7, 1200, 7000, pluck(0.02, 5), 0, 0.6, 1300); t.grains(MINE, 9, 0.04, 0.4, (1.3, 2.2), 0.22, 2)
    else:
        t.rec(PUNCH[k % 5], 0.72 * p, 0, 0.85); t.air(0.5, glide(520, 150), 2.4, pluck(0.015, 6), 0, 1.8); t.sub(98, 36, 0.36, 0, 1.0)
        t.fire(0.8, pluck(0.03, 5), 0.0, 0.75, 46); t.rec(WOOD_H[k % 5], 0.7 * p, 0.01, 0.4, cut=0.3)
    t.imp(EL[L], k, 1.12 * p, 0.012, 0.75, 0.012, 0.65); t.room(0.18)


def arc_cast(t, k):
    """A blade of it swung across the front, left to right."""
    L = t.land; p = 1 + 0.05 * (k - 1); pan = lambda u: -0.75 + 1.5 * u
    f = {"cold": (900, 4600, 1500), "sand": (420, 2100, 600), "ash": (200, 1000, 260)}[L]
    t.air(0.62, glide(*[q * p for q in f]), 1.6, swell(0.30, 5.5), 0, 2.4, pan=pan); t.air(0.5, glide(180, 420, 120), 1.4, swell(0.34, 6), 0.02, 1.5)
    t.sub(95, 48, 0.4, 0.12, 0.8, a=0.05)
    if L == "cold":
        t.rec(GLASS_M[k % 5], 0.9 * p, 0.0, 0.45, -0.4, cut=0.25); t.grains(GLASS_L + GLASS_M, 26, 0.10, 0.5, (0.9, 2.2), 0.26, 1.2); t.ring([980 * p * m for m in ICE_MODES], 0.16, 0.12, 0.2)
    elif L == "sand":
        t.rec("drawKnife%d" % (k % 3 + 1), 0.8 * p, 0.0, 0.4, -0.3, lp=6000); t.spray(0.8, 1300, 8000, swell(0.25, 5), 0, 0.8, 2200); t.ring([610 * p * m for m in BRASS], 0.14, 0.14, 0.16)
    else:
        t.fire(0.95, swell(0.2, 4.5), 0, 1.0, 44); t.rec(PUNCH[k % 5], 0.7 * p, 0.10, 0.45)
    t.imp(EL[L], k + 1, 1.2 * p, 0.17, 0.7, 0.17, 0.6); t.room(0.18)


def wave_cast(t, k):
    """The ground lifts and runs: a stamp, a roar that grows, a crest that breaks."""
    L = t.land; p = 1 + 0.04 * (k - 1)
    t.rec(PUNCH[k % 5], 0.55 * p, 0, 0.85); t.rec(SOFT[(k + 1) % 5], 0.5 * p, 0.0, 0.8); t.sub(84, 31, 0.85, 0, 1.0, 2.0)
    t.air(1.5, glide(70, 210, 90), 1.7, swell(0.30, 3.6), 0.03, 2.3)
    if L == "cold":
        t.air(1.5, glide(900 * p, 3600, 1100), 1.9, swell(0.34, 3.8), 0.03, 1.1, pan=lambda u: -0.4 + 0.8 * u)
        t.grains(GLASS_H + MINE, 14, 0.05, 0.9, (0.5, 0.95), 0.34, 0.8, cut=0.35); t.grains(GLASS_L + GLASS_M, 38, 0.15, 1.2, (0.9, 2.2), 0.2, 0.9)
    elif L == "sand":
        t.air(1.6, glide(500 * p, 1900, 500), 2.0, swell(0.34, 3.2), 0.02, 1.3, pan=lambda u: -0.4 + 0.8 * u)
        t.spray(1.7, 1000, 7000, swell(0.32, 3.0), 0, 0.9, 2600); t.grains(MINE, 14, 0.05, 1.0, (0.5, 1.1), 0.3, 0.8, cut=0.3)
    else:
        t.fire(1.8, swell(0.24, 2.8), 0, 1.35, 52, (60, 1100)); t.grains(MINE + WOOD_H, 16, 0.04, 1.0, (0.4, 0.8), 0.32, 0.9, cut=0.35)
    t.imp(EL2[L], k, 0.85 * p, 0.45, 0.9, 0.4, 1.3); t.imp(EL[L], k + 2, 0.8 * p, 0.02, 0.6, 0.0, 1.0); t.room(0.2, 1.15)


def bloom_burst(t, k):
    """Drawn in, then it goes up."""
    L = t.land; p = 1 + 0.04 * (k - 1); h = 0.13
    t.air(h + 0.02, glide(300, 2400), 1.6, lambda u: u ** 2.2, 0, 1.3)
    t.rec(PUNCH[k % 5], 0.6 * p, h, 1.0); t.rec(SOFT[k % 5], 0.55 * p, h, 0.7); t.sub(104, 30, 0.8, h, 1.15, 2.2)
    t.air(0.9, glide(1600 * p, 260), 2.6, pluck(0.012, 5), h, 1.7)
    if L == "cold":
        t.rec(GLASS_H[k % 5], 0.7 * p, h, 0.75); t.rec(GLASS_H[(k + 2) % 5], 0.95 * p, h + 0.02, 0.5, 0.4)
        t.grains(GLASS_M + GLASS_L, 60, h + 0.08, 1.2, (0.8, 2.3), 0.26, 1.4, 1.3); t.ring([620 * p * m for m in ICE_MODES], 0.32, h, 0.24)
    elif L == "sand":
        t.rec(MINE[k % 5], 0.5 * p, h, 0.8); t.spray(1.6, 900, 7500, pluck(0.03, 3.4), h, 1.0, 2600)
        t.grains(MINE, 26, h + 0.1, 1.2, (0.9, 2.0), 0.24, 1.4, 1.3); t.ring([310 * p * m for m in BRASS], 0.3, h, 0.16)
    else:
        t.fire(1.7, pluck(0.03, 3.2), h, 1.5, 70, (60, 1300)); t.rec(WOOD_H[k % 5], 0.5 * p, h, 0.6); t.grains(MINE + WOOD_L, 22, h + 0.1, 1.2, (0.7, 1.6), 0.24, 1.3, 1.3)
    t.imp(EL[L], k + 1, 0.8 * p, h, 1.1, 0.1, 1.5); t.imp("crunch", k, 0.8 * p, h, 0.5, cut=0.8); t.room(0.22, 1.2)


def spikes_plant(t, k):
    """Three thrusts out of the ground, each closer and bigger."""
    L = t.land; p = 1 + 0.05 * (k - 1); at = 0
    for i, g in enumerate((0.6, 0.78, 1.0)):
        r = p * (1.15 - 0.17 * i)
        t.rec(MINE[(k + i) % 5], 0.7 * r, at, 0.6 * g, (-0.4, 0.4, 0)[i], cut=0.35); t.rec(SOFT[(k + i) % 5], 0.8 * r, at, 0.7 * g); t.sub(116 - 14 * i, 44 - 4 * i, 0.30, at, 0.75 * g)
        t.air(0.24, glide(500, 2300) if L != "ash" else glide(200, 900), 1.7, pluck(0.2, 6), at, 1.0 * g)
        if L == "cold":
            t.rec(GLASS_H[(k + i) % 5], 0.9 * r, at + 0.01, 0.6 * g, (0.4, -0.4, 0)[i], cut=0.5); t.ring([760 * r * m for m in ICE_MODES], 0.2, at, 0.2 * g)
        elif L == "sand": t.spray(0.6, 1300, 8000, pluck(0.05, 5), at, 0.5 * g, 1500); t.ring([420 * r * m for m in BRASS], 0.12, at, 0.12 * g)
        else: t.fire(0.7, pluck(0.05, 5), at, 0.7 * g, 40)
        t.imp(EL[L], k + i, 1.35 * r, at + 0.01, 0.45 * g, 0.01, 0.5)
        at += self_gap(t, i)
    t.air(1.0, glide(60, 90), 1.2, swell(0.35, 4), 0, 1.4)
    t.room(0.26, 1.1)


def self_gap(t, i): return (0.115 + 0.03 * i) * t.u(0.92, 1.08)


def spikes_burst(t, k):
    """Everything planted goes off at once."""
    L = t.land; p = 1 + 0.05 * (k - 1)
    t.rec(PUNCH[k % 5], 0.5 * p, 0, 1.0); t.rec(PUNCH[(k + 2) % 5], 0.8 * p, 0.012, 0.6); t.sub(110, 27, 1.0, 0, 1.25, 2.4)
    t.air(1.2, glide(1900, 180), 3.0, pluck(0.008, 5), 0, 2.2)
    if L == "cold": t.rec(GLASS_H[k % 5], 0.55 * p, 0, 0.8); t.rec(GLASS_H[(k + 1) % 5], 0.8 * p, 0.03, 0.6, -0.5); t.grains(GLASS_H + GLASS_M + GLASS_L, 60, 0.04, 1.1, (0.7, 2.2), 0.3, 1.8)
    elif L == "sand": t.rec(MINE[k % 5], 0.45 * p, 0, 0.8); t.spray(1.8, 700, 7000, pluck(0.02, 3), 0, 1.0, 3000); t.grains(MINE, 34, 0.05, 1.2, (0.7, 1.9), 0.3, 1.6)
    else: t.fire(2.0, pluck(0.02, 3), 0, 1.7, 70, (50, 1400)); t.grains(MINE + WOOD_H, 28, 0.05, 1.2, (0.5, 1.5), 0.3, 1.6)
    t.imp("crunch", k + 1, 0.75 * p, 0, 0.8); t.imp("deep", k, 0.9 * p, 0.0, 0.7, 0.0); t.imp(EL[L], k + 3, 0.75 * p, 0.01, 0.9, 0.01, 1.6); t.room(0.26, 1.3)


def vortex_cast(t, k):
    """It winds up under you: circling air climbing two octaves, and a deep hum."""
    L = t.land; p = 1 + 0.04 * (k - 1); f = {"cold": 420, "sand": 260, "ash": 150}[L] * p
    for i in range(3): t.air(1.7, glide(f * (1 + 0.5 * i), f * 4 * (1 + 0.5 * i), f * 2.4 * (1 + 0.5 * i)), 1.0, swell(0.55, 3), 0.0, 1.25 / (1 + 0.5 * i), pan=lambda u, i=i: 0.75 * np.sin(6.28 * (1.2 * u + 2.2 * u * u) + i * 2.1))
    t.sub(48, 62, 1.6, 0, 0.8, 2.2, a=0.4); t.rec(SOFT[k % 5], 0.45 * p, 0, 0.75)
    if L == "cold": t.grains(GLASS_L + GLASS_M, 34, 0.2, 1.4, (0.9, 2.2), 0.2, 0.1)
    elif L == "sand": t.spray(1.8, 1400, 8000, swell(0.55, 3), 0, 0.7, 2400)
    else: t.fire(1.9, swell(0.5, 2.6), 0, 1.1, 40)
    t.imp("Wind", k, 0.9 * p, 0.55, 1.0, 0.5, 1.3); t.room(0.2)


def loop(make, sec, blend=0.8):
    """A bed with no seam: its tail is folded over its head."""
    x = make(sec + blend); n, m = n_(sec), n_(blend); a = x[:n].copy(); w = np.linspace(0, 1, m)[:, None]
    a[:m] = a[:m] * np.sqrt(w) + x[n:n + m] * np.sqrt(1 - w)
    return a


def bed(kind):
    def go(t, k):
        L = t.land
        def make(sec):
            q = Take(sec, L, 900 + zlib.crc32((kind + L).encode()) % 1000); on = lambda u: 1.0
            if kind == "vortex":
                f = {"cold": 900, "sand": 520, "ash": 260}[L]; turns = 4
                for i in range(3): q.air(sec, lambda u, i=i: f * (1 + 0.6 * i) * (1 + 0.35 * np.sin(6.283 * turns * u * sec / 4 + i * 2)), 1.0, on, 0, 1.0 / (1 + 0.6 * i), pan=lambda u, i=i: 0.7 * np.sin(6.283 * turns * u * sec / 4 + i * 2.1))
                q.air(sec, lambda u: 85, 1.2, on, 0, 1.5)
            else:
                f = {"cold": 1500, "sand": 1100, "ash": 420}[L]
                q.air(sec, lambda u: f * (1 + 0.25 * np.sin(6.283 * 3 * u * sec / 4)), 1.7, on, 0, 1.0); q.air(sec, lambda u: 130, 1.3, on, 0, 1.3)
            if L == "cold": q.grains(GLASS_L, int(9 * sec), 0, sec, (1.2, 2.6), 0.10, 0)
            elif L == "sand": q.spray(sec, 1500, 8000, on, 0, 0.5, 1800)
            else: q.fire(sec, on, 0, 1.0, 26)
            return q.d
        t.d = loop(make, 4.0)
    return go


# ---- what gets hit

def blow(size):
    def go(t, k):
        L = t.land; r = {"s": 1.15, "l": 0.72, "w": 0.48}[size] * (1 + 0.06 * (k - 1)); w = {"s": 0.6, "l": 1.0, "w": 1.35}[size]
        t.rec(PUNCH[k % 5], r, 0, 0.9); t.rec(SOFT[(k + 1) % 5], r * 1.1, 0, 0.6); t.sub(130 * r, 46 * max(0.62, r), 0.22 * w + 0.06, 0, 0.8 * w, 2.0)
        t.rec({"cold": GLASS_M, "sand": MINE, "ash": WOOD_H}[L][k % 5], r * 1.15, 0.004, 0.5, cut=0.3)
        t.grains({"cold": GLASS_L, "sand": MINE, "ash": WOOD_L}[L], int(5 * w) + 3, 0.03, 0.25 * w, (1.3 * r, 2.4 * r), 0.2, 2)
        t.room(0.16 + 0.05 * w)
    return go


def death(size):
    def go(t, k):
        L = t.land; big = {"s": 0, "m": 1, "l": 2}[size]; r = (1.1, 0.82, 0.58)[big] * (1 + 0.05 * (k - 1)); s = (0.8, 1.15, 1.7)[big]; d = (0.5, 0.8, 1.35)[big]
        t.throat(d, [230 / s, 260 / s, 120 / s, 70 / s], s, [0, 1, 0.75, 0.3, 0], 0, 0.5, 0.6, 0.6)
        t.rec(PUNCH[k % 5], r, 0.03, 0.8); t.sub(100 * r + 20, 34, 0.3 + 0.25 * big, 0.03, 0.7 + 0.2 * big, 2.0)
        if L == "cold": t.rec(GLASS_H[k % 5], r, 0.03, 0.7); t.grains(GLASS_H + GLASS_M + GLASS_L, 24 + 18 * big, 0.06, 0.6 + 0.4 * big, (0.7 * r, 2.0 * r), 0.3, 1.8)
        elif L == "sand": t.rec(MINE[k % 5], 0.7 * r, 0.03, 0.7); t.spray(0.9 + 0.5 * big, 900, 7000, pluck(0.05, 4), 0.04, 0.9, 2000); t.grains(MINE, 14 + 10 * big, 0.08, 0.7 + 0.4 * big, (0.8 * r, 1.8 * r), 0.3, 1.6)
        else: t.fire(1.0 + 0.5 * big, pluck(0.05, 4), 0.03, 1.1, 44); t.grains(MINE + WOOD_H, 12 + 10 * big, 0.06, 0.6 + 0.4 * big, (0.6 * r, 1.6 * r), 0.32, 1.6)
        t.imp(EL[L], k + 2, (1.25, 1.0, 0.72)[big], 0.03, (0.45, 0.6, 0.8)[big], 0.01, 0.6 + 0.4 * big)
        if big == 2: t.rec(SOFT[k % 5], 0.42, 0.55, 0.9); t.sub(70, 28, 0.6, 0.55, 0.9)      # the body comes down
        t.room(0.24, 1 + 0.12 * big)
    return go


def windup(size):
    """A drawn breath that climbs: you have this long."""
    def go(t, k):
        big = {"s": 0, "m": 1, "l": 2}[size]; s = (0.75, 1.15, 1.8)[big]; d = (0.34, 0.5, 0.78)[big]; p = 1 + 0.06 * (k - 1)
        t.throat(d, [150 / s * p, 190 / s * p, 300 / s * p], s, [0, 0.5, 0.8, 1, 0], 0, 0.9, 0.55, 0.5, (430, 980, 2600))
        t.air(d, glide(420 / s, 2600 / s), 1.2, lambda u: u ** 1.7 * min(1, (1 - u) * 8), 0, 1.4)
        t.rec(CREAK[k % 3], (1.5, 1.1, 0.7)[big], 0, 0.28, cut=d)
        if big == 2: t.sub(44, 70, 0.8, 0, 0.8, 2.4, a=0.3)
        t.room(0.18)
    return go


def swing(t, k):
    p = 1 + 0.09 * (k - 1); t.air(0.26, glide(420 * p, 1900 * p, 500), 1.3, swell(0.42, 6), 0, 2, pan=lambda u: -0.4 + 0.8 * u); t.rec(CLOTH[k % 4], 1.2, 0.02, 0.35, cut=0.2); t.sub(90, 60, 0.18, 0.08, 0.4, a=0.03); t.room(0.12)


def loose(t, k):
    """A foe's shot leaving."""
    p = 1 + 0.08 * (k - 1); t.rec(WOOD_L[k % 5], 1.1 * p, 0, 0.5, cut=0.1); t.rec(PUNCH_M[k % 5], 1.1 * p, 0, 0.5, cut=0.14); t.air(0.4, glide(700, 2400 * p, 800), 1.2, pluck(0.12, 5), 0, 1.5); t.sub(120, 60, 0.15, 0, 0.5); t.room(0.18)


# ---- you

def hurt(t, k):
    t.rec(PUNCH[k % 5], 0.82, 0, 1.0); t.rec(SOFT[k % 5], 0.7, 0, 0.8); t.sub(92, 38, 0.34, 0, 1.0, 2.2); t.rec(CLOTH[k % 4], 0.9, 0.01, 0.35, cut=0.25); t.rec(METAL_L[k % 5], 0.8, 0.0, 0.14, cut=0.2)
    t.air(0.3, glide(900, 260), 1.8, pluck(0.02, 6), 0, 0.8); t.room(0.12)


def hurt_big(t, k):
    hurt(t, k); t.rec(PLANK[k % 5], 0.6, 0.01, 0.6); t.sub(66, 26, 0.75, 0.01, 1.1, 2.4); t.ring([2350, 3170], 0.35, 0.05, 0.05); t.room(0.18)


def board_hit(t, k):
    """The board through a body: plank, weight, spray."""
    p = 1 + 0.06 * (k - 1); t.rec(PLANK[k % 5], 0.85 * p, 0, 0.8); t.rec(PUNCH[k % 5], 0.8 * p, 0.0, 0.9); t.sub(118, 40, 0.3, 0, 0.9, 2)
    t.air(0.4, glide(600, 2800, 900), 1.7, pluck(0.12, 5), 0, 1.4, pan=lambda u: 0.5 - u)
    if t.land == "cold": t.grains(GLASS_L, 8, 0.02, 0.3, (1.2, 2.2), 0.2)
    elif t.land == "sand": t.spray(0.5, 1200, 7500, pluck(0.05, 5), 0, 0.5, 1500)
    else: t.fire(0.5, pluck(0.05, 5), 0, 0.6, 36)
    t.room(0.16)


# ---- stone

def stone(mat):
    def go(t, k):
        p = 1 + 0.07 * (k - 1); t.rec(SOFT[k % 5], 0.7 * p, 0, 0.9); t.sub(96, 40, 0.26, 0, 0.85, 2)
        src = {"stone": MINE, "ice": GLASS_H, "wood": PLANK, "metal": METAL_H}[mat]
        t.rec(src[k % 5], 0.62 * p, 0, 0.85); t.rec(PUNCH[(k + 1) % 5], 0.9 * p, 0, 0.5)
        t.grains({"stone": MINE, "ice": GLASS_L, "wood": WOOD_L, "metal": MINE}[mat], 9, 0.05, 0.45, (1.0, 2.1), 0.22, 1.6)
        t.room(0.2)
    return go


def glance(t, k):
    """The board's edge along stone."""
    p = 1 + 0.07 * (k - 1); t.rec(MINE[k % 5], 1.0 * p, 0, 0.6, cut=0.2); t.air(0.5, glide(1900 * p, 2900, 1500), 0.9, pluck(0.06, 4.5), 0, 1.5); t.spray(0.5, 2200, 7000, pluck(0.05, 4), 0, 0.5, 700); t.grains(MINE, 9, 0.02, 0.35, (1.4, 2.4), 0.25, 1); t.sub(110, 60, 0.16, 0, 0.5); t.room(0.16)


def chip(t, k):
    """A shot breaking on stone."""
    p = 1 + 0.08 * (k - 1); t.rec(MINE[k % 5], 0.95 * p, 0, 0.75, cut=0.3); t.rec(PUNCH_M[k % 5], 1.0, 0, 0.5, cut=0.2); t.sub(110, 52, 0.16, 0, 0.55)
    t.grains(MINE if t.land != "cold" else GLASS_L + MINE, 11, 0.03, 0.45, (1.2, 2.3), 0.24, 1.8)
    if t.land == "ash": t.fire(0.4, pluck(0.04, 5), 0, 0.5, 30)
    t.room(0.24)


# ---- the strongholds

def roar(t, k):
    """The captain."""
    s = 1.9; t.throat(1.7, [70, 128, 118, 84, 52], s, [0, 0.8, 1, 0.8, 0.45, 0], 0, 1.0, 0.75, 0.5); t.throat(1.6, [104, 190, 172, 120, 78], s * 0.8, [0, 0.6, 1, 0.7, 0.3, 0], 0.03, 0.5, 0.9, 0.7)
    t.sub(58, 34, 1.5, 0.05, 0.9, 2.6, a=0.12); t.air(1.6, glide(240, 900, 200), 1.8, swell(0.3, 3), 0, 1.1); t.room(0.34, 1.5)


def captain_down(t, k):
    death("l")(t, k); t.rec(METAL_H[1], 0.5, 0.12, 0.6); t.rec(PLATE[2], 0.6, 0.62, 0.7); t.rec(SOFT[1], 0.34, 0.95, 1.0); t.sub(64, 24, 1.1, 0.95, 1.2, 2.4); t.grains(METAL_L, 7, 0.95, 0.6, (0.6, 1.1), 0.25); t.imp("deep", 0, 0.8, 0.95, 0.9, 0.05); t.imp("crunch", 3, 0.8, 0.95, 0.5); t.room(0.2, 1.4)


def gate_break(t, k):
    t.rec(CREAK[0], 0.55, 0, 0.5); t.rec(PUNCH[1], 0.42, 0.28, 1.0); t.rec(PLANK[0], 0.45, 0.28, 0.9); t.rec(METAL_H[2], 0.42, 0.29, 0.7); t.sub(86, 25, 1.3, 0.28, 1.2, 2.5)
    t.grains(PLANK + WOOD_H + MINE, 34, 0.32, 1.3, (0.4, 1.2), 0.42, 1.2, cut=0.4); t.air(1.4, glide(700, 120), 2.6, pluck(0.02, 4), 0.28, 1.6); t.rec(SOFT[2], 0.36, 1.15, 1.0); t.sub(60, 24, 0.9, 1.15, 1.0); t.imp("crunch", 1, 0.7, 0.28, 1.0); t.imp("deep", 1, 0.7, 1.15, 0.7, 0.05); t.room(0.26, 1.6)


def chain_snap(t, k):
    t.rec(METAL_H[k % 5], 0.8, 0, 0.9); t.rec(PLATE[k % 5], 0.8, 0.005, 0.6); t.ring([410 * m for m in IRON], 0.35, 0, 0.35); t.sub(100, 40, 0.4, 0, 0.8); t.grains(METAL_L + METAL_H, 12, 0.08, 0.7, (0.7, 1.5), 0.3, 1.3, cut=0.2); t.room(0.3, 1.3)


def pillar_fall(t, k):
    t.grains(MINE, 14, 0, 0.7, (0.5, 1.0), 0.4, 0); t.air(1.0, glide(60, 140), 1.4, swell(0.8, 3), 0, 1.6); t.rec(PUNCH[3], 0.4, 0.8, 1.0); t.rec(SOFT[3], 0.34, 0.8, 1.0); t.sub(74, 24, 1.3, 0.8, 1.2, 2.4); t.grains(MINE, 26, 0.83, 1.0, (0.4, 1.3), 0.4, 1.6, cut=0.35); t.imp("Earth", 0, 0.75, 0.8, 0.9, 0.3); t.imp("crunch", 4, 0.8, 0.8, 0.7); t.room(0.26, 1.5)


def anchor_lit(t, k):
    """The one good sound in the game: the chord of the land opens over a deep stroke."""
    root = {"cold": 146.83, "sand": 130.81, "ash": 110.0}[t.land]
    t.rec(BELL[1], 0.5, 0, 0.7); t.sub(root / 2, root / 2, 2.6, 0, 1.0, 2.0); t.rec(PUNCH[2], 0.5, 0, 0.6)
    for i, m in enumerate((1, 1.5, 2, 2.5, 3, 4)): t.ring([root * m * q for q in (1, 2.0, 3.01)], 1.1, 0.02 + 0.09 * i, 0.42 / (1 + 0.16 * i), (-0.5, 0.5, -0.2, 0.3, -0.6, 0.6)[i], 0.0016, 0.03)
    t.air(2.6, glide(400, 3200, 1200), 1.6, swell(0.28, 3), 0, 1.0)
    if t.land == "cold": t.grains(GLASS_L, 24, 0.3, 2.0, (1.4, 2.6), 0.09, 0.5)
    elif t.land == "sand": t.spray(2.4, 2500, 9000, swell(0.3, 3), 0, 0.22, 1500)
    else: t.fire(2.6, swell(0.2, 2.2), 0, 0.7, 26)
    t.imp("Healing", {"cold": 5, "sand": 12, "ash": 2}[t.land], 0.8, 0.5, 0.55, 0.5, 2.6); t.imp("Healing", 0, 0.7, 1.0, 0.3, 0.6, 2.4); t.room(0.34, 2.0)


def storm_tear(t, k):
    t.air(2.6, glide(120, 700, 2600, 500), 1.8, swell(0.42, 3.2), 0, 2.4, pan=lambda u: 0.8 * np.sin(5 * u)); t.sub(52, 30, 2.0, 0.5, 1.0, 2.4, a=0.3); t.rec(PUNCH[4], 0.36, 0.95, 0.9); t.air(1.6, glide(1800, 160), 3, pluck(0.02, 4), 0.95, 1.7); t.imp("Lightning", 0, 0.8, 0.95, 1.0, 0.5, 1.8); t.imp("Wind", 0, 0.7, 1.0, 0.8, 0.8, 1.8); t.room(0.3, 1.8)


def bell_toll(t, k):
    f = {"cold": 196, "sand": 174.6, "ash": 130.8}[t.land]; t.rec(BELL[0], 0.45, 0, 0.6); t.ring([f * m for m in (0.5, 1, 1.19, 1.5, 2, 2.76, 4.1)], 1.6, 0, 0.9, 0, 0.0018); t.rec(METAL_H[0], 0.6, 0, 0.4); t.sub(f / 2, f / 2, 0.8, 0, 0.5); t.room(0.35, 1.8)


def breaks(t, k):
    """A post, a cage, a barrel, a spear stood in the ground."""
    p = 1 + 0.08 * (k - 1); t.rec(PLANK[k % 5], 0.8 * p, 0, 0.9); t.rec(WOOD_H[k % 5], 0.7 * p, 0.01, 0.7); t.sub(110, 46, 0.24, 0, 0.7); t.grains(WOOD_L + PLANK, 14, 0.04, 0.5, (0.8, 1.9), 0.32, 1.5, cut=0.2); t.room(0.2)


def mote(t, k): t.imp("Healing", (3, 9, 11)[k], 1.35, 0.02, 0.6, 0.02, 0.5, hp=300); t.ring([880 * m for m in (1, 1.5, 2)], 0.12, 0, 0.35); t.sub(180, 120, 0.12, 0, 0.3); t.room(0.14)


def stance(t, k):
    """Its guard gives way: iron splits and the note hangs, so you hear the opening."""
    t.rec(PLATE[k % 5], 0.7, 0, 0.9); t.rec(METAL_H[k % 5], 0.7, 0, 0.6); t.sub(120, 46, 0.35, 0, 0.9); t.ring([523 * m for m in (1, 1.5, 2.01, 3.02)], 0.5, 0.03, 0.45); t.grains(METAL_L, 6, 0.05, 0.4, (0.8, 1.6), 0.25); t.room(0.3, 1.2)


def clank(t, k): t.rec(METAL_H[k % 5], 0.8, 0, 0.9, cut=0.4); t.rec(PUNCH_M[k % 5], 0.9, 0, 0.5); t.sub(130, 70, 0.14, 0, 0.5); t.room(0.18)


def stamp(t, k):
    """A Warden's blow on the ground."""
    t.rec(PUNCH[k % 5], 0.4, 0, 1.0); t.rec(SOFT[k % 5], 0.4, 0, 0.8); t.sub(88, 24, 1.1, 0, 1.3, 2.5); t.imp("crunch", k + 1, 0.7, 0, 0.8); t.imp("Earth", k, 0.75, 0.02, 0.8, 0.01, 1.4); t.grains(MINE, 22, 0.05, 1.0, (0.5, 1.4), 0.3, 1.6, cut=0.3); t.room(0.28, 1.4)


def rustle(t, k): t.rec(CLOTH[k % 4], 0.8, 0, 0.9); t.air(0.35, glide(900, 2600, 900), 1.6, swell(0.4, 5), 0, 0.8); t.room(0.08)


# name -> (fn, takes, per land, seconds of tape)
SET = {
    "bolt_cast": (bolt_cast, 4, 1, 0.7), "bolt_hit": (bolt_hit, 4, 1, 0.9), "arc_cast": (arc_cast, 3, 1, 1.0), "wave_cast": (wave_cast, 3, 1, 1.9),
    "bloom_burst": (bloom_burst, 3, 1, 1.9), "spikes_plant": (spikes_plant, 3, 1, 1.3), "spikes_burst": (spikes_burst, 3, 1, 2.1), "vortex_cast": (vortex_cast, 2, 1, 2.0),
    "vortex_loop": (bed("vortex"), 1, 1, 4.0), "ribbon_loop": (bed("ribbon"), 1, 1, 4.0),
    "blow_s": (blow("s"), 3, 1, 0.6), "blow_l": (blow("l"), 3, 1, 0.9), "blow_w": (blow("w"), 3, 1, 1.2),
    "death_s": (death("s"), 3, 1, 1.0), "death_m": (death("m"), 3, 1, 1.5), "death_l": (death("l"), 2, 1, 2.2),
    "windup_s": (windup("s"), 3, 0, 0.5), "windup_m": (windup("m"), 3, 0, 0.7), "windup_l": (windup("l"), 2, 0, 1.0),
    "swing": (swing, 3, 0, 0.4), "loose": (loose, 3, 0, 0.5), "hurt": (hurt, 4, 0, 0.5), "hurt_big": (hurt_big, 2, 0, 1.0), "board_hit": (board_hit, 3, 1, 0.7),
    "hit_stone": (stone("stone"), 3, 0, 0.8), "hit_ice": (stone("ice"), 3, 0, 0.8), "hit_wood": (stone("wood"), 3, 0, 0.8), "hit_metal": (stone("metal"), 3, 0, 0.9),
    "glance": (glance, 3, 0, 0.6), "chip": (chip, 3, 1, 0.7), "breaks": (breaks, 3, 0, 0.8), "rustle": (rustle, 3, 0, 0.45),
    "mote": (mote, 3, 0, 0.6), "stance": (stance, 3, 0, 1.0), "clank": (clank, 3, 0, 0.5), "stamp": (stamp, 3, 0, 1.9),
    "roar": (roar, 2, 0, 1.9), "captain_down": (captain_down, 1, 1, 2.6), "gate_break": (gate_break, 1, 0, 2.6), "chain_snap": (chain_snap, 3, 0, 1.1), "pillar_fall": (pillar_fall, 1, 0, 2.4),
    "anchor_lit": (anchor_lit, 1, 1, 4.0), "storm_tear": (storm_tear, 1, 0, 2.8), "bell_toll": (bell_toll, 1, 1, 3.2),
}


# heard small or far: one channel is enough
MONO = ("bolt_hit", "blow_", "death_s", "windup_s", "windup_m", "swing", "loose", "hit_", "glance", "chip", "breaks", "rustle", "clank", "mote", "ribbon")


def render(name, land, k):
    fn, _, _, sec = SET[name]
    t = Take(sec, land, zlib.crc32(f"{name}/{land}/{k}".encode())); fn(t, k)
    return t.d / np.abs(t.d).max() * 0.7 if name.endswith("_loop") else t.done()


def job(a):
    name, land, k = a
    x = render(name, land, k).astype("<f4")
    f = os.path.join(OUT, "_".join(filter(None, (name, land, str(k)))) + ".ogg")
    mono = name.startswith(MONO)
    if mono: x = x.mean(1); x = (x / np.abs(x).max() * 0.89).astype("<f4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1" if mono else "2", "-i", "-", "-map_metadata", "-1", *(["-ac", "1"] if mono else []), "-c:a", "libvorbis", "-q:a", "0", "-ar", "44100", f], input=x.tobytes(), check=True)
    return f, len(x) / SR, os.path.getsize(f)


def main():
    os.makedirs(OUT, exist_ok=True); want = sys.argv[1:]
    jobs = [(n, l, k) for n, (f, takes, per, s) in SET.items() if not want or any(n.startswith(w) for w in want) for l in (LANDS if per else ("",)) for k in range(takes)]
    with ProcessPoolExecutor(6) as ex: done = list(ex.map(job, jobs))
    print(len(done), "files", sum(d[2] for d in done) // 1024, "KB")


if __name__ == "__main__": main()
