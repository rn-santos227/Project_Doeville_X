"""Read PCM WAV and stage mono PCM for Doeville's 48 kHz audio mixer."""

from array import array
from contextlib import contextmanager
import struct
import sys
import wave


SAMPLE_RATE = 48000
MAX_EFFECT_SECONDS = 5
BLOCK_FRAMES = 4096


@contextmanager
def open_wave(source, kind):
  try:
    with wave.open(source, "rb") as audio:
      rate, frames = audio.getframerate(), audio.getnframes()
      if audio.getsampwidth() != 2 or audio.getnchannels() not in (1, 2) or not 8000 <= rate <= 96000:
        raise ValueError("Expected a 16-bit mono or stereo PCM WAV at 8–96 kHz")
      if not frames or (kind == "sound" and frames > MAX_EFFECT_SECONDS * rate):
        raise ValueError("Expected a nonempty WAV; sound effects may be up to five seconds")
      output_frames = max(1, (frames * SAMPLE_RATE + rate // 2) // rate)
      if output_frames > 0xffffffff:
        raise ValueError("WAV is too long for the runtime format")
      yield audio, output_frames
  except (wave.Error, EOFError) as error:
    raise ValueError(f"Invalid PCM WAV: {error}") from error


def wave_blocks(audio):
  channels = audio.getnchannels()
  remaining = audio.getnframes()
  while remaining:
    count = min(remaining, BLOCK_FRAMES)
    data = audio.readframes(count)
    if len(data) != count * channels * 2:
      raise ValueError("Incomplete WAV sample data")
    yield data
    remaining -= count


def validate_audio(source, kind):
  with source.open("rb") as stream, open_wave(stream, kind) as (audio, _):
    for _ in wave_blocks(audio):
      pass


def stage_audio(source, destination, kind):
  with open_wave(source, kind) as (audio, frames), destination.open("wb") as output:
    output.write(struct.pack("<4sI", b"DPCM", frames))
    channels, rate = audio.getnchannels(), audio.getframerate()
    if channels == 1 and rate == SAMPLE_RATE and sys.byteorder == "little":
      for data in wave_blocks(audio):
        output.write(data)
      return

    consumed = produced = 0
    previous = None
    for data in wave_blocks(audio):
      mono = array("h")
      mono.frombytes(data)
      if channels == 2:
        mono = array("h", ((left + right) // 2 for left, right in zip(mono[::2], mono[1::2])))
      begin = consumed - (previous is not None)
      consumed += len(mono)
      if previous is not None:
        mono.insert(0, previous)
      previous = mono[-1]
      if consumed == audio.getnframes():
        mono.append(previous)

      chunk = array("h")
      while produced < frames:
        index, fraction = divmod(produced * rate, SAMPLE_RATE)
        offset = index - begin
        if offset + 1 >= len(mono):
          break
        first, second = mono[offset], mono[offset + 1]
        chunk.append((first * (SAMPLE_RATE - fraction) + second * fraction) // SAMPLE_RATE)
        produced += 1
      if sys.byteorder != "little":
        chunk.byteswap()
      output.write(chunk.tobytes())
    if produced != frames:
      raise ValueError("Could not resample WAV to the runtime sample rate")
