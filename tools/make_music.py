#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Render the game's music loops with JungleKit and write them with their beat maps.

    python3 tools/make_music.py [--junglekit ../JungleKit] [--only bakery,garden] [--out public/music]

For every track of ``TRACKS`` this writes ``<track>.ogg`` (Opus, 48 kHz) and ``<track>.json`` (the beat
map; the fields are described in docs/MUSIC.md). Needs Python with NumPy, and ffmpeg with libopus.
JungleKit itself is only read. Its sound cache goes to a temporary folder unless XDG_CACHE_HOME is set.

How a loop is made: the set starts ``lead`` bars before the loop, so that reverbs, held chords and the
loudness ride have settled when it begins. The loop is cut on exact bar lines inside the first record of
the set. Its last beat is cross-faded into the beat that leads into the loop's first bar, so jumping from
the end to the start plays audio that was continuous in the first place. The file then carries a little
of the loop's end before it and of its start after it: whatever padding an encoder adds, both loop
points sit inside the same periodic signal.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import dataclasses
import json
import math
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import wave

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
SR = 48000
STEPS = 4                      # beat map steps per beat (sixteenth notes)
GUARD = SR // 4                # periodic audio before and after the loop, in samples
LUFS = -16.0                   # integrated loudness of every loop
TRUE_PEAK = -1.0               # dBTP, never exceeded
BITRATE = "120k"


@dataclasses.dataclass(frozen=True)
class Pick:
    """Where a loop comes from: a JungleKit set and the bars of its first record."""
    genre: str
    variant: int               # 0 focus, 1 cruise, 2 rave
    bpm: float                 # held tempo
    seed: int
    first: int                 # bar of the record on which the loop starts
    bars: int
    lead: int = 16             # bars rendered before it
    volumes: dict = dataclasses.field(default_factory=dict)      # JungleKit faders, 0.8 = as composed


TRACKS: dict[str, Pick] = {
    # Rhodes, strings and a flute; the drums a step back, because people read menus over it
    "title": Pick("liquid", 1, 170.0, 5456, first=40, bars=80, lead=8,
                  volumes={"breaks": 0.74, "kick": 0.76, "pad": 0.83}),
    # a marimba tune over a rolling two-step
    "bakery": Pick("liquid", 1, 174.0, 5178, first=48, bars=72),
    # chopped breaks under crystal bells
    "arcade": Pick("jungle", 2, 170.0, 6330, first=64, bars=72),
    # bells and an ocarina in a forest
    "garden": Pick("atmospheric", 1, 164.0, 5465, first=88, bars=64),
    # vibraphone and Rhodes, half of it in half time, soft drums
    "cozy": Pick("liquid", 0, 160.0, 3793, first=80, bars=64, volumes={"breaks": 0.72, "kick": 0.72, "lead": 0.84}),
}

# Semitones of the pentatonic scale that is safe over every chord of a key, by mode
MAJOR, MINOR = [0, 2, 4, 7, 9], [0, 3, 5, 7, 10]
PENTATONIC = {"major": MAJOR, "lydian": MAJOR, "mixolydian": MAJOR, "minor": MINOR, "dorian": MINOR, "phrygian": MINOR}
NOTES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B")
# Sample packs of JungleKit by a mark in the recipe of a sound that uses them
PACKS = ("vkit", "sung", "lines", "dubcuts", "worldperc", "wurli")


@dataclasses.dataclass
class Render:
    audio: np.ndarray          # (2, n) float32, from the first bar of the lead-in
    telemetry: list
    latency: int               # samples by which the master chain delays the audio
    packs: list[str]           # sample packs heard inside the loop

    def bar(self, pick: Pick, b: float) -> int:
        """Sample on which bar ``b`` of the loop starts."""
        return int(round((pick.lead + b) * 240.0 / pick.bpm * SR)) + self.latency


