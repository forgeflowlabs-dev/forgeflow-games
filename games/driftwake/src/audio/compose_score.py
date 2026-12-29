#!/usr/bin/env python3
"""DRIFTWAKE score: written and synthesised here, offline, from this file alone.

    python src/audio/compose_score.py [cue ...]

Renders assets/audio/score/<cue>.mp3. No samples, no AI service, no third-party
material: every note is a list entry below and every instrument is numpy.
Deterministic (seeded), so a re-run reproduces the same music.

LOOPS. A loop is composed on a circular buffer (a note or reverb tail that runs
past the end lands at the start) and the file is written as
[last PAD s] + loop + [first PAD s]. The player loops PAD..PAD+length inside the
decoded buffer (score.js), so whatever delay an mp3 decoder adds, the window it
loops is still exactly one period of a periodic signal: no click, any browser.
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR = 44100
PAD = 1.0
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "assets", "audio", "score")

SEMI = {"C": 0, "C#": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "F#": 6, "G": 7,
        "Ab": 8, "A": 9, "Bb": 10, "B": 11}


def hz(n):
    name, octv = n[:-1], int(n[-1])
    return 440.0 * 2 ** ((SEMI[name] - 9) / 12 + (octv - 4))


class Song:
    def __init__(self, seconds, loop=True, seed=1):
        self.n = int(round(seconds * SR))
        self.loop = loop
        self.dry = np.zeros((2, self.n))
        self.wet = np.zeros((2, self.n))   # reverb send
        self.rng = np.random.default_rng(seed)

    def add(self, sig, at, gain=1.0, pan=0.0, send=0.3):
        i = int(round(at * SR))
        a = (pan + 1) * np.pi / 4
        g = (np.cos(a) * gain * 1.414, np.sin(a) * gain * 1.414)
        if self.loop:
            i %= self.n
            k = 0
            while k < len(sig):
                j = (i + k) % self.n
                m = min(len(sig) - k, self.n - j)
                for c in range(2):
                    self.dry[c, j:j + m] += sig[k:k + m] * g[c]
                    self.wet[c, j:j + m] += sig[k:k + m] * g[c] * send
                k += m
        else:
            m = min(len(sig), self.n - i)
            if m <= 0:
                return
            for c in range(2):
                self.dry[c, i:i + m] += sig[:m] * g[c]
                self.wet[c, i:i + m] += sig[:m] * g[c] * send


# ------------------------------------------------------------- building blocks
def tt(dur):
    return np.arange(int(dur * SR)) / SR


def env(n, a, r, hold=None):
    """attack / sustain / release envelope over n samples (seconds in)."""
    e = np.ones(n)
    na = min(n, max(1, int(a * SR)))
    nr = min(n, max(1, int(r * SR)))
    e[:na] *= np.sin(np.linspace(0, np.pi / 2, na)) ** 2
    e[-nr:] *= np.cos(np.linspace(0, np.pi / 2, nr)) ** 2
    return e


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "low", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "band", fs=SR, output="sos"), x)


def additive(f, t, partials, amps, phase, vib=0.0, vibrate=4.5):
    """Band-limited sum of partials, optional vibrato (cents)."""
    base = 2 * np.pi * f * t
    if vib:
        dev = f * (2 ** (vib / 1200) - 1)
        base = base + dev / vibrate * np.sin(2 * np.pi * vibrate * t + phase)
    out = np.zeros_like(t)
    for k, a in zip(partials, amps):
        if f * k < SR * 0.42:
            out += a * np.sin(base * k + phase * k * 1.7)
    return out


def pad(s, f, dur, bright=1.6, a=1.8, r=2.5):
    """Three detuned soft-saw voices: the warm sustained bed."""
    t = tt(dur)
    ks = range(1, 14)
    amps = [1 / k ** (2.6 - bright * 0.6) for k in ks]
    out = sum(additive(f * d, t, ks, amps, s.rng.uniform(0, 6.28), vib=4,
                       vibrate=s.rng.uniform(0.15, 0.45)) for d in (0.9965, 1.0, 1.0036))
    return lp(out, min(9000, f * (3 + 3 * bright))) * env(len(t), a, r) * 0.2


def strings(s, f, dur, a=0.25, r=0.5, bright=2.0):
    """Bowed section: sharper attack, vibrato, five players."""
    t = tt(dur)
    ks = range(1, 22)
    amps = [1 / k ** 1.15 for k in ks]
    out = sum(additive(f * (1 + s.rng.uniform(-0.004, 0.004)), t, ks, amps,
                       s.rng.uniform(0, 6.28), vib=9,
                       vibrate=s.rng.uniform(4.2, 5.6)) for _ in range(5))
    return lp(out, min(8000, 500 + f * bright * 2)) * env(len(t), a, r) * 0.07


def brass(s, f, dur, a=0.09, r=0.35):
    t = tt(dur)
    ks = range(1, 18)
    out = sum(additive(f * d, t, ks, [1 / k for k in ks], s.rng.uniform(0, 6.28),
                       vib=6) for d in (0.997, 1.003))
    # the filter opening with the blow is what reads as brass
    dark, lite = lp(out, f * 2.2), lp(out, min(7000, f * 7))
    swell = np.clip(t / (a * 3), 0, 1)
    return (dark + (lite - dark) * swell) * env(len(t), a, r) * 0.13


def bell(s, f, dur=4.0, hard=1.0):
    """Glass / ice bell: inharmonic partials, each dying at its own rate."""
    t = tt(dur)
    out = np.zeros_like(t)
    for k, a, d in ((1.0, 1.0, 1.0), (2.0, 0.34, 0.6), (2.76, 0.28 * hard, 0.36),
                    (5.4, 0.13 * hard, 0.16), (8.93, 0.05 * hard, 0.08)):
        if f * k < SR * 0.42:
            out += a * np.sin(2 * np.pi * f * k * t + s.rng.uniform(0, 6.28)) * np.exp(-t / (dur * 0.28 * d))
    return out * env(len(t), 0.003, 0.3) * 0.22


def pluck(s, f, dur=2.2, bright=0.5):
    """Karplus-Strong string (oud-like), one comb filter."""
    n = int(dur * SR)
    period = SR / f - 0.5
    p = int(period)
    frac = period - p
    x = np.zeros(n)
    burst = s.rng.uniform(-1, 1, p + 2)
    burst = lp(burst, 900 + 6000 * bright, 1)
    x[:len(burst)] = burst - burst.mean()
    g = 0.996 ** (220 / max(110, f))
    a = np.zeros(p + 3)
    a[0] = 1
    a[p] -= g * 0.5 * (1 - frac)
    a[p + 1] -= g * 0.5 * (1 - frac) + g * 0.5 * frac
    a[p + 2] -= g * 0.5 * frac
    y = lfilter([1.0], a, x)
    y = y / (np.max(np.abs(y)) + 1e-9)
    return hp(y, 60) * env(n, 0.002, 0.25) * 0.3


def flute(s, f, dur, a=0.18, r=0.4):
    """Reed flute: near-sine plus breath, late vibrato, a scoop into the note."""
    t = tt(dur)
    vib = np.clip((t - 0.35) / 0.6, 0, 1) * 0.011
    scoop = 1 - 0.035 * np.exp(-t / 0.07)
    ph = 2 * np.pi * np.cumsum(f * scoop * (1 + vib * np.sin(2 * np.pi * 5.1 * t))) / SR
    out = np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.09 * np.sin(3 * ph)
    breath = bp(s.rng.uniform(-1, 1, len(t)), f * 1.5, min(9000, f * 4)) * 0.22
    return (out + breath) * env(len(t), a, r) * 0.17


def choir(s, f, dur, a=1.5, r=2.0):
    """Wordless 'ah': saw voices through two vowel formants."""
    t = tt(dur)
    ks = range(1, 30)
    src = sum(additive(f * (1 + s.rng.uniform(-0.006, 0.006)), t, ks, [1 / k for k in ks],
                       s.rng.uniform(0, 6.28), vib=16, vibrate=s.rng.uniform(4.0, 5.5)) for _ in range(4))
    out = bp(src, 520, 820) + 0.6 * bp(src, 960, 1300) + 0.25 * lp(src, 350)
    return out * env(len(t), a, r) * 0.11


def drum(s, f=62, dur=0.9, snap=0.35):
    """Big skin drum: falling sine body and a short noise slap."""
    t = tt(dur)
    ph = 2 * np.pi * np.cumsum(f * (1 + 1.4 * np.exp(-t / 0.03))) / SR
    body = np.sin(ph) * np.exp(-t / (dur * 0.28))
    body += 0.35 * np.sin(1.58 * ph) * np.exp(-t / (dur * 0.12))
    slap = lp(s.rng.uniform(-1, 1, len(t)), 2400) * np.exp(-t / 0.018) * snap
    return (body + slap) * env(len(t), 0.002, 0.1) * 0.5


def hand(s, f=170, dur=0.3, tone=0.7):
    """Frame drum / hand drum."""
    t = tt(dur)
    body = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.07) * tone
    skin = bp(s.rng.uniform(-1, 1, len(t)), f * 3, f * 14) * np.exp(-t / 0.035)
    return (body + skin * 0.7) * env(len(t), 0.001, 0.05) * 0.3


def shaker(s, dur=0.11, f=6500):
    t = tt(dur)
    return hp(s.rng.uniform(-1, 1, len(t)), f) * np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2 * 0.09


def clang(s, f=420, dur=1.2):
    """Struck iron."""
    t = tt(dur)
    out = sum(np.sin(2 * np.pi * f * k * t + s.rng.uniform(0, 6.28)) * np.exp(-t / (0.35 / (1 + 0.4 * i)))
              for i, k in enumerate((1.0, 1.51, 2.37, 3.11, 4.63, 6.2)))
    return out * env(len(t), 0.001, 0.2) * 0.07


def swell(s, dur, lo, hi, peak_at=0.6):
    """Wind gust / riser of filtered noise."""
    t = tt(dur)
    x = bp(s.rng.uniform(-1, 1, len(t)), lo, hi)
    u = t / dur
    e = np.where(u < peak_at, (u / peak_at) ** 2, np.clip((1 - u) / (1 - peak_at), 0, 1) ** 2)
    return x * e * 0.25


# ------------------------------------------------------------------- the cues
def chord(s, at, notes, dur, gain=0.55, bright=1.4, send=0.5, inst=pad, **kw):
    for i, n in enumerate(notes):
        pan = (-0.6, 0.55, -0.2, 0.3, 0.0)[i % 5]
        if inst is pad:
            s.add(pad(s, hz(n), dur, bright, **kw), at, gain, pan, send)
        else:
            s.add(inst(s, hz(n), dur, **kw), at, gain, pan, send)


def line(s, notes, inst, gain, pan=0.0, send=0.55, **kw):
    """notes: (start seconds, name, duration)."""
    for at, n, d in notes:
        s.add(inst(s, hz(n), d, **kw), at, gain, pan, send)


def title():
    """The Drift theme: D dorian, unhurried. Bells state the motif twice."""
    s = Song(48, seed=11)
    for i, ch in enumerate((["D3", "A3", "F4"], ["C3", "G3", "E4"], ["Bb2", "F3", "D4"], ["C3", "G3", "D4"]) ):
        chord(s, i * 12, ch, 14.5, 0.55)
        s.add(pad(s, hz(("D2", "C2", "Bb1", "C2")[i]), 14.5, 0.6), i * 12, 0.5, 0, 0.2)
    motif = [(1.0, "A4", 4), (3.0, "D5", 4), (4.5, "E5", 3), (6.0, "F5", 5),
             (13.0, "G4", 4), (15.0, "C5", 4), (16.5, "D5", 3), (18.0, "E5", 5),
             (25.0, "A4", 4), (27.0, "D5", 4), (28.5, "F5", 3), (30.0, "A5", 5),
             (37.0, "G5", 4), (39.0, "E5", 4), (41.0, "D5", 5)]
    line(s, motif, bell, 0.75, 0.15, 0.8)
    line(s, [(6.0, "A3", 6), (18.0, "G3", 6), (30.0, "D4", 6), (42.0, "E4", 5.5)],
         strings, 0.55, -0.3, 0.6, a=2.0, r=2.5)
    s.add(swell(s, 9, 300, 1400), 20, 0.4, -0.5, 0.5)
    s.add(swell(s, 9, 500, 2200), 43, 0.3, 0.5, 0.5)
    return s


def cold_a():
    """Open snow: held fifths, far bells, long gaps."""
    s = Song(48, seed=21)
    for i, ch in enumerate((["D3", "A3", "E4"], ["Bb2", "F3", "C4"], ["G2", "D3", "A3"], ["A2", "E3", "B3"])):
        chord(s, i * 12, ch, 15.0, 0.6, 1.1)
    line(s, [(2, "E5", 5), (5.5, "A5", 4), (14, "D5", 5), (16, "F5", 4), (17.5, "C5", 5),
             (27, "B4", 5), (30, "D5", 5), (39, "E5", 4), (40.5, "C#5", 4), (42, "A4", 5)],
         bell, 0.6, 0.35, 0.9, hard=0.7)
    for at, p in ((8, -0.6), (32, 0.6)):
        s.add(swell(s, 11, 350, 1100), at, 0.45, p, 0.6)
    return s


def cold_b():
    """Glass water moving under ice: a slow broken chord, warmer."""
    s = Song(48, seed=22)
    bars = (["F3", "C4", "A4", "E5"], ["G3", "D4", "B4", "D5"], ["E3", "B3", "G4", "D5"], ["D3", "A3", "F4", "C5"])
    for i, ch in enumerate(bars):
        chord(s, i * 12, ch[:3], 14.0, 0.4, 0.9)
        order = (0, 1, 2, 3, 2, 1)
        for k in range(12):
            if i % 2 == 1 and k > 8:
                break
            n = ch[order[k % 6]]
            s.add(bell(s, hz(n), 2.6, 0.35), i * 12 + 1 + k * 0.75, 0.33, np.sin(k * 1.3) * 0.6, 0.75)
    line(s, [(9, "C5", 3.5), (21, "D5", 3.5), (33, "B4", 3.5), (44, "A4", 4)], flute, 0.35, -0.2, 0.9, a=0.8, r=1.5)
    return s


def sand_a():
    """Dune road: a low drone and a plucked line in D phrygian dominant."""
    s = Song(48, seed=31)
    for at in (0, 12, 24, 36):
        chord(s, at, ["D2", "A2"], 15, 0.3, 1.0)
        s.add(pad(s, hz("D3" if at != 24 else "Eb3"), 15, 1.2), at, 0.3, 0.2, 0.5)
    phr = [(0.0, "D4"), (0.9, "Eb4"), (1.35, "F#4"), (2.25, "G4"), (3.6, "A4"), (4.95, "G4"), (5.4, "F#4"), (6.3, "D4")]
    ans = [(0.0, "A4"), (0.9, "Bb4"), (1.35, "A4"), (1.8, "G4"), (2.7, "F#4"), (4.05, "Eb4"), (5.4, "D4")]
    for at, p in ((2, phr), (14, ans), (26, phr), (38, ans)):
        for t, n in p:
            s.add(pluck(s, hz(n), 2.4, 0.45), at + t + s.rng.uniform(-0.012, 0.012), 1.3, -0.25, 0.45)
    for k in range(0, 40):
        s.add(pluck(s, hz("D3"), 1.6, 0.2), k * 1.2, 0.2 if k % 4 else 0.3, 0.45, 0.35)
    s.add(swell(s, 10, 900, 3800), 19, 0.22, 0.6, 0.5)
    s.add(swell(s, 10, 900, 3800), 43, 0.2, -0.6, 0.5)
    return s


def sand_b():
    """Heat over the flats: reed flute and a soft frame drum."""
    s = Song(48, seed=32)
    for i, ch in enumerate((["D3", "A3"], ["C3", "G3"], ["Eb3", "Bb3"], ["D3", "A3"])):
        chord(s, i * 12, ch, 14.5, 0.55, 1.1)
    line(s, [(3, "A4", 2.4), (5.3, "Bb4", 0.7), (6, "A4", 0.7), (6.7, "F#4", 3),
             (15, "G4", 2.4), (17.3, "Bb4", 1.2), (18.5, "A4", 0.6), (19, "G4", 3),
             (27, "Bb4", 2.6), (29.5, "D5", 1.4), (30.9, "C5", 0.7), (31.6, "Bb4", 3),
             (39, "A4", 1.6), (40.5, "F#4", 1.2), (41.7, "Eb4", 1.0), (42.7, "D4", 4)],
         flute, 0.8, 0.2, 0.7)
    beat = 60 / 80
    for bar in range(16):
        t0 = bar * beat * 4
        for k, (o, f, g) in enumerate(((0, 105, 0.6), (1.5, 190, 0.3), (2, 105, 0.45), (3, 190, 0.35), (3.5, 190, 0.2))):
            s.add(hand(s, f, 0.4), t0 + o * beat, g, -0.3 if f > 150 else 0.0, 0.3)
        for k in range(8):
            s.add(shaker(s), t0 + k * beat / 2, 0.35 if k % 2 else 0.18, 0.5, 0.25)
    return s


def ash_a():
    """The ash fields: low bowed drone, a distant choir, one slow toll."""
    s = Song(48, seed=41)
    for i, ch in enumerate((["D2", "A2", "D3"], ["Bb1", "F2", "D3"], ["G1", "D2", "Bb2"], ["A1", "E2", "C#3"])):
        chord(s, i * 12, ch, 15.0, 0.7, inst=strings, a=4.0, r=4.0, bright=1.1)
    line(s, [(3, "A3", 9), (15, "Bb3", 9), (27, "G3", 9), (39, "E3", 9)], choir, 0.6, 0.0, 0.85, a=3.0, r=3.5)
    for at, n in ((1, "D4"), (13, "F4"), (25, "Bb3"), (37, "A3")):
        s.add(bell(s, hz(n), 7.0, 1.0), at, 0.45, -0.4, 0.9)
    for k in range(70):   # embers
        s.add(shaker(s, 0.02 + 0.03 * s.rng.random(), 2500), s.rng.uniform(0, 48), s.rng.uniform(0.1, 0.5), s.rng.uniform(-0.9, 0.9), 0.5)
    return s


def ash_b():
    """Embers: a sparse struck-string figure over dark pads."""
    s = Song(48, seed=42)
    for i, ch in enumerate((["D3", "F3", "A3"], ["C3", "Eb3", "G3"], ["Bb2", "D3", "F3"], ["A2", "C#3", "E3"])):
        chord(s, i * 12, ch, 14.5, 0.45, 0.7)
        s.add(pad(s, hz(("D2", "C2", "Bb1", "A1")[i]), 14.5, 0.5), i * 12, 0.55, 0, 0.2)
    for at, ns in ((1.5, ("A3", "D4", "F4")), (13.5, ("G3", "C4", "Eb4")), (25.5, ("F3", "Bb3", "D4")), (37.5, ("E3", "A3", "C#4"))):
        for k, n in enumerate(ns):
            s.add(pluck(s, hz(n), 4.0, 0.15), at + k * 0.8, 0.7, -0.2 + k * 0.2, 0.7)
        s.add(pluck(s, hz(ns[1]), 3.5, 0.12), at + 5.2, 0.5, 0.2, 0.8)
    line(s, [(8, "F4", 4), (20, "Eb4", 4), (32, "D4", 4), (44, "C#4", 5)], strings, 0.5, 0.35, 0.8, a=1.8, r=2.2)
    s.add(drum(s, 44, 2.5, 0.05), 0, 0.5, 0, 0.6)
    s.add(drum(s, 44, 2.5, 0.05), 24, 0.45, 0, 0.6)
    return s


def battle(seed, bpm, roots, lead=None, heavy=0.0, lift=False, pluck_ost=False):
    """8 four-beat bars played twice: ostinato, drums, chords, optional lead."""
    beat = 60.0 / bpm
    bars = 16
    s = Song(bars * 4 * beat, seed=seed)
    shape = (0, 0, 12, 0, 7, 0, 12, 10, 0, 0, 12, 0, 7, 8, 7, 3)
    for bar in range(bars):
        t0 = bar * 4 * beat
        root = hz(roots[bar % len(roots)])
        for k in range(16):
            f = root * 2 ** (shape[k] / 12)
            g = 0.72 if k % 4 == 0 else 0.48
            if pluck_ost:
                s.add(pluck(s, f * 2, 0.7, 0.55), t0 + k * beat / 4, g * 0.85, -0.3, 0.2)
            s.add(strings(s, f, beat * 0.28, a=0.012, r=0.09, bright=2.6), t0 + k * beat / 4, g * 1.3, 0.25, 0.15)
        s.add(strings(s, root / 2, beat * 3.9, a=0.08, r=0.4, bright=1.4), t0, 0.85, 0, 0.15)
        for k in (0, 1.5, 2, 3.5) if bar % 2 == 0 else (0, 0.75, 2, 2.75, 3):
            s.add(drum(s, 58, 0.8), t0 + k * beat, 0.9 if k in (0, 2) else 0.6, 0, 0.2)
        for k in (1, 3):
            s.add(hand(s, 150, 0.35), t0 + k * beat, 0.75, -0.2, 0.25)
        for k in range(8):
            s.add(shaker(s), t0 + k * beat / 2, 0.5 if k % 2 else 0.28, 0.55, 0.15)
        if heavy > 0:
            for k in range(16):
                if k % 4 in (2, 3):
                    s.add(hand(s, 115, 0.2), t0 + k * beat / 4, 0.45 * heavy, 0.35, 0.2)
            s.add(drum(s, 40, 1.4, 0.5), t0, 0.8 * heavy, 0, 0.3)
            s.add(clang(s, 380), t0 + 2 * beat, 0.55 * heavy, -0.5, 0.35)
        if bar % 4 == 3:
            for k in range(6):
                s.add(drum(s, 72 + k * 6, 0.35), t0 + (2.5 + k * 0.25) * beat, 0.35 + k * 0.07, -0.4 + k * 0.16, 0.25)
    if lead:
        for bar, b, n, d, in lead:
            s.add(brass(s, hz(n), d * beat), (bar * 4 + b) * beat, 0.75, -0.15, 0.4)
    if lift:
        for bar in range(0, bars, 2):
            r = hz(roots[bar % len(roots)])
            for k, mult in enumerate((4, 4 * 2 ** (7 / 12))):
                s.add(choir(s, r * mult, 8 * beat, a=0.4, r=0.6), bar * 4 * beat, 0.6, -0.4 + 0.8 * k, 0.5)
    return s


def combat_a():
    lead = [(4, 0, "D4", 3), (5, 0, "F4", 3), (6, 0, "G4", 2), (6, 2, "F4", 2), (7, 0, "E4", 4),
            (12, 0, "A4", 3), (13, 0, "G4", 3), (14, 0, "F4", 2), (14, 2, "E4", 2), (15, 0, "D4", 4)]
    return battle(51, 104, ["D2", "D2", "Bb1", "C2", "D2", "D2", "F2", "A1"], lead)


def combat_b():
    lead = [(2, 0, "A3", 6), (6, 0, "C4", 6), (10, 0, "D4", 4), (11, 0, "Bb3", 4), (14, 0, "A3", 8)]
    return battle(52, 104, ["D2", "C2", "Bb1", "Bb1", "G1", "A1", "D2", "D2"], lead, pluck_ost=True)


BOSS_ROOTS = ["D2", "D2", "Eb2", "D2", "Bb1", "C2", "D2", "A1"]


def boss_a():
    lead = [(0, 0, "D3", 2), (0, 2, "A3", 2), (1, 0, "Bb3", 4), (2, 0, "G3", 3), (3, 0, "A3", 4),
            (8, 0, "F3", 2), (8, 2, "D4", 2), (9, 0, "C4", 4), (10, 0, "Bb3", 3), (11, 0, "A3", 4)]
    return battle(61, 116, BOSS_ROOTS, lead, heavy=0.7)


def boss_b():
    """Same tempo, bars and roots as boss_a so the phase change stays in step."""
    lead = [(b, o, n, d) for b, o, n, d in [
        (0, 0, "D4", 1.5), (0, 1.5, "F4", 0.5), (0, 2, "A4", 2), (1, 0, "Bb4", 4), (2, 0, "G4", 2), (2, 2, "Bb4", 2),
        (3, 0, "A4", 4), (4, 0, "F4", 4), (5, 0, "G4", 4), (6, 0, "A4", 4), (7, 0, "C#5", 4)]]
    lead += [(b + 8, o, n, d) for b, o, n, d in lead]
    return battle(62, 116, BOSS_ROOTS, lead, heavy=1.1, lift=True)


def victory():
    s = Song(9.0, loop=False, seed=71)
    for k, n in enumerate(("D4", "F#4", "A4", "D5")):
        s.add(brass(s, hz(n), 0.45 if k < 3 else 2.6), k * 0.28, 0.8, -0.3 + 0.2 * k, 0.6)
        s.add(bell(s, hz(n) * 2, 4.0), k * 0.28, 0.6, 0.3 - 0.2 * k, 0.8)
    chord(s, 0.84, ["D3", "A3", "F#4", "D4"], 7.0, 0.7, 2.0, a=0.15, r=4.0)
    s.add(drum(s, 52, 2.0), 0.84, 0.9, 0, 0.5)
    line(s, [(3.0, "F#5", 4), (4.2, "A5", 4)], bell, 0.45, 0.2, 0.9)
    return s


def death():
    s = Song(8.0, loop=False, seed=72)
    chord(s, 0, ["D2", "A2", "F3"], 7.5, 0.8, inst=strings, a=0.4, r=4.0, bright=1.0)
    line(s, [(0.2, "A4", 4), (1.4, "F4", 4), (2.6, "D4", 5)], bell, 0.65, 0.1, 0.9, hard=0.4)
    s.add(drum(s, 40, 3.0, 0.1), 0, 0.7, 0, 0.6)
    return s


def ending():
    """The theme again, in D major, opening out."""
    s = Song(56.0, loop=False, seed=73)
    seq = (["D3", "A3", "F#4"], ["G2", "D3", "B3"], ["B2", "F#3", "D4"], ["A2", "E3", "C#4"], ["D3", "A3", "F#4"])
    for i, ch in enumerate(seq):
        d = 14 if i < 4 else 12
        chord(s, i * 11, ch, d, 0.6, 1.6)
        s.add(pad(s, hz(ch[0]) / 2, d, 0.6), i * 11, 0.5, 0, 0.2)
        if i >= 2:
            chord(s, i * 11, [ch[1], ch[2]], d, 0.45, inst=choir, a=3.0, r=4.0)
    line(s, [(1, "A4", 4), (3, "D5", 4), (4.5, "E5", 3), (6, "F#5", 5), (12, "G4", 4), (14, "B4", 4),
             (15.5, "D5", 3), (17, "E5", 5), (23, "B4", 4), (25, "D5", 4), (26.5, "F#5", 3), (28, "A5", 5),
             (34, "A4", 4), (36, "C#5", 4), (37.5, "E5", 4), (45, "D5", 5), (46.5, "F#5", 5), (48, "A5", 6), (49.5, "D6", 6)],
         bell, 0.7, 0.15, 0.85)
    line(s, [(12, "D4", 9), (23, "F#4", 9), (34, "E4", 9), (45, "F#4", 10)], strings, 0.8, -0.3, 0.6, a=2.5, r=3.0)
    return s


CUES = {f.__name__: f for f in (title, cold_a, cold_b, sand_a, sand_b, ash_a, ash_b,
                                 combat_a, combat_b, boss_a, boss_b, victory, death, ending)}
# integrated loudness targets (LUFS): beds -18, stings and fights a touch up
LOUD = {"combat_a": -17.0, "combat_b": -17.0, "boss_a": -16.5, "boss_b": -16.0,
        "victory": -17.0, "death": -19.0}


# ------------------------------------------------------------------- mastering
def reverb_ir(seconds=3.2, seed=5):
    rng = np.random.default_rng(seed)
    t = tt(seconds)
    ir = []
    for _ in range(2):
        x = rng.uniform(-1, 1, len(t))
        x = lp(x, 5200) * np.exp(-t / (seconds / 5.5))
        x[:int(0.018 * SR)] = 0
        x = hp(x, 180)
        ir.append(x / np.sqrt(np.sum(x * x)))
    return ir


def render(s):
    ir = reverb_ir()
    out = np.empty((2, s.n))
    for c in range(2):
        if s.loop:   # circular convolution: the tail of the end rings over the start
            size = s.n
            wet = np.fft.irfft(np.fft.rfft(s.wet[c], size) * np.fft.rfft(ir[c], size), size)
        else:
            size = s.n + len(ir[c])
            wet = np.fft.irfft(np.fft.rfft(s.wet[c], size) * np.fft.rfft(ir[c], size), size)[:s.n]
        out[c] = s.dry[c] + wet * 0.55
    # rumble and DC out, lows eased and air lifted so small speakers carry the
    # tune; on a loop, filter three periods and keep the middle
    for c in range(2):
        x = np.tile(out[c], 3) if s.loop else out[c]
        x = hp(x, 38)
        x = x - 0.38 * lp(x, 170, 1)
        x = x + 0.9 * hp(x, 1800, 1)
        out[c] = x[s.n:2 * s.n] if s.loop else x
    if not s.loop:
        fade = int(1.5 * SR)
        out[:, -fade:] *= np.linspace(1, 0, fade) ** 2
    out /= np.max(np.abs(out)) + 1e-9
    return out


def write_wav(path, x):
    d = (np.clip(x, -1, 1) * 32767).astype("<i2").T.copy(order="C")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(d.tobytes())


def loudness(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    tail = r[r.rfind("Summary:"):]
    i = float(tail.split("I:")[1].split("LUFS")[0])
    peak = float(tail.split("Peak:")[1].split("dBFS")[0])
    return i, peak


def master(x, target):
    """Gain to the target loudness; soft-limit anything above -2 dBFS."""
    tmp = os.path.join(tempfile.gettempdir(), "dw_score_tmp.wav")
    ceil = 10 ** (-2.0 / 20)
    g = 0.5
    y = x * g
    for _ in range(4):
        write_wav(tmp, y)
        i, _p = loudness(tmp)
        if abs(i - target) < 0.25:
            break
        g *= 10 ** ((target - i) / 20)
        y = x * g
        knee = ceil * 0.7
        a = np.abs(y)
        over = a > knee
        y[over] = np.sign(y[over]) * (knee + (ceil - knee) * np.tanh((a[over] - knee) / (ceil - knee)))
    os.remove(tmp)
    return y


# [M9 PEOPLE] A battle loop drops its drums at the end and hits hard on bar one:
# played round, that was a 4 to 6 dB lurch every half minute. (tail dB, head dB)
SEAM = {"boss_a": (1.4, -0.6), "boss_b": (1.8, -0.9)}


def even_seam(x, tail, head, ramp=0.9, settle=0.8):
    """Lift the last seconds of a loop and ease its first ones. The step falls
    on the downbeat itself, where nobody can hear it."""
    n = x.shape[1]
    db = np.zeros(n)
    a, b = int(ramp * SR), int(settle * SR)
    db[-a:] = tail * np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    db[:b] = head * np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return x * 10 ** (db / 20)


def trim_tail(x, floor=-46.0):
    """End a one-shot where the ear loses it, not a second later."""
    w = int(0.05 * SR)
    p = np.array([np.sqrt(np.mean(x[:, i:i + w] ** 2)) for i in range(0, x.shape[1] - w, w)])
    last = int(np.nonzero(p > 10 ** (floor / 20))[0][-1] + 1) * w
    x = x[:, :last].copy()
    f = int(0.25 * SR)
    x[:, -f:] *= np.linspace(1, 0, f)
    return x


def main(names):
    os.makedirs(OUT, exist_ok=True)
    for name in names or list(CUES):
        s = CUES[name]()
        x = master(render(s), LOUD.get(name, -18.0))
        if name in SEAM:
            x = even_seam(x, *SEAM[name])
        if not s.loop:
            x = trim_tail(x)
        if s.loop:
            p = int(PAD * SR)
            x = np.concatenate([x[:, -p:], x, x[:, :p]], axis=1)
        tmp = os.path.join(tempfile.gettempdir(), "dw_score_%s.wav" % name)
        write_wav(tmp, x)
        dst = os.path.join(OUT, name + ".mp3")
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", tmp, "-c:a", "libmp3lame",
                        "-b:a", "96k", "-map_metadata", "-1", dst], check=True)
        os.remove(tmp)
        i, p = loudness(dst)
        print("%-9s len=%.6f loop=%d I=%.1f LUFS peak=%.1f dBFS %d bytes"
              % (name, (s.n if s.loop else x.shape[1]) / SR, s.loop, i, p, os.path.getsize(dst)), flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
