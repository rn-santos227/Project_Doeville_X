"""Portable filesystem operations used by the Makefile."""

import argparse
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]


def source_files():
  return sorted(path.relative_to(ROOT).as_posix() for path in (ROOT / "src").rglob("*.cpp"))


def generated_path(relative_path):
  path = (ROOT / relative_path).resolve()
  relative = path.relative_to(ROOT.resolve())
  if not relative.parts or relative.parts[0] not in ("build", "bin"):
    raise ValueError(f"Not a generated build path: {relative_path}")
  return path


def prepare_runtime():
  destination = generated_path("bin")
  destination.mkdir(parents=True, exist_ok=True)
  shutil.copy2(ROOT / "config.ini", destination / "config.ini")
  for folder in ("resources", "scripts"):
    shutil.copytree(ROOT / folder, destination / folder, dirs_exist_ok=True)
  (destination / "cache").mkdir(exist_ok=True)
  for dependency_bin in (ROOT / "lib").glob("*_build/bin"):
    for library in dependency_bin.glob("*.dll"):
      shutil.copy2(library, destination / library.name)


def clean():
  for folder in ("build", "bin"):
    path = generated_path(folder)
    if path.exists():
      shutil.rmtree(path)


def main():
  parser = argparse.ArgumentParser(description=__doc__)
  commands = parser.add_subparsers(dest="command", required=True)
  commands.add_parser("sources")
  mkdir = commands.add_parser("mkdir")
  mkdir.add_argument("path")
  commands.add_parser("prepare")
  commands.add_parser("clean")
  args = parser.parse_args()

  if args.command == "sources":
    print(" ".join(source_files()))
  elif args.command == "mkdir":
    generated_path(args.path).mkdir(parents=True, exist_ok=True)
  elif args.command == "prepare":
    prepare_runtime()
  elif args.command == "clean":
    clean()


if __name__ == "__main__":
  main()
