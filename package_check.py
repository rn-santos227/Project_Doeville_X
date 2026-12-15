import argparse
import os
import sys

from dependency.utils import load_packages

ROOT_DIR = os.path.abspath(os.path.dirname(__file__))
BASE_DIR = os.path.join(ROOT_DIR, "lib")
PACKAGES_FILE = os.path.join(ROOT_DIR, "packages.json")

def check_installed(packages):
  results = {}
  for name, info in packages.items():
    out_dir = info.get("output_dir")
    build_exists = False
    if out_dir:
      build_path = os.path.join(BASE_DIR, out_dir)
      if os.path.isdir(build_path):
        with os.scandir(build_path) as entries:
          build_exists = next(entries, None) is not None

    results[name] = build_exists
  return results

def main():
  parser = argparse.ArgumentParser(description="Check installed packages")
  parser.add_argument(
    "--fail-on-missing",
    action="store_true",
    help="Return non-zero exit code if any package is missing",
  )
  args = parser.parse_args()

  packages = load_packages(PACKAGES_FILE)
  results = check_installed(packages)
  missing = False

  for name, ok in results.items():
    status = "OK" if ok else "MISSING"
    if not ok:
      missing = True
    print(f"[{status}] {name}")

  if args.fail_on_missing and missing:
    sys.exit(1)

if __name__ == "__main__":
  main()
