#!/usr/bin/env python3
"""Chiptune loop from a text score: square, triangle, saw and noise tracks mixed to a WAV (or OGG with ffmpeg).

Usage: music.py <score.json> <out.wav|out.ogg>

Score (JSON):
  {
    "tempo": 120, "beats_per_bar": 4, "bars": 2, "seed": 1,
    "tracks": [
      {"wave": "square", "duty": 0.25, "volume": 0.3, "notes": [["C4", 1], ["E4", 1], ["G4", 2], ["R", 4]]},
      {"wave": "triangle", "volume": 0.4, "notes": [["C2", 4], ["G2", 4]]},
      {"wave": "noise", "volume": 0.1, "notes": [["C4", 0.25], ["R", 0.75], ["C4", 0.25], ["R", 0.75], ["R", 6]]}
    ]
  }
A note is [name, beats]: name is a letter A-G, optional # or b, an octave (C4, F#3, Bb2), or R for a rest. Every track
must add up to bars * beats_per_bar beats, so the loop closes exactly; each note fades in and out in a few ms, so no
note is cut at the loop point. Same score and seed give the same bytes.
"""
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

RATE = 44100
FADE = 0.005
NOTE = re.compile(r"^([A-G])([#b]?)(-?\d)$")
SEMITONE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


class ScoreError(Exception):
    pass


def frequency(name):
    match = NOTE.match(name)
    if not match:
        raise ScoreError(f"'{name}' is not a note (A-G, # or b, octave: C4, F#3) or R")
    letter, accidental, octave = match.groups()
    midi = 12 * (int(octave) + 1) + SEMITONE[letter] + {"#": 1, "b": -1, "": 0}[accidental]
    return 440.0 * 2 ** ((midi - 69) / 12)


def oscillator(wave_name, freq, count, duty, rng):
    phase = (freq * np.arange(count) / RATE) % 1.0
    if wave_name == "square":
        return np.where(phase < duty, 1.0, -1.0)
    if wave_name == "triangle":
        return 4.0 * np.abs(phase - 0.5) - 1.0
    if wave_name == "saw":
        return 2.0 * phase - 1.0
    return rng.uniform(-1.0, 1.0, count)


def render_track(track, index, total_beats, beat_samples, length, rng):
    wave_name = track.get("wave")
    if wave_name not in ("square", "triangle", "saw", "noise"):
        raise ScoreError(f"track {index}: wave must be square, triangle, saw or noise")
    duty = track.get("duty", 0.5)
    volume = track.get("volume", 0.3)
    notes = track.get("notes", [])
    for note in notes:
        if not (isinstance(note, list) and len(note) == 2 and isinstance(note[0], str) and isinstance(note[1], (int, float)) and not isinstance(note[1], bool)):
            raise ScoreError(f"track {index}: note {note!r} must be [name, beats]")
    total = sum(note[1] for note in notes)
    if abs(total - total_beats) > 1e-9:
        raise ScoreError(f"track {index} has {total} beats, the loop is {total_beats}")
    out = np.zeros(length)
    beats = 0.0
    for name, length_beats in notes:
        if length_beats <= 0:
            raise ScoreError(f"track {index}: note {name} has {length_beats} beats")
        start, end = round(beats * beat_samples), round((beats + length_beats) * beat_samples)
        beats += length_beats
        if name == "R":
            continue
        count = end - start
        fade = min(int(FADE * RATE), count // 2)
        envelope = np.ones(count)
        envelope[:fade] = np.linspace(0, 1, fade, endpoint=False)
        envelope[count - fade :] = np.linspace(1, 0, fade, endpoint=False)
        out[start:end] += oscillator(wave_name, frequency(name), count, duty, rng) * envelope * volume
    return out


def render(score):
    """Returns the mixed loop as float samples in [-0.9, 0.9]; raises ScoreError for a bad score."""
    try:
        tempo, per_bar, bars = score["tempo"], score["beats_per_bar"], score["bars"]
        tracks = score["tracks"]
    except (KeyError, TypeError):
        raise ScoreError('the score needs "tempo", "beats_per_bar", "bars" and "tracks"')
    if not tracks or tempo <= 0 or per_bar <= 0 or bars <= 0:
        raise ScoreError("tempo, beats_per_bar, bars and tracks must be positive and non-empty")
    total_beats = bars * per_bar
    beat_samples = RATE * 60.0 / tempo
    length = round(total_beats * beat_samples)
    rng = np.random.default_rng(score.get("seed", 1))
    mix = sum((render_track(t, i, total_beats, beat_samples, length, rng) for i, t in enumerate(tracks)), np.zeros(length))
    peak = float(np.max(np.abs(mix)))
    return mix * (0.9 / peak) if peak > 0.9 else mix


def write(samples, out):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    wav = out if out.suffix == ".wav" else out.with_suffix(".tmp.wav")
    with wave.open(str(wav), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes((samples * 32767).astype("<i2").tobytes())
    if wav != out:
        run = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libvorbis", str(out)], capture_output=True, text=True)
        wav.unlink()
        if run.returncode != 0:
            raise ScoreError(f"ffmpeg failed: {run.stderr}")


def main(argv):
    if len(argv) != 2 or Path(argv[1]).suffix not in (".wav", ".ogg"):
        print("usage: music.py <score.json> <out.wav|out.ogg>", file=sys.stderr)
        return 1
    try:
        samples = render(json.loads(Path(argv[0]).read_text()))
        write(samples, argv[1])
    except (ScoreError, OSError, json.JSONDecodeError, ValueError) as error:
        print(f"music: {error}", file=sys.stderr)
        return 1
    print(f"{argv[1]}: {len(samples) / RATE:.2f} s loop")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
