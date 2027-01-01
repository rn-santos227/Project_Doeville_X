"""Save studio artwork through the existing asset registry and PNG validation."""
import base64
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
import tempfile
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import asset_pipeline
from game_project import load_project


def validate_artwork(source, width, height):
  if not isinstance(source, str) or len(source) > 12_000_000:
    raise ValueError("The layered artwork is too large.")
  art = json.loads(source)
  if (not isinstance(art, dict) or art.get("version") != 1 or
      (art.get("width"), art.get("height")) != (width, height) or
      not isinstance(art.get("name"), str) or len(art["name"]) > 100):
    raise ValueError("The layered artwork does not match the PNG.")
  layers = art.get("layers")
  if not isinstance(layers, list) or not 1 <= len(layers) <= 16 or width * height * len(layers) > 2_097_152:
    raise ValueError("The artwork exceeds the layer or pixel limit.")
  ids = set()
  groups = {}
  previous = None
  for layer in layers:
    if (not isinstance(layer, dict) or not isinstance(layer.get("id"), str) or
        len(layer["id"]) > 100 or layer["id"] in ids or
        not isinstance(layer.get("name"), str) or len(layer["name"]) > 100 or
        type(layer.get("visible")) is not bool or type(layer.get("locked", False)) is not bool or
        type(layer.get("alphaLocked", False)) is not bool or
        type(layer.get("clipped", False)) is not bool or (layer is layers[0] and layer.get("clipped")) or
        layer.get("blend", "normal") not in ("normal", "multiply", "screen", "overlay", "additive") or
        type(layer.get("opacity")) not in (float, int) or not 0 <= layer["opacity"] <= 1 or
        not isinstance(layer.get("pixels"), str) or
        len(layer["pixels"]) != 4 * ((width * height * 4 + 2) // 3)):
      raise ValueError("Invalid artwork layer.")
    if len(base64.b64decode(layer["pixels"], validate=True)) != width * height * 4:
      raise ValueError("Invalid layer pixel data.")
    group = layer.get("group")
    if "group" in layer:
      if (not isinstance(group, dict) or not isinstance(group.get("id"), str) or
          not 1 <= len(group["id"]) <= 100 or not isinstance(group.get("name"), str) or
          not group["name"].strip() or len(group["name"]) > 100 or
          type(group.get("hidden")) is not bool or type(group.get("locked")) is not bool or
          (group["id"] in groups and group != previous)):
        raise ValueError("Invalid layer group.")
      groups[group["id"]] = group
    previous = group
    ids.add(layer["id"])
  if art.get("active") not in ids:
    raise ValueError("The active layer is missing.")


def save(project, payload):
  asset_id = payload.get("id")
  if not isinstance(asset_id, str):
    raise ValueError("Enter an asset ID.")
  asset_pipeline.validate_id(asset_id)
  mode, kind = payload.get("mode"), payload.get("kind")
  if mode not in ("create", "update") or kind not in ("texture", "tileset"):
    raise ValueError("Choose a texture or tileset save mode.")
  encoded = payload.get("png")
  if not isinstance(encoded, str) or len(encoded) > 12_000_000:
    raise ValueError("The PNG is too large.")
  png = base64.b64decode(encoded, validate=True)
  # Managed versions keep the registry's previous image valid until the new pair commits.
  folder = (project / "artwork" / "studio").resolve()
  folder.relative_to(project)
  folder.mkdir(parents=True, exist_ok=True)
  stem = f"{asset_id}-{uuid.uuid4().hex}"
  destination, layered = folder / f"{stem}.png", folder / f"{stem}.dxpaint"
  committed = False
  old = None
  try:
    with tempfile.TemporaryDirectory(prefix=".paint-save-", dir=project) as pending:
      pending = Path(pending)
      image = pending / "image.png"
      image.write_bytes(png)
      asset_pipeline.read_png(image)
      width, height = struct.unpack_from(">II", png, 16)
      validate_artwork(payload.get("artwork"), width, height)
      with asset_pipeline.edit_registry(project) as assets:
        old = assets.get(asset_id)
        if mode == "create" and old:
          raise ValueError("That asset ID already exists. Open it from the library to update it.")
        if mode == "update":
          if not old or old["type"] not in ("texture", "tileset"):
            raise ValueError("This graphics asset no longer exists. Save as a new asset.")
          if payload.get("expectedHash") != old["sha256"] or payload.get("expectedSource") != old["source"]:
            raise ValueError("This asset changed since it was opened. Reopen it or save as a new asset.")
          source, _ = asset_pipeline.source_path(project, old["source"], old["type"])
          if hashlib.sha256(asset_pipeline.read_png(source)).hexdigest() != old["sha256"]:
            raise ValueError("The source changed outside the studio. Reimport it before saving.")
          kind = old["type"]
        tile_size = old.get("tile_size") if mode == "update" else payload.get("tileSize")
        if kind == "tileset":
          asset_pipeline.check_tileset_grid(png, tile_size)
        (pending / "artwork.dxpaint").write_text(payload["artwork"], encoding="utf-8")
        image.replace(destination)
        (pending / "artwork.dxpaint").replace(layered)
        assets[asset_id] = asset_pipeline.asset_record(project, destination, kind, tile_size)
        # Remove only versions generated by this studio, and only when no other asset uses them.
        old_used = old and any(key != asset_id and item["source"] == old["source"] for key, item in assets.items())
      committed = True
    if old and not old_used:
      previous = (project / old["source"]).resolve()
      if previous.parent == folder and re.fullmatch(re.escape(asset_id) + r"-[0-9a-f]{32}\.png", previous.name):
        for file in (previous, previous.with_suffix(".dxpaint")):
          if file.resolve().parent == folder:
            try:
              file.unlink(missing_ok=True)
            except OSError:
              pass  # A reader may still hold the old file; the committed version is usable.
    print(json.dumps({"id": asset_id}))
  finally:
    if not committed:
      destination.unlink(missing_ok=True)
      layered.unlink(missing_ok=True)


if __name__ == "__main__":
  try:
    project = load_project(Path(sys.argv[1]))
    source = Path(sys.argv[2]).read_bytes()
    if len(source) > 24 * 1024 * 1024:
      raise ValueError("The save request is too large.")
    payload = json.loads(source)
    if not isinstance(payload, dict):
      raise ValueError("Invalid save request.")
    save(project.root, payload)
  except (OSError, ValueError, KeyError, TypeError) as error:
    print(str(error), file=sys.stderr)
    sys.exit(1)
