import contextlib
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import package
import package_check
from dependency.builder import Builder
from tools import build_support


class BuildSupportTests(unittest.TestCase):
  def setUp(self):
    self.temp = tempfile.TemporaryDirectory()
    self.addCleanup(self.temp.cleanup)
    self.root = Path(self.temp.name)
    root_patch = patch.object(build_support, "ROOT", self.root)
    root_patch.start()
    self.addCleanup(root_patch.stop)

  def write(self, path, content="example"):
    destination = self.root / path
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(content, encoding="utf-8")
    return destination

  def test_source_discovery_includes_deeply_nested_cpp_files(self):
    self.write("src/main.cpp")
    self.write("src/a/b/c/d/Example.cpp")
    self.write("src/a/Example.h")
    self.write("lib/Example.cpp")
    self.assertEqual(build_support.source_files(), ["src/a/b/c/d/Example.cpp", "src/main.cpp"])

  def test_runtime_refresh_copies_configuration_assets_and_dlls(self):
    self.write("config.ini", "width = 1280")
    self.write("resources/style/default.css", "initial")
    self.write("scripts/states/menu.lua")
    self.write("lib/SDL2_build/bin/SDL2.dll")
    self.write("bin/cache/existing.cache", "keep")
    build_support.prepare_runtime()
    self.write("resources/style/default.css", "updated")
    build_support.prepare_runtime()
    self.assertEqual((self.root / "bin/config.ini").read_text(), "width = 1280")
    self.assertEqual((self.root / "bin/resources/style/default.css").read_text(), "updated")
    self.assertTrue((self.root / "bin/scripts/states/menu.lua").is_file())
    self.assertTrue((self.root / "bin/SDL2.dll").is_file())
    self.assertEqual((self.root / "bin/cache/existing.cache").read_text(), "keep")

  def test_clean_preserves_sources_dependencies_cache_and_git(self):
    self.write("build/debug/main.o")
    self.write("bin/game.exe")
    preserved = [self.write(path) for path in ("src/main.cpp", "lib/library.a", "cache/.gitkeep", ".git/index")]
    build_support.clean()
    build_support.clean()
    self.assertFalse((self.root / "build").exists())
    self.assertFalse((self.root / "bin").exists())
    self.assertTrue(all(path.is_file() for path in preserved))

  def test_generated_paths_reject_source_git_and_parent_directory(self):
    for path in ("src", ".git", "build/../../outside", "bin/../.git", "."):
      with self.subTest(path=path), self.assertRaises(ValueError):
        build_support.generated_path(path)


class PackageTests(unittest.TestCase):
  def test_checker_handles_missing_empty_and_installed_packages(self):
    with tempfile.TemporaryDirectory() as directory:
      root = Path(directory)
      (root / "empty").mkdir()
      (root / "installed").mkdir()
      (root / "installed/header.h").write_text("example")
      packages = {
        "missing": {"output_dir": "missing"},
        "empty": {"output_dir": "empty"},
        "installed": {"output_dir": "installed"},
        "unspecified": {},
      }
      with patch.object(package_check, "BASE_DIR", directory):
        self.assertEqual(package_check.check_installed(packages), {
          "missing": False, "empty": False, "installed": True, "unspecified": False,
        })

  def run_installer(self, installed=True, failure=None):
    with tempfile.TemporaryDirectory() as directory:
      root = Path(directory)
      unrelated = root / "unrelated"
      unrelated.mkdir()
      packages = {"Example": {
        "url": "https://example.invalid/package.tar.gz",
        "archive": "package.tar.gz",
        "source_dir": "Example",
        "output_dir": "Example_build",
      }}
      previous_directory = os.getcwd()
      try:
        os.chdir(unrelated)
        with patch.object(package, "__file__", str(root / "package.py")), \
             patch.object(package, "load_packages", return_value=packages), \
             patch.object(package, "DependencyManager") as manager, \
             patch.object(package, "check_installed", return_value={"Example": installed}), \
             contextlib.redirect_stdout(io.StringIO()):
          manager.return_value.process_dependency.side_effect = failure
          status = package.main()
          arguments = manager.return_value.process_dependency.call_args.kwargs
        self.assertEqual(arguments["source_dir"], str(root / "lib/Example"))
        self.assertEqual(arguments["output_dir"], str(root / "lib/Example_build"))
        self.assertFalse((unrelated / "lib").exists())
        return status
      finally:
        os.chdir(previous_directory)

  def test_installer_uses_project_paths_from_another_working_directory(self):
    self.assertEqual(self.run_installer(), 0)

  def test_installer_reports_processing_failure_even_with_stale_installation(self):
    self.assertEqual(self.run_installer(failure=RuntimeError("build failed")), 1)

  def test_installer_reports_missing_output(self):
    self.assertEqual(self.run_installer(installed=False), 1)

  def test_lua_install_command_sets_prefix_once(self):
    with tempfile.TemporaryDirectory() as directory:
      root = Path(directory)
      source = root / "Lua"
      (source / "src").mkdir(parents=True)
      (source / "Makefile").touch()
      (source / "src/luaconf.h").touch()
      with patch("dependency.builder.shutil.which", return_value="make"), \
           patch("dependency.builder.subprocess.run") as run, \
           contextlib.redirect_stdout(io.StringIO()):
        Builder(str(source)).build(str(root / "Lua_build"))
      installation = run.call_args_list[-1].args[0]
      self.assertEqual(sum(argument.startswith("INSTALL_TOP=") for argument in installation), 1)


if __name__ == "__main__":
  unittest.main()
