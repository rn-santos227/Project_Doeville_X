"""Inspect, edit, build, and package Doeville Lua projects."""

import argparse
from configparser import ConfigParser, Error as ConfigError
from dataclasses import dataclass
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from zipfile import ZIP_DEFLATED, ZipFile

if __package__:
  from . import asset_pipeline, release_runtime
else:
  import asset_pipeline
  import release_runtime


ROOT = Path(__file__).resolve().parents[1]
WINDOWS = os.name == "nt"
EXE_SUFFIX = ".exe" if WINDOWS else ""


@dataclass(frozen=True)
class Project:
  root: Path
  metadata: dict
  id: str
  version: str
  config: Path

  @property
  def name(self):
    return f"{self.id}-{self.version}"

  def read_config(self):
    config = ConfigParser(interpolation=None, strict=False)
    with self.config.open(encoding="utf-8-sig") as stream:
      config.read_file(stream)
    return config


def load_project(path):
  path = path.resolve()
  manifest = path / "project.json" if path.is_dir() else path
  data = json.loads(manifest.read_text(encoding="utf-8"))
  if not isinstance(data, dict) or type(data.get("schema_version")) is not int or data["schema_version"] != 1:
    raise ValueError("project.json must use schema_version 1")

  project_id = data.get("id")
  if not isinstance(project_id, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", project_id):
    raise ValueError("Project id must have 1–63 lowercase letters, digits, or hyphens and start with a letter or digit")
  if re.fullmatch(r"(con|prn|aux|nul|com[1-9]|lpt[1-9])", project_id):
    raise ValueError(f"Project id is a reserved filename: {project_id}")

  version = data.get("version")
  if not isinstance(version, str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?", version):
    raise ValueError("Project version must use major.minor.patch, with an optional suffix")

  config = data.get("config", "config.ini")
  if not isinstance(config, str) or not config or Path(config).is_absolute():
    raise ValueError("Project config must be a relative file path")
  config_path = (manifest.parent / config).resolve()
  try:
    config_path.relative_to(manifest.parent)
  except ValueError as error:
    raise ValueError("Project config must be inside the project directory") from error
  if not config_path.is_file():
    raise ValueError(f"Project config file is missing: {config_path}")
  if not (manifest.parent / "scripts").is_dir():
    raise ValueError(f"Project scripts directory is missing: {manifest.parent / 'scripts'}")
  return Project(manifest.parent, data, project_id, version, config_path)


def inspect(project):
  config = project.read_config()
  assets = []
  for asset_id, record in sorted(asset_pipeline.load_registry(project.root).items()):
    kind, source = record["type"], record["source"]
    item = {"id": asset_id, "type": kind, "source": source, "available": True, "sha256": record["sha256"]}
    if kind == "tileset":
      item["tileSize"] = record["tile_size"]
    try:
      asset_pipeline.source_path(project.root, Path(source), kind)
    except (OSError, ValueError):
      item["available"] = False
    assets.append(item)
  return {
    "id": project.id,
    "version": project.version,
    "root": str(project.root),
    "title": config.get("Window", "title", fallback=project.id),
    "entryState": config.get("Game", "initial_state", fallback=""),
    "assets": assets,
  }


def copy_content(source, destination, exclude=()):
  def ignore(directory, names):
    skipped = set(exclude) if Path(directory) == source else set()
    for name in set(names) - skipped:
      if (Path(directory) / name).is_symlink():
        raise ValueError(f"Project content must be a regular file or directory: {Path(directory) / name}")
    return skipped

  if source.is_symlink():
    raise ValueError(f"Project content directory cannot be a symlink: {source}")
  shutil.copytree(source, destination, dirs_exist_ok=True, ignore=ignore)


def stage(project, engine, destination, bundle_runtime=False):
  destination.mkdir()
  launcher = destination / (project.id + EXE_SUFFIX)
  shutil.copy2(engine, launcher)
  metadata = {**project.metadata, "config": "config.ini"}
  (destination / "project.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
  shutil.copy2(project.config, destination / "config.ini")
  copy_content(project.root / "scripts", destination / "scripts")
  if (project.root / "scenes").is_dir():
    copy_content(project.root / "scenes", destination / "scenes")

  resources = destination / "resources"
  (resources / "style").mkdir(parents=True)
  for folder in ("fonts", "system"):
    copy_content(ROOT / "resources" / folder, resources / folder)
  project_resources = project.root / "resources"
  if project_resources.exists():
    copy_content(project_resources, resources, exclude=("logs",))
  asset_pipeline.stage_imports(project.root, resources)

  if WINDOWS:
    subprocess.run([
      "cmake", f"-Dengine={engine}", f"-Ddestination={destination}",
      "-P", str(ROOT / "cmake" / "BundleWindowsRuntime.cmake"),
    ], check=True)
  elif bundle_runtime:
    if sys.platform == "linux":
      release_runtime.bundle_linux(engine, launcher)
    elif sys.platform == "darwin":
      release_runtime.bundle_macos(launcher)
    else:
      raise ValueError(f"Release packaging is unsupported on {sys.platform}")


def prepare_output(project, output):
  parent = output.parent.resolve()
  for folder in ("scripts", "resources", "scenes"):
    source = (project.root / folder).resolve()
    if parent == source or source in parent.parents:
      raise ValueError(f"Output must be outside the project content directory: {source}")
  parent.mkdir(parents=True, exist_ok=True)
  return parent / output.name


def build(project, engine, output):
  if output is None:
    output = ROOT / "build" / "projects" / f"{project.name}-{uuid.uuid4().hex[:8]}"
  output = prepare_output(project, output)
  if output.exists() or output.is_symlink():
    raise ValueError(f"Build destination already exists: {output}")
  with tempfile.TemporaryDirectory(prefix=".stage-", dir=output.parent) as temporary:
    staged = Path(temporary) / project.id
    stage(project, engine, staged)
    staged.rename(output)
  return output / (project.id + EXE_SUFFIX)


def package(project, engine, output, bundle_runtime=False):
  if output is None:
    target = platform.system().lower()
    if bundle_runtime:
      if target == "darwin":
        target = "macos"
      machine = platform.machine().lower()
      arch = {"amd64": "x86_64", "aarch64": "arm64"}.get(machine, machine)
      target = f"{target}-{arch}"
    output = ROOT / "dist" / f"{project.name}-{target}.zip"
  if output.suffix.lower() != ".zip":
    raise ValueError("Package output must have a .zip extension")
  output = prepare_output(project, output)
  with tempfile.TemporaryDirectory(prefix=".package-", dir=output.parent) as temporary:
    bundle = Path(temporary) / project.name
    stage(project, engine, bundle, bundle_runtime)
    archive_path = Path(temporary) / "project.zip"
    with ZipFile(archive_path, "w", compression=ZIP_DEFLATED) as archive:
      for entry in sorted(bundle.rglob("*")):
        archive.write(entry, entry.relative_to(bundle.parent))
    archive_path.replace(output)
  return output


def main():
  parser = argparse.ArgumentParser(description=__doc__)
  commands = parser.add_subparsers(dest="command", required=True)
  inspect_command = commands.add_parser("inspect", help="print project metadata and the asset catalog as JSON")
  inspect_command.add_argument("project", type=Path, help="project directory or manifest path")
  edit_command = commands.add_parser("edit", help="open a local editor for an authored scene")
  edit_command.add_argument("project", type=Path, help="project directory or manifest path")
  edit_command.add_argument("scene", nargs="?", help="scene name, if the project has more than one scene")
  edit_command.add_argument("--port", type=int, default=8765, help="local editor port (0 selects a free port)")
  import_command = commands.add_parser("import", help="register a project texture or WAV asset")
  import_command.add_argument("project", type=Path, help="project directory or manifest path")
  import_command.add_argument("source", type=Path, help="source path relative to the project")
  import_command.add_argument("--id", required=True, help="stable asset ID used by the game")
  import_command.add_argument("--type", choices=asset_pipeline.EXTENSIONS, default="texture", help="asset category")
  import_command.add_argument("--tile-size", type=int, nargs=2, metavar=("WIDTH", "HEIGHT"),
                              help="tileset grid cell size in pixels")
  reimport_command = commands.add_parser("reimport", help="refresh an asset while keeping its ID")
  reimport_command.add_argument("project", type=Path, help="project directory or manifest path")
  reimport_command.add_argument("id", help="existing asset ID")
  reimport_command.add_argument("--source", type=Path, help="replacement source path relative to the project")

  for command, help_text in (("build", "stage a runnable project"), ("package", "create a project ZIP")):
    options = commands.add_parser(command, help=help_text)
    options.add_argument("project", type=Path, help="project directory or manifest path")
    options.add_argument("--engine", type=Path, default=ROOT / "build" / "desktop" / "bin"
                         / "RelWithDebInfo" / ("project_doeville_x" + EXE_SUFFIX),
                         help="existing native Doeville launcher")
    options.add_argument("--output", type=Path, help="new build directory or ZIP path")
    if command == "package":
      options.add_argument("--bundle-runtime", action="store_true",
                           help="bundle native libraries for distribution")
  args = parser.parse_args()
  try:
    project = load_project(args.project)
    if args.command == "inspect":
      print(json.dumps(inspect(project)))
      return
    if args.command == "edit":
      if __package__:
        from . import scene_editor
      else:
        import scene_editor
      scene_editor.serve(project, args.scene, args.port)
      return
    if args.command == "import":
      asset_pipeline.import_asset(project.root, args.id, args.source, args.type, args.tile_size)
      print(args.id)
      return
    if args.command == "reimport":
      asset_pipeline.reimport_asset(project.root, args.id, args.source)
      print(args.id)
      return
    engine = args.engine.resolve()
    if not engine.is_file():
      raise ValueError(f"Engine executable is missing: {engine}. Build the engine or pass --engine.")
    if not WINDOWS and not os.access(engine, os.X_OK):
      raise ValueError(f"Engine file is not executable: {engine}")
    if args.command == "build":
      output = build(project, engine, args.output)
    else:
      output = package(project, engine, args.output, args.bundle_runtime)
  except (OSError, ValueError, ConfigError, subprocess.CalledProcessError) as error:
    parser.exit(1, f"{parser.prog}: {error}\n")
  print(output)


if __name__ == "__main__":
  main()
