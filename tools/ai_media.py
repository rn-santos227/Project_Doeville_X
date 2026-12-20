"""Render small, deterministic development assets for the project importer."""

from hashlib import sha256
import io
import math
from pathlib import Path
import re
import struct
import tempfile
import wave
import zlib

if __package__:
  from . import asset_pipeline
else:
  import asset_pipeline


def png_chunk(kind, data):
  return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def sprite(shape, size, color):
  if shape not in ("disc", "diamond", "square") or type(size) is not int or not 8 <= size <= 64:
    raise ValueError("Choose disc, diamond, or square and a size from 8 to 64")
  if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
    raise ValueError("Color must use #RRGGBB")
  rgb = bytes.fromhex(color[1:])
  rows = bytearray()
  for y in range(size):
    rows.append(0)
    for x in range(size):
      dx, dy = abs(2 * x + 1 - size), abs(2 * y + 1 - size)
      distance = {"square": max(dx, dy), "diamond": dx + dy, "disc": math.hypot(dx, dy)}[shape]
      if distance >= size - 1:
        rows.extend(b"\0\0\0\0")
      else:
        rows.extend(rgb if distance < size - 4 else bytes(channel * 2 // 3 for channel in rgb))
        rows.append(255)
  return (asset_pipeline.PNG_SIGNATURE + png_chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
          + png_chunk(b"IDAT", zlib.compress(rows)) + png_chunk(b"IEND", b""))


def cue(frequencies, note_ms):
  if not isinstance(frequencies, list) or not 1 <= len(frequencies) <= 4 or any(
      type(hz) is not int or not 100 <= hz <= 3000 for hz in frequencies):
    raise ValueError("Use 1 to 4 whole-note frequencies from 100 to 3000 Hz")
  if type(note_ms) is not int or not 40 <= note_ms <= 450:
    raise ValueError("Note duration must be from 40 to 450 ms")
  rate = 22050
  frames = rate * note_ms // 1000
  samples = bytearray()
  for hz in frequencies:
    for frame in range(frames):
      envelope = min(1, frame / (rate * 0.005), (frames - 1 - frame) / (rate * 0.020))
      samples.extend(struct.pack("<h", int(10000 * envelope * math.sin(math.tau * hz * frame / rate))))
  buffer = io.BytesIO()
  with wave.open(buffer, "wb") as audio:
    audio.setparams((1, 2, rate, 0, "NONE", "not compressed"))
    audio.writeframes(samples)
  return buffer.getvalue()


def register(root, asset_id, kind, data, source_path):
  asset_pipeline.validate_id(asset_id)
  extension = asset_pipeline.EXTENSIONS[kind]
  folder = "artwork" if kind == "texture" else "audio"
  digest = sha256(data).hexdigest()
  relative = Path(folder) / "generated" / f"{asset_id}-{digest[:16]}{extension}"
  target = source_path(relative)
  source_path(Path(asset_pipeline.REGISTRY))
  with asset_pipeline.edit_registry(root) as assets:
    prior = assets.get(asset_id)
    if prior and (prior["type"] != kind or Path(prior["source"]).parent != relative.parent):
      raise ValueError(f"Asset ID is already used by a different source: {asset_id}")
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.is_file() or target.read_bytes() != data:
      with tempfile.TemporaryDirectory(prefix=".generate-", dir=target.parent) as work:
        pending = Path(work) / target.name
        pending.write_bytes(data)
        pending.replace(target)
    assets[asset_id] = asset_pipeline.asset_record(root, relative, kind)
  return {"asset_id": asset_id, "source": relative.as_posix(), "sha256": digest}