def render(pick: Pick, workers: int | None = None) -> Render:
    from junglekit.audio.engine import BLOCK, JungleEngine, default_workers

    engine = JungleEngine(genre=pick.genre, variant=pick.variant, bpm=pick.bpm, seed=pick.seed, master=1.0,
                          volumes=pick.volumes or None, start=pick.first - pick.lead,
                          workers=workers or default_workers())
    # The composer names the recipe of every sound it plays: note which recordings the loop is made of
    used: set[str] = set()
    plan_bar = engine.composer.plan

    def plan():
        out = plan_bar()
        if pick.lead <= out.bar < pick.lead + pick.bars:
            for ev in out.events:
                args = getattr(ev.src, "args", "")
                used.update(pack for pack in PACKS if pack in args)
        return out

    engine.composer.plan = plan
    seconds = (pick.lead + pick.bars + 1) * 240.0 / pick.bpm
    chunks, telemetry = [], []
    try:
        for _ in range(math.ceil(seconds * SR / BLOCK)):
            block, tel = engine.render_block()
            chunks.append(block.astype(np.float32))
            telemetry.append(tel)
        latency = int(engine.desk.latency)
    finally:
        engine.close()
    return Render(np.concatenate(chunks, axis=1), telemetry, latency, sorted(used))


def cut_loop(r: Render, pick: Pick) -> np.ndarray:
    """The loop, its last beat cross-faded into the beat before its first bar."""
    a, e = r.bar(pick, 0), r.bar(pick, pick.bars)
    loop = r.audio[:, a:e].copy()
    n = int(round(60.0 / pick.bpm * SR))
    out, into = loop[:, -n:].astype(np.float64), r.audio[:, a - n:a].astype(np.float64)
    # Two bars of one record are partly alike. Weigh the fade by how much, so that the level holds in between
    power = math.sqrt(float((out * out).sum() * (into * into).sum())) or 1.0
    like = max(0.0, float((out * into).sum()) / power)
    x = 0.5 - 0.5 * np.cos(np.pi * (np.arange(n) + 0.5) / n)
    norm = np.sqrt((1 - x) ** 2 + x ** 2 + 2 * like * x * (1 - x))
    loop[:, -n:] = (out * (1 - x) + into * x) / norm
    return loop


# ------------------------------------------------------------------------------------------ files

