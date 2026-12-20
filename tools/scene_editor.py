"""Serve the local scene editor for an authored Doeville scene."""

from configparser import ConfigParser
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import re
import struct
import tempfile
from urllib.parse import urlsplit

if __package__:
  from . import asset_pipeline, scene_document
else:
  import asset_pipeline
  import scene_document


WEB_DIR = Path(__file__).with_name("scene_editor_web")
LUA_TOKEN = re.compile(r"""--\[\[.*?\]\]|--[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_]\w*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\S""", re.S)


def lua_fields(tokens, start):
  """Extract named fields from a literal table without executing the script."""
  fields = {}
  index = start
  while index < len(tokens) and tokens[index] != "}":
    if index + 2 < len(tokens) and tokens[index + 1] == "=" and tokens[index].isidentifier():
      key = tokens[index]
      index += 2
      if tokens[index] == "{":
        fields[key], index = lua_fields(tokens, index + 1)
      else:
        fields[key] = tokens[index]
        index += 1
    else:
      index += 1
  return fields, index + 1


def template_catalog(project, assets, scripts):
  catalog = {}
  for path in sorted(scripts.rglob("*.entity.lua")):
    tokens = [token for token in LUA_TOKEN.findall(path.read_text(encoding="utf-8-sig")) if not token.startswith("--")]
    fields, _ = lua_fields(tokens, 0)
    if fields.get("global") == "true":
      continue
    name = path.name[:-len(".entity.lua")]
    if isinstance(fields.get("name"), str) and fields["name"][:1] in ("'", '"'):
      name = fields["name"][1:-1]
    template = {"components": {}, "numeric": {}}
    components = fields.get("components", {})
    if isinstance(components, dict):
      for component, data in components.items():
        if not isinstance(data, dict):
          continue
        kind = data.get("component", component)
        kind = kind.strip('"' + "'") if isinstance(kind, str) else component
        template["components"][component] = kind
        if kind == "NumericComponent":
          values = template["numeric"].setdefault(component, {})
          for key, value in data.items():
            if isinstance(value, dict):
              try:
                values[key] = {prop: scene_document.scene_number(float(value.get(prop, 0)))
                               for prop in ("value", "limit")}
              except (TypeError, ValueError):
                continue
        if kind == "GraphicsComponent":
          asset = data.get("asset_name", "")
          asset = asset.strip('"' + "'") if isinstance(asset, str) else ""
          if asset in assets:
            source, _ = asset_pipeline.source_path(project, assets[asset]["source"])
            with source.open("rb") as stream:
              header = stream.read(24)
            if len(header) == 24 and header.startswith(asset_pipeline.PNG_SIGNATURE):
              width, height = struct.unpack_from(">II", header, 16)
              template["preview"] = {"asset": asset, "width": width, "height": height}
    catalog[name] = template
  return catalog


class ConflictError(ValueError):
  pass


