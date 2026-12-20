"""Import project textures, tilesets, and audio for the runtime asset registry."""

from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import re
import struct
import tempfile
import zlib

if __package__:
  from . import audio_import
else:
  import audio_import


REGISTRY = "assets.json"
ID_PATTERN = re.compile(r"[a-z0-9][a-z0-9._-]{0,63}")
HASH_PATTERN = re.compile(r"[0-9a-f]{64}")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_DIMENSION = 2048
MAX_PNG_BYTES = 32 * 1024 * 1024
EXTENSIONS = {"texture": ".png", "tileset": ".png", "sound": ".wav", "music": ".wav"}


def validate_id(asset_id):
  if not ID_PATTERN.fullmatch(asset_id):
    raise ValueError(f"Invalid asset ID: {asset_id!r}. Use 1–64 lowercase letters, digits, dots, "
                     "underscores, or hyphens, starting with a letter or digit.")


def unique_json_object(pairs):
  result = {}
  for key, value in pairs:
    if key in result:
      raise ValueError(f"Duplicate key in asset registry: {key!r}")
    result[key] = value
  return result


def validate_tile_size(size):
  if (not isinstance(size, (list, tuple)) or len(size) != 2 or
      any(type(side) is not int or not 1 <= side <= MAX_DIMENSION for side in size)):
    raise ValueError(f"Tilesets require --tile-size WIDTH HEIGHT in the range 1–{MAX_DIMENSION}")


def load_registry(project):
  path = project / REGISTRY
  try:
    data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_json_object)
  except FileNotFoundError:
    return {}
  if (not isinstance(data, dict) or type(data.get("schema_version")) is not int or
      data["schema_version"] != 1 or not isinstance(data.get("assets"), dict)):
    raise ValueError(f"{path} must use asset registry schema_version 1")
  for asset_id, record in data["assets"].items():
    validate_id(asset_id)
    if (not isinstance(record, dict) or not isinstance(record.get("type"), str) or record["type"] not in EXTENSIONS or
        not isinstance(record.get("source"), str) or not record["source"] or
        not isinstance(record.get("sha256"), str) or not HASH_PATTERN.fullmatch(record["sha256"])):
      raise ValueError(f"Invalid registry entry for asset {asset_id!r}")
    if Path(record["source"]).is_absolute():
      raise ValueError(f"Asset {asset_id!r} must have a project-relative source path")
    if record["type"] == "tileset":
      validate_tile_size(record.get("tile_size"))
  return data["assets"]


def source_path(project, source, kind="texture"):
  source = (project / source).resolve()
  try:
    relative = source.relative_to(project)
  except ValueError as error:
    raise ValueError(f"Asset source is outside the project: {source}") from error
  extension = EXTENSIONS[kind]
  if source.suffix.lower() != extension or not source.is_file():
    raise ValueError(f"Expected an existing {extension[1:].upper()} source: {source}")
  return source, relative.as_posix()


def read_png(source):
  with source.open("rb") as stream:
    data = stream.read(MAX_PNG_BYTES + 1)
  if len(data) > MAX_PNG_BYTES:
    raise ValueError(f"PNG exceeds 32 MiB: {source}")
  if not data.startswith(PNG_SIGNATURE):
    raise ValueError(f"Invalid PNG signature: {source}")

  offset = len(PNG_SIGNATURE)
  has_image = False
  while offset + 12 <= len(data):
    size, kind = struct.unpack_from(">I4s", data, offset)
    end = offset + 12 + size
    if end > len(data):
      break
    checksum, = struct.unpack_from(">I", data, end - 4)
    if zlib.crc32(memoryview(data)[offset + 4:end - 4]) != checksum:
      raise ValueError(f"Invalid PNG chunk checksum: {source}")
    if offset == len(PNG_SIGNATURE):
      if kind != b"IHDR" or size != 13:
        raise ValueError(f"Invalid PNG header: {source}")
      width, height = struct.unpack_from(">II", data, offset + 8)
      if not (1 <= width <= MAX_DIMENSION and 1 <= height <= MAX_DIMENSION):
        raise ValueError(f"PNG dimensions must be between 1 and {MAX_DIMENSION}: {source}")
    elif kind == b"IHDR":
      raise ValueError(f"Duplicate PNG header: {source}")
    if kind == b"IDAT" and size > 0:
      has_image = True
    if kind == b"IEND":
      if size == 0 and has_image and end == len(data):
        return data
      break
    offset = end
  raise ValueError(f"Incomplete PNG image: {source}")


