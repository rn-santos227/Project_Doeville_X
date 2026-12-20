"""Bounded local tools available to the development agent."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from uuid import uuid4
from zipfile import ZipFile

if __package__:
  from . import ai_media, asset_pipeline, game_project
else:
  import ai_media
  import asset_pipeline
  import game_project


PROJECT_DIRS = {"scripts", "scenes", "resources", "artwork", "audio"}
TEXT_SUFFIXES = {".lua", ".scene", ".css", ".ini", ".md", ".json"}
MAX_TEXT_BYTES = 96 * 1024
MAX_READ_CHARS = 5000
MAX_TOOL_CHARS = 5000
STRING = {"type": "string"}
INTEGER = {"type": "integer"}


def tool(name, description, **properties):
  return {"type": "function", "name": name, "description": description, "strict": True,
          "parameters": {"type": "object", "properties": properties, "required": list(properties),
                         "additionalProperties": False}}


TOOLS = (
  tool("list_files", "List one directory. Sources are project, docs, starter, or sample. Use . for root.",
       source=STRING, path=STRING),
  tool("read_file", "Read text from project, docs, starter, or sample. Read up to 100 lines with 1-based start.",
       source=STRING, path=STRING, start=INTEGER, lines=INTEGER),
  tool("write_file", "Write a project Lua script, scene, stylesheet, or config.ini.", path=STRING, text=STRING),
  tool("replace_text", "Replace one exact, unique text fragment in an editable project file.",
       path=STRING, old=STRING, new=STRING),
  tool("import_media", "Import or refresh an existing project-relative PNG or WAV under artwork or audio.",
       asset_id=STRING, path=STRING, kind={"type": "string", "enum": ["texture", "sound", "music"]}),
  tool("check_project", "Stage and check the project with SDL dummy drivers and any configured verifier."),
  tool("package_game", "Package and verify the exact release. A passing archive is saved as a checkpoint."),
)
ART = tool("generate_art", "Generate and register a transparent PNG. Use a stable ID for revisions.",
           asset_id=STRING, shape={"type": "string", "enum": ["disc", "diamond", "square"]},
           size=INTEGER, color=STRING)
SOUND = tool("generate_sound", "Generate and register a WAV cue. Frequencies are whole Hz, played in order.",
             asset_id=STRING, frequencies={"type": "array", "items": INTEGER}, note_ms=INTEGER)


def child_path(root, path):
  path = Path(path)
  if path.anchor or path.is_reserved() or any(part.startswith(".") or ":" in part for part in path.parts):
    raise ValueError("Use a non-hidden relative path without parent segments")
  target = root
  for part in path.parts:
    target = target / part
    if target.is_symlink() or (hasattr(target, "is_junction") and target.is_junction()):
      raise ValueError("Symlinks and junctions are outside agent tool scope")
  if target.resolve() != target:
    raise ValueError("Redirected paths are outside agent tool scope")
  return target


def read_text(path):
  with path.open("rb") as stream:
    data = stream.read(MAX_TEXT_BYTES + 1)
  if len(data) > MAX_TEXT_BYTES:
    raise ValueError("File exceeds the development tool size limit")
  return data.decode("utf-8")


def write_text(path, content):
  data = content.encode("utf-8")
  if len(data) > MAX_TEXT_BYTES:
    raise ValueError("File exceeds the development tool size limit")
  path.parent.mkdir(parents=True, exist_ok=True)
  with tempfile.TemporaryDirectory(prefix=".edit-", dir=path.parent) as work:
    pending = Path(work) / "text"
    pending.write_bytes(data)
    pending.replace(path)


class ProjectTools:
  def __init__(self, project, engine, run_dir, ledger, generators, verifier):
    self.project = project
    self.engine = engine
    self.run_dir = run_dir
    self.ledger = ledger
    self.verifier = verifier
    root = game_project.ROOT
    self.sources = {"project": project.root, "docs": root / "docs", "starter": root / "projects" / "starter",
                    "sample": root / "scripts"}
    self.schemas = list(TOOLS)
    if generators["art"]:
      self.schemas.append(ART)
    if generators["sound"]:
      self.schemas.append(SOUND)
    self.schema_by_name = {schema["name"]: schema for schema in self.schemas}

  def source_path(self, source, path):
    root = self.sources.get(source)
    if root is None:
      raise ValueError("Unknown source. Use project, docs, starter, or sample")
    target = child_path(root, path)
    relative = target.relative_to(root)
    if source in ("project", "starter") and relative.parts:
      if relative.parts[0] not in PROJECT_DIRS | {"config.ini", "project.json", "assets.json"}:
        raise ValueError("Path is not project content")
    return target

  def editable(self, path):
    target = self.source_path("project", path)
    relative = target.relative_to(self.project.root)
    if not (relative == Path("config.ini") or relative.parts and
            (relative.parts[0], relative.suffix) in {("scripts", ".lua"), ("scenes", ".scene"), ("resources", ".css")}):
      raise ValueError("Only Lua scripts, scenes, stylesheets, and config.ini are editable")
    return target

  def list_files(self, source, path):
    target = self.source_path(source, path)
    entries = []
    for entry in target.iterdir():
      try:
        self.source_path(source, entry.relative_to(self.sources[source]))
      except ValueError:
        continue
      if entry.is_dir() or entry.suffix.lower() in TEXT_SUFFIXES | {".png", ".wav"}:
        entries.append(entry.name + ("/" if entry.is_dir() else ""))
    return {"entries": sorted(entries)[:80], "truncated": len(entries) > 80}

  def read_file(self, source, path, start, lines):
    if type(start) is not int or start < 1 or type(lines) is not int or not 1 <= lines <= 100:
      raise ValueError("Use a 1-based starting line and a line count from 1 to 100")
    target = self.source_path(source, path)
    if target.suffix.lower() not in TEXT_SUFFIXES:
      raise ValueError("Choose a text project file")
    contents = read_text(target).splitlines()
    selection = []
    size = 0
    for line in contents[start - 1:start - 1 + lines]:
      space = MAX_READ_CHARS - size
      if len(line) >= space:
        if not selection:
          return {"text": line[:MAX_READ_CHARS], "line_truncated": True,
                  "next_line": start + 1 if start < len(contents) else None}
        break
      selection.append(line)
      size += len(line) + 1
    next_line = start + len(selection)
    return {"text": "\n".join(selection), "next_line": next_line if next_line <= len(contents) else None}

  def write_file(self, path, text):
    write_text(self.editable(path), text)
    return {"path": path}

  def replace_text(self, path, old, new):
    target = self.editable(path)
    content = read_text(target)
    if not old or content.count(old) != 1:
      raise ValueError("The old fragment must occur exactly once")
    write_text(target, content.replace(old, new, 1))
    return {"path": path}

  def import_media(self, asset_id, path, kind):
    source = self.source_path("project", path)
    relative = source.relative_to(self.project.root)
    if kind not in ("texture", "sound", "music") or not relative.parts or relative.parts[0] not in ("artwork", "audio"):
      raise ValueError("Import a PNG or WAV from artwork or audio")
    self.source_path("project", "assets.json")
    with asset_pipeline.edit_registry(self.project.root) as assets:
      asset_pipeline.validate_id(asset_id)
      if asset_id in assets and assets[asset_id]["type"] != kind:
        raise ValueError("Existing asset ID has a different type")
      assets[asset_id] = asset_pipeline.asset_record(self.project.root, relative, kind)
    return {"asset_id": asset_id, "source": relative.as_posix()}

  def generate_art(self, asset_id, shape, size, color):
    return ai_media.register(self.project.root, asset_id, "texture", ai_media.sprite(shape, size, color),
                             lambda path: self.source_path("project", path))

  def generate_sound(self, asset_id, frequencies, note_ms):
    return ai_media.register(self.project.root, asset_id, "sound", ai_media.cue(frequencies, note_ms),
                             lambda path: self.source_path("project", path))

  def command(self, args, cwd):
    allowed = {"PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TMP", "TEMP", "TMPDIR", "LANG", "LC_ALL", "LD_LIBRARY_PATH"}
    environment = {key: value for key, value in os.environ.items() if key.upper() in allowed}
    environment.update(SDL_VIDEODRIVER="dummy", SDL_AUDIODRIVER="dummy")
    with tempfile.TemporaryFile() as output:
      result = subprocess.run([str(arg) for arg in args], cwd=cwd, env=environment, stdin=subprocess.DEVNULL,
                              stdout=output, stderr=subprocess.STDOUT, timeout=60)
      if result.returncode:
        output.seek(max(0, output.tell() - 2600))
        diagnostics = output.read().decode("utf-8", errors="replace").strip()
        raise ValueError(f"Command exited with {result.returncode}\n{diagnostics}")

  def export(self, command, output):
    self.command([sys.executable, "-B", game_project.ROOT / "tools" / "game_project.py", command,
                  self.project.root, "--engine", self.engine, "--output", output], self.run_dir)

  def verify(self, launcher, stage):
    self.command([launcher, "--check-runtime", "--no-error-dialog"], launcher.parent)
    if self.verifier:
      self.command([sys.executable, "-B", self.verifier, launcher, stage], launcher.parent)

  def check_project(self, stage):
    with tempfile.TemporaryDirectory(prefix="check-", dir=self.run_dir) as work:
      runtime = Path(work) / "runtime"
      self.export("build", runtime)
      self.verify(runtime / (self.project.id + game_project.EXE_SUFFIX), stage)
    return {"check": "passed", "gameplay_verifier": bool(self.verifier)}

  def package_game(self, stage):
    filename = f"{stage}-{uuid4().hex[:8]}.zip"
    destination = self.run_dir / filename
    with tempfile.TemporaryDirectory(prefix="package-", dir=self.run_dir) as work:
      archive = Path(work) / filename
      self.export("package", archive)
      runtime = Path(work) / "runtime"
      with ZipFile(archive) as package:
        package.extractall(runtime)
      launcher = runtime / self.project.name / (self.project.id + game_project.EXE_SUFFIX)
      if not game_project.WINDOWS:
        launcher.chmod(launcher.stat().st_mode | 0o100)
      self.verify(launcher, stage)
      archive.replace(destination)
    self.ledger.event(stage, "package", path=str(destination), gameplay_verifier=bool(self.verifier))
    return {"package": filename, "check": "passed", "gameplay_verifier": bool(self.verifier)}

  def dispatch(self, stage, name, raw_arguments):
    try:
      schema = self.schema_by_name.get(name)
      if schema is None:
        raise ValueError("Tool is unavailable")
      args = json.loads(raw_arguments)
      if not isinstance(args, dict) or set(args) != set(schema["parameters"]["properties"]):
        raise ValueError("Arguments do not match the tool schema")
      for key, field in schema["parameters"]["properties"].items():
        expected = {"string": str, "integer": int, "array": list}[field["type"]]
        if type(args[key]) is not expected:
          raise ValueError(f"Invalid type for {key}")
      method = getattr(self, name)
      if name in ("check_project", "package_game"):
        result = method(stage)
      else:
        result = method(**args)
      if name in ("generate_art", "generate_sound"):
        self.ledger.event(stage, name, recipe=args, **result)
      return json.dumps(result, ensure_ascii=False)
    except (OSError, UnicodeError, ValueError, subprocess.TimeoutExpired) as error:
      return json.dumps({"error": str(error)[-MAX_TOOL_CHARS:]}, ensure_ascii=False)
