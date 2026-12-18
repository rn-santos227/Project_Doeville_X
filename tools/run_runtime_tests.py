"""Run isolated engine regressions, including intentional child-process crashes."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

runtime = Path(sys.argv[1]).resolve()
engine = Path(sys.argv[2]).resolve()
environment = dict(os.environ, SDL_VIDEODRIVER="dummy")
output_directory = runtime.parent / "cache/runtime-tests"
output_directory.mkdir(parents=True, exist_ok=True)


def run(name, command, cwd, expected=None, native=False, env=environment):
    directory = Path(cwd) / "resources/logs/crashes"
    previous = set(directory.glob("*.txt")) if directory.exists() else set()
    result = subprocess.run(command, cwd=cwd, env=env,
                            capture_output=True, text=True, errors="replace", timeout=45)
    (output_directory / (name + ".log")).write_text(
        result.stdout + result.stderr, encoding="utf-8")
    if expected is None:
        if result.returncode:
            raise AssertionError(f"{name} exited {result.returncode}; see {output_directory / (name + '.log')}")
    else:
        assert result.returncode != 0, f"{name} incorrectly returned success"
        created = set(directory.glob("*.txt")) - previous
        assert len(created) == 1, f"{name}: expected one diagnostic report, found {created}"
        report = created.pop()
        text = report.read_text(encoding="utf-8", errors="replace")
        for fragment in expected:
            assert fragment in text, f"{name}: missing {fragment!r} in {report}"
        if native and os.name == "nt":
            dump = report.with_suffix(".dmp")
            assert dump.is_file() and dump.stat().st_size > 32, "Native fault did not create a dump"
            with dump.open("rb") as stream:
                assert stream.read(4) == b"MDMP", "Invalid Windows minidump header"
    print(f"PASS {name}")


run("runtime", [str(runtime)], runtime.parent)
run("engine-smoke", [str(runtime), "--engine-smoke"], runtime.parent)
run("terminate", [str(runtime), "--terminate"], runtime.parent,
    ["phase: crash fixture", "uncaught worker fixture", "report_stack"])
run("abort", [str(runtime), "--abort"], runtime.parent,
    ["phase: crash fixture", "FATAL: signal"])
run("native", [str(runtime), "--native"], runtime.parent,
    ["phase: crash fixture", "Windows exception" if os.name == "nt" else "FATAL: signal"], native=True)
if os.name == "nt":
    run("native-after-init", [str(runtime), "--native-after-init"], runtime.parent,
        ["phase: crash fixture", "Windows exception", "code: 0xc0000005"], native=True)
run("unknown", [str(runtime), "--unknown"], runtime.parent,
    ["phase: crash fixture", "non-standard exception"])
with tempfile.TemporaryDirectory(prefix="startup-failure-", dir=output_directory) as working:
    run("launch-from-another-directory", [str(engine), "--no-error-dialog", "--check-runtime"], working)
    run("startup-failure", [str(engine), "--no-error-dialog", "--runtime-dir", working], working,
        ["phase: initialization", "category: configuration", "Failed to load configuration"])
with tempfile.TemporaryDirectory(prefix="runtime override ", dir=output_directory) as working:
    override = Path(working)
    for directory in ("resources", "scripts"):
        shutil.copytree(engine.parent / directory, override / directory, ignore=shutil.ignore_patterns("logs"))
    config = (engine.parent / "config.ini").read_text(encoding="utf-8")
    (override / "config.ini").write_text(config.replace("opengl = false", "opengl = true"), encoding="utf-8")
    run("opengl-preference-fallback", [str(engine), "--no-error-dialog", "--check-runtime",
                                      "--runtime-dir", working], engine.parent)
    assert "SDL OpenGL renderer unavailable" in (override / "resources/logs/logs.txt").read_text(encoding="utf-8"), (
        "The override directory or OpenGL preference was ignored")

root = Path(__file__).resolve().parents[1]
project_tool = Path(__file__).with_name("game_project.py").resolve()


def export_project(action, source, output):
    subprocess.run([sys.executable, "-B", str(project_tool), action, str(source),
                    "--engine", str(engine), "--output", str(output)],
                   cwd=output.parent, env=environment, check=True, timeout=60)


with tempfile.TemporaryDirectory(prefix="standalone projects ", dir=output_directory) as working:
    work = Path(working)
    sample_build = work / "sample build"
    archive_path = work / "starter.zip"
    export_project("build", root, sample_build)
    export_project("package", root / "projects/starter", archive_path)
    with ZipFile(archive_path) as archive:
        assert not any("/resources/logs/" in name or "/cache/" in name for name in archive.namelist())
        starter_build = work / Path(archive.namelist()[0]).parts[0]
        archive.extractall(work)
        if os.name != "nt":
            for entry in archive.infolist():
                (work / entry.filename).chmod(entry.external_attr >> 16)

    exe_suffix = ".exe" if os.name == "nt" else ""
    starter_launcher = starter_build / ("doeville-starter" + exe_suffix)
    sample_launcher = sample_build / ("doeville-sample" + exe_suffix)
    launch_env = dict(environment)
    if os.name == "nt":
        system = Path(os.environ["SystemRoot"])
        launch_env["PATH"] = os.pathsep.join((str(system / "System32"), str(system)))

    run("packaged-starter", [str(starter_launcher), "--no-error-dialog", "--check-runtime"], sample_build,
        env=launch_env)
    starter_log = starter_build / "resources/logs/logs.txt"
    assert "Initial state 'StarterState' set and entered." in starter_log.read_text(encoding="utf-8")
    assert not (starter_build / "scripts/states/menu.state.lua").exists()
    run("standalone-sample", [str(sample_launcher), "--no-error-dialog", "--check-runtime"], starter_build,
        env=launch_env)
    sample_log = sample_build / "resources/logs/logs.txt"
    assert "Initial state 'MainMenuState' set and entered." in sample_log.read_text(encoding="utf-8")
    run("export-runtime-override", [str(starter_launcher), "--no-error-dialog", "--check-runtime",
                                    "--runtime-dir", str(sample_build)], work, env=launch_env)
    override_log = output_directory / "export-runtime-override.log"
    assert "Initial state 'MainMenuState' set and entered." in override_log.read_text(encoding="utf-8")
    run("starter-loop", [str(runtime), "--starter-smoke"], starter_build)
    save = starter_build / "saves/slot-starter.scene"
    run("starter-save", [str(runtime), "--starter-save"], starter_build)
    first = save.read_text(encoding="utf-8")
    assert first.startswith('DOEVILLE_SCENE 1\nstate "StarterState"\n')
    assert 'entity "starter.counter" "counter" "" 64 100 0 1\n' in first
    assert 'numeric "NumericComponent"\nvalue "count" 1 999999\nend_numeric\n' in first
    run("starter-restart", [str(starter_launcher), "--no-error-dialog", "--check-runtime"], sample_build,
        env=launch_env)
    assert save.read_text(encoding="utf-8") == first
    run("starter-resave", [str(runtime), "--starter-save"], starter_build)
    second = save.read_text(encoding="utf-8")
    assert second == first.replace('"count" 1 999999', '"count" 2 999999')

    invalid = second.replace("DOEVILLE_SCENE 1", "DOEVILLE_SCENE 99", 1)
    save.write_text(invalid, encoding="utf-8")
    run("starter-unsupported-save", [str(runtime), "--starter-smoke"], starter_build)
    assert "Unsupported scene version: 99" in (output_directory / "starter-unsupported-save.log").read_text(encoding="utf-8")
    assert save.read_text(encoding="utf-8") == invalid
    run("exported-sample-loop", [str(runtime), "--engine-smoke"], sample_build)

print("All runtime, standalone project, and crash-report regressions passed")
