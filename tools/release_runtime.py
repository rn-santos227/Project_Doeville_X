"""Relocate native libraries into a staged game for Linux and macOS releases."""

import os
from pathlib import Path
import re
import shutil
import stat
import subprocess


# Keep glibc and its ELF interpreter matched to the player's operating system.
GLIBC_LIBRARIES = {
  "libc.so.6", "libm.so.6", "libmvec.so.1", "libdl.so.2", "libpthread.so.0",
  "librt.so.1", "libresolv.so.2", "libanl.so.1", "libutil.so.1",
}


def bundle_linux(engine, launcher):
  env = {**os.environ, "LC_ALL": "C"}
  report = subprocess.check_output(["ldd", str(engine)], text=True, env=env)
  libraries = launcher.parent / "lib"
  libraries.mkdir()
  for line in report.splitlines():
    name, arrow, target = line.strip().partition(" => ")
    if not arrow:
      continue  # The kernel vDSO and ELF interpreter are supplied by the host.
    match = re.fullmatch(r"(/.*) \(0x[0-9a-f]+\)", target)
    if not match:
      raise ValueError(f"Cannot bundle Linux dependency: {line.strip()}")
    if name in GLIBC_LIBRARIES or name.startswith("ld-linux-"):
      continue
    library = libraries / name
    shutil.copy2(match[1], library)
    library.chmod(library.stat().st_mode | stat.S_IWUSR)
    subprocess.run(["patchelf", "--set-rpath", "$ORIGIN", str(library)], check=True)
  subprocess.run(["patchelf", "--set-rpath", "$ORIGIN/lib", str(launcher)], check=True)


def bundle_macos(launcher):
  try:
    from delocate.delocating import delocate_path
  except ImportError as error:
    raise ValueError("Install delocate to bundle macOS release dependencies") from error

  # Homebrew's SDL2 compatibility layer opens SDL3 at runtime via dlopen.
  # Seed it alongside the launcher so delocate also scans its dependencies.
  prefix = subprocess.check_output(["brew", "--prefix", "sdl3"], text=True).strip()
  sdl3 = Path(prefix) / "lib" / "libSDL3.dylib"
  shutil.copy2(sdl3, launcher.parent)
  delocate_path(str(launcher.parent), str(launcher.parent),
                executable_path=str(launcher.parent), sanitize_rpaths=True)
  for binary in (*launcher.parent.glob("*.dylib"), launcher):
    binary.chmod(binary.stat().st_mode | stat.S_IWUSR)
    subprocess.run(["codesign", "--force", "--sign", "-", str(binary)], check=True)