class EditorProject:
  def __init__(self, project, name):
    self.root = project.root
    scenes = (self.root / "scenes").resolve()
    scenes.relative_to(self.root)
    if name is None:
      available = sorted(scenes.glob("*.scene"))
      if len(available) != 1:
        raise ValueError("Pass a scene name when the project does not have exactly one authored scene")
      name = available[0].stem
    if not scene_document.SCENE_NAME.fullmatch(name):
      raise ValueError("Invalid authored scene name")
    self.path = scenes / (name + ".scene")
    if self.path.is_symlink() or not self.path.is_file():
      raise ValueError(f"Authored scene must be a project file: {self.path}")

    config = ConfigParser(interpolation=None, strict=False)
    config.read(project.config, encoding="utf-8-sig")
    self.title = config.get("Window", "title", fallback=project.id)
    self.viewport = {
      "width": max(1, config.getint("Window", "width", fallback=1280)),
      "height": max(1, config.getint("Window", "height", fallback=720)),
    }
    scripts = (self.root / config.get("Paths", "scripts", fallback="scripts")).resolve()
    scripts.relative_to(self.root)
    self.assets = asset_pipeline.load_registry(self.root)
    self.templates = template_catalog(self.root, self.assets, scripts)

  def read(self):
    self.path.resolve().relative_to(self.root)
    if self.path.is_symlink():
      raise ValueError("The authored scene must be a regular project file")
    document = self.path.read_bytes()
    return scene_document.read_scene(document), hashlib.sha256(document).hexdigest()

  def get(self):
    scene, revision = self.read()
    return {"scene": scene, "revision": revision, "templates": self.templates, "viewport": self.viewport,
            "title": self.title, "file": self.path.relative_to(self.root).as_posix()}

  def save(self, document, revision):
    original, current = self.read()
    if current != revision:
      raise ConflictError("The scene changed on disk. Reopen the editor before saving again.")
    if original["state"] != document["state"]:
      raise ValueError("The scene's game state must remain the same")
    existing = {entity["id"]: entity for entity in original["entities"]}
    for entity in document["entities"]:
      previous = existing.get(entity["id"])
      if previous and previous["template"] != entity["template"]:
        raise ValueError(f"Cannot change the template of existing ID {entity['id']!r}")
      if entity["template"] not in self.templates and previous is None:
        raise ValueError(f"Unknown entity template {entity['template']!r}")
    content = scene_document.write_scene(document)
    with tempfile.TemporaryDirectory(prefix=".scene-editor-", dir=self.path.parent) as directory:
      temporary = Path(directory) / self.path.name
      temporary.write_bytes(content)
      temporary.replace(self.path)
    return hashlib.sha256(content).hexdigest()

  def texture(self, asset_id):
    if asset_id not in self.assets:
      raise FileNotFoundError(asset_id)
    path, _ = asset_pipeline.source_path(self.root, self.assets[asset_id]["source"])
    return asset_pipeline.read_png(path)


def serve(project, name, port):
  editor = EditorProject(project, name)
  editor.read()
  files = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/editor.css": ("editor.css", "text/css; charset=utf-8"),
    "/editor.js": ("editor.js", "text/javascript; charset=utf-8"),
  }

  class Handler(BaseHTTPRequestHandler):
    def reply(self, data, content_type, status=200):
      self.send_response(status)
      self.send_header("Content-Type", content_type)
      self.send_header("Content-Length", str(len(data)))
      self.send_header("Cache-Control", "no-store")
      self.send_header("X-Content-Type-Options", "nosniff")
      self.end_headers()
      self.wfile.write(data)

    def respond(self, data, status=200):
      self.reply(json.dumps(data).encode("utf-8"), "application/json; charset=utf-8", status)

    def local_request(self):
      host = self.headers.get("Host", "")
      return host == f"127.0.0.1:{self.server.server_port}" and self.headers.get("Origin", f"http://{host}") == f"http://{host}"

    def do_GET(self):
      if not self.local_request():
        self.respond({"error": "Open the editor at its printed localhost address"}, 403)
        return
      path = urlsplit(self.path).path
      try:
        if path in files:
          file, mime = files[path]
          self.reply((WEB_DIR / file).read_bytes(), mime)
        elif path == "/api/scene":
          self.respond(editor.get())
        elif path.startswith("/api/texture/"):
          self.reply(editor.texture(path[len("/api/texture/"):]), "image/png")
        else:
          self.respond({"error": "Not found"}, 404)
      except FileNotFoundError as error:
        self.respond({"error": str(error)}, 404)
      except (OSError, ValueError) as error:
        self.respond({"error": str(error)}, 400)

    def do_PUT(self):
      if not self.local_request():
        self.respond({"error": "Editor requests must come from localhost"}, 403)
        return
      if self.path != "/api/scene":
        self.respond({"error": "Not found"}, 404)
        return
      try:
        length = int(self.headers.get("Content-Length", 0))
        if self.headers.get_content_type() != "application/json" or not 0 < length <= scene_document.MAX_SCENE_BYTES:
          raise ValueError("Expected a JSON scene document within the size limit")
        payload = json.loads(self.rfile.read(length))
        self.respond({"revision": editor.save(payload["scene"], payload["revision"])})
      except ConflictError as error:
        self.respond({"error": str(error)}, 409)
      except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        self.respond({"error": str(error)}, 400)

  with HTTPServer(("127.0.0.1", port), Handler) as server:
    print(f"Scene editor at http://127.0.0.1:{server.server_port}/", flush=True)
    try:
      server.serve_forever()
    except KeyboardInterrupt:
      pass