def write_wav(path: pathlib.Path, x: np.ndarray) -> None:
    """24-bit WAV, so that nothing is lost between the render and the encoder."""
    v = np.clip(np.round(x.T.astype(np.float64) * 8388607.0), -8388608, 8388607).astype("<i4")
    with wave.open(str(path), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(3)
        f.setframerate(SR)
        f.writeframes(v.reshape(-1, 1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes())


def ffmpeg(*args: str, stdin: bytes | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-y", *args], input=stdin, capture_output=True, check=True)


def decode(path: pathlib.Path) -> np.ndarray:
    raw = ffmpeg("-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-").stdout
    return np.frombuffer(raw, dtype="<f4").reshape(-1, 2).T


def loudness(path: pathlib.Path) -> tuple[float, float]:
    """(integrated LUFS, true peak in dBTP) of a file."""
    log = ffmpeg("-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-").stderr.decode()
    tail = log[log.rindex("Summary:"):]
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", tail)[1]), float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", tail)[1])


def shift(ref: np.ndarray, got: np.ndarray, reach: int = 2048) -> int:
    """By how many samples ``got`` lags behind ``ref`` (best match within ``reach``)."""
    a, b = ref.mean(axis=0), got.mean(axis=0)
    n = min(len(a), len(b), 10 * SR)
    size = 1 << (2 * n - 1).bit_length()
    c = np.fft.irfft(np.conj(np.fft.rfft(a[:n], size)) * np.fft.rfft(b[:n], size), size)
    lags = np.concatenate([np.arange(0, reach), np.arange(-reach, 0)])
    return int(lags[np.argmax(c[lags])])


def seam(loop: np.ndarray, bars: int) -> tuple[float, float, float, float]:
    """How the step from the loop's end to its start compares with the bar lines inside it.

    (level step in dB at the seam, share of the loop's bar lines with a larger one, the same two for the
    spectrum: mean difference in dB over third octaves), each between the beat before and the beat after."""
    n = loop.shape[1]
    beat = n // (bars * 4)
    edges = 50.0 * 2.0 ** (np.arange(25) / 3.0)
    f = np.fft.rfftfreq(beat, 1.0 / SR)

    def bands(at: int) -> np.ndarray:
        x = loop[:, np.arange(at, at + beat) % n] * np.hanning(beat)
        p = (np.abs(np.fft.rfft(x, axis=1)) ** 2).sum(axis=0)
        return 10.0 * np.log10(np.array([p[(f >= lo) & (f < hi)].sum() for lo, hi in zip(edges, edges[1:])]) + 1e-9)

    level, colour = [], []
    for b in range(bars):
        at = round(b * n / bars)
        before, after = bands(at - beat), bands(at)
        level.append(abs(10.0 * math.log10((10 ** (after / 10)).sum() / (10 ** (before / 10)).sum())))
        colour.append(float(np.abs(after - before).mean()))
    return (level[0], float(np.mean(np.array(level) > level[0])),
            colour[0], float(np.mean(np.array(colour) > colour[0])))


# --------------------------------------------------------------------------------------- beat map

def ranges(bars: list[bool]) -> list[list[int]]:
    """[[first, end), ...] of the bars that are true."""
    out: list[list[int]] = []
    for i, on in enumerate(bars):
        if on and out and out[-1][1] == i:
            out[-1][1] = i + 1
        elif on:
            out.append([i, i + 1])
    return out


def beat_map(r: Render, pick: Pick) -> dict:
    """Drum hits per sixteenth (one hex digit each, 0 = none), energy per beat (0..100) and the form."""
    from junglekit.audio.engine import BLOCK

    beat = 60.0 / pick.bpm * SR
    steps = pick.bars * 4 * STEPS
    start = pick.lead * 4 * beat                       # telemetry runs ahead of the audio by the latency
    mid = (np.arange(len(r.telemetry)) + 0.5) * BLOCK - start
    step = np.round(mid / (beat / STEPS)).astype(int)
    rows = {}
    for name in ("kick", "snare", "hat"):
        env = np.array([getattr(t, f"{name}_env") for t in r.telemetry])
        rise = np.diff(env, prepend=env[0])
        level = np.zeros(steps)
        for i in np.flatnonzero((rise > 0.05) & (step >= 0) & (step < steps)):
            level[step[i]] = max(level[step[i]], env[i])
        rows[name] = "".join(f"{int(round(15 * min(1.0, v))):x}" for v in level)
    energy = np.array([t.energy for t in r.telemetry])
    at = np.floor(mid / beat).astype(int)
    per_beat = [int(round(100 * float(energy[at == b].mean()))) for b in range(pick.bars * 4)]
    middle = [r.telemetry[int((start + (b + 0.5) * 4 * beat) / BLOCK)] for b in range(pick.bars)]
    sections: list[dict] = []
    for b, t in enumerate(middle):
        if not sections or sections[-1]["name"] != t.section:
            sections.append({"name": t.section, "bar": b})
    return {**rows, "energy": per_beat, "drops": ranges([t.is_drop for t in middle]),
            "breakdowns": ranges([t.is_breakdown for t in middle]), "sections": sections}


# ------------------------------------------------------------------------------------------ build

def build(name: str, out: pathlib.Path, workers: int | None = None) -> str:
    from junglekit.audio.engine import BLOCK

    pick = TRACKS[name]
    r = render(pick, workers)
    a, e = r.bar(pick, 0), r.bar(pick, pick.bars)
    inside = r.telemetry[a // BLOCK:e // BLOCK]
    if any(t.track_index or t.mix_title for t in inside):
        raise SystemExit(f"{name}: another record is in the mix between the loop points")
    loop = cut_loop(r, pick)
    n = loop.shape[1]
    tel = inside[len(inside) // 2]
    key, mode = tel.key_name.rsplit(" ", 1)
    with tempfile.TemporaryDirectory() as tmp:
        work = pathlib.Path(tmp)
        # Loudness is measured on two rounds, so that the seam counts as the listener hears it
        write_wav(work / "loop.wav", np.concatenate([loop, loop], axis=1))
        lufs, peak = loudness(work / "loop.wav")
        gain = min(LUFS - lufs, TRUE_PEAK - 0.5 - peak)
        loop *= 10.0 ** (gain / 20.0)
        full = np.concatenate([loop[:, -GUARD:], loop, loop[:, :GUARD]], axis=1)
        write_wav(work / "full.wav", full)
        ogg = out / f"{name}.ogg"
        ffmpeg("-loglevel", "error", "-i", str(work / "full.wav"), "-c:a", "libopus", "-b:a", BITRATE, "-vbr", "on",
               "-map_metadata", "-1", "-metadata", f"title={tel.track_title}", "-metadata", "artist=JungleKit",
               "-metadata", "album=Chibi Pac-Party", str(ogg))
        got = decode(ogg)
        lag = shift(full, got)
        lufs, peak = loudness(ogg)
    first = GUARD + lag
    if first < 0 or got.shape[1] < first + n:
        raise SystemExit(f"{name}: the decoded file is too short for its loop points")
    step, larger, colour, larger_colour = seam(got[:, first:first + n], pick.bars)
    data = {
        "track": name, "title": tel.track_title, "key": tel.key_name, "bpm": pick.bpm, "bars": pick.bars,
        "loopStart": round(first / SR, 7), "loopEnd": round((first + n) / SR, 7),
        "scale": {"root": NOTES.index(key), "mode": mode, "notes": PENTATONIC[mode]},
        "stepsPerBeat": STEPS, **beat_map(r, pick),
        "source": {"style": pick.genre, "mood": ("focus", "cruise", "rave")[pick.variant], "seed": pick.seed,
                   "bar": pick.first, "lufs": lufs, "truePeak": peak, "samplePacks": r.packs},
    }
    (out / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    return (f"{name:7s} {tel.track_title}, {tel.key_name}, {pick.bpm:g} BPM, {pick.bars} bars, {n / SR:.1f} s, "
            f"{ogg.stat().st_size / 1e6:.2f} MB, {lufs} LUFS, {peak} dBTP, codec shift {lag} samples, packs {r.packs}\n"
            f"        seam: level step {step:.1f} dB ({larger:.0%} of the bar lines have a larger one), "
            f"spectrum {colour:.1f} dB ({larger_colour:.0%})")


def main() -> None:
    ap = argparse.ArgumentParser(description="Render the music loops and beat maps with JungleKit.")
    ap.add_argument("--junglekit", default=str(ROOT.parent / "JungleKit"), help="folder of the JungleKit checkout")
    ap.add_argument("--out", default=str(ROOT / "public" / "music"))
    ap.add_argument("--only", default=",".join(TRACKS), help="comma separated track names")
    ap.add_argument("--one", help=argparse.SUPPRESS)            # one track in this process
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    if a.one:
        sys.path.insert(0, a.junglekit)
        print(build(a.one, out))
        return
    names = [n.strip() for n in a.only.split(",") if n.strip()]
    unknown = [n for n in names if n not in TRACKS]
    if unknown:
        ap.error(f"unknown track: {', '.join(unknown)} (there are {', '.join(TRACKS)})")
    with tempfile.TemporaryDirectory() as cache, concurrent.futures.ThreadPoolExecutor(5) as pool:
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "XDG_CACHE_HOME": os.environ.get("XDG_CACHE_HOME", cache)}
        jobs = [pool.submit(subprocess.run, [sys.executable, __file__, "--junglekit", a.junglekit, "--out", a.out, "--one", n],
                            env=env, text=True, capture_output=True) for n in names]
        failed = False
        for name, job in zip(names, jobs):
            p = job.result()
            failed |= p.returncode != 0
            print(p.stdout.strip() if p.returncode == 0 else f"{name}: failed\n{p.stderr}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