@contextmanager
def edit_registry(project):
  lock = project / ".asset-registry.lock"
  try:
    lock.mkdir()
  except FileExistsError as error:
    raise ValueError(f"Asset registry is already being updated: {lock}") from error
  try:
    assets = load_registry(project)
    yield assets
    with tempfile.TemporaryDirectory(prefix=".asset-registry-", dir=project) as directory:
      pending = Path(directory) / REGISTRY
      data = {"schema_version": 1, "assets": dict(sorted(assets.items()))}
      pending.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
      pending.replace(project / REGISTRY)
  finally:
    lock.rmdir()


def file_hash(stream, copy=None):
  digest = hashlib.sha256()
  for block in iter(lambda: stream.read(65536), b""):
    digest.update(block)
    if copy is not None:
      copy.write(block)
  return digest.hexdigest()


def check_tileset_grid(data, size):
  validate_tile_size(size)
  width, height = struct.unpack_from(">II", data, 16)
  if width % size[0] or height % size[1]:
    raise ValueError(f"Tileset image {width}x{height} is not divisible by tile size {size[0]}x{size[1]}")


def asset_record(project, source, kind, tile_size=None):
  path, relative = source_path(project, source, kind)
  record = {"type": kind, "source": relative}
  if kind in ("texture", "tileset"):
    data = read_png(path)
    if kind == "tileset":
      check_tileset_grid(data, tile_size)
      record["tile_size"] = list(tile_size)
    digest = hashlib.sha256(data).hexdigest()
  else:
    audio_import.validate_audio(path, kind)
    with path.open("rb") as stream:
      digest = file_hash(stream)
  record["sha256"] = digest
  return record


def import_asset(project, asset_id, source, kind, tile_size=None):
  validate_id(asset_id)
  if tile_size is not None and kind != "tileset":
    raise ValueError("--tile-size requires --type tileset")
  with edit_registry(project) as assets:
    if asset_id in assets:
      raise ValueError(f"Asset ID already exists: {asset_id}. Use reimport to update it.")
    assets[asset_id] = asset_record(project, source, kind, tile_size)


def reimport_asset(project, asset_id, source=None):
  validate_id(asset_id)
  with edit_registry(project) as assets:
    if asset_id not in assets:
      raise ValueError(f"Unknown asset ID: {asset_id}")
    old = assets[asset_id]
    assets[asset_id] = asset_record(project, source if source is not None else old["source"], old["type"],
                                    old.get("tile_size"))


def stage_imports(project, resources):
  assets = load_registry(project)
  if not assets:
    return
  destination = resources / "imported"
  if destination.exists():
    raise ValueError("resources/imported/ is reserved for generated assets")
  destination.mkdir()
  version = 3 if any(record["type"] == "tileset" for record in assets.values()) else 2
  index = [f"DOEVILLE_ASSETS {version}"]
  for asset_id, record in sorted(assets.items()):
    kind = record["type"]
    try:
      source, _ = source_path(project, record["source"], kind)
      if kind in ("texture", "tileset"):
        data = read_png(source)
        if hashlib.sha256(data).hexdigest() != record["sha256"]:
          raise ValueError("Source changed. Run reimport before building.")
        if kind == "tileset":
          check_tileset_grid(data, record["tile_size"])
        (destination / f"{kind}-{asset_id}.png").write_bytes(data)
      else:
        with source.open("rb") as stream, tempfile.TemporaryFile(dir=destination) as snapshot:
          if file_hash(stream, snapshot) != record["sha256"]:
            raise ValueError("Source changed. Run reimport before building.")
          snapshot.seek(0)
          audio_import.stage_audio(snapshot, destination / f"{kind}-{asset_id}.pcm", kind)
    except (OSError, ValueError) as error:
      raise ValueError(f"Could not stage asset {asset_id!r}: {error}") from error
    entry = f"{kind} {asset_id}"
    if kind == "tileset":
      width, height = record["tile_size"]
      entry += f" {width} {height}"
    index.append(entry)
  (destination / "registry.txt").write_bytes(("\n".join(index) + "\n").encode("ascii"))
