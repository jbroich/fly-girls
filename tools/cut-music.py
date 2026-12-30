"""Cuts a piece of music so that it starts on a bar and its loop closes without a seam. Needs numpy and ffmpeg.

python3 tools/cut-music.py <recording> <target.mp3> <bar 0 in seconds> <beats per minute> <first bar> <loop start> <loop end>

The bars of the current pieces, counted in the original recordings:
  main    0.327  134.001  0  4 36
  race   -0.011  134.272  4  8 48
  finale  0.211  136.126  6 10 44
In the game, src/client/conductor.ts counts from the first bar that is left.
"""

import subprocess
import sys

import numpy as np

RATE = 48_000
# The change between both ends is over just before the attack of the bar.
CHANGE = int(0.025 * RATE)
BEFORE_ATTACK = int(0.004 * RATE)
# What follows after the start of the loop also follows after its end, see JUMP_DELAY in src/client/music.ts.
TAIL = int(0.4 * RATE)
VOLUME = 0.89


def cut(recording, target, bar_zero, beats_per_minute, first_bar, loop_start, loop_end):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", recording, "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-"], capture_output=True, check=True).stdout
    samples = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
    first, start, end = (round((bar_zero + bar * 240 / beats_per_minute) * RATE) for bar in (first_bar, loop_start, loop_end))

    piece = np.concatenate([samples[first:end], np.zeros((TAIL, 2))])
    change_ends = end - first - BEFORE_ATTACK
    piece[change_ends:] = samples[start - BEFORE_ATTACK : start + TAIL]
    angle = np.linspace(0, np.pi / 2, CHANGE)[:, None]
    leaving = samples[end - BEFORE_ATTACK - CHANGE : end - BEFORE_ATTACK]
    coming = samples[start - BEFORE_ATTACK - CHANGE : start - BEFORE_ATTACK]
    piece[change_ends - CHANGE : change_ends] = leaving * np.cos(angle) + coming * np.sin(angle)
    piece[:480] *= np.linspace(0, 1, 480)[:, None]
    piece[-4800:] *= np.linspace(1, 0, 4800)[:, None]

    encode = ["-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "4", "-id3v2_version", "0", "-fflags", "+bitexact", target]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", *encode], input=(piece * VOLUME).astype(np.float32).tobytes(), check=True)


if __name__ == "__main__":
    cut(sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), *map(int, sys.argv[5:8]))
