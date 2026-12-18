"""Run isolated engine regressions, including intentional child-process crashes."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

runtime = Path(sys.argv[1]).resolve()
engine = Path(sys.argv[2]).resolve()
environment = dict(os.environ, SDL_VIDEODRIVER="dummy")
output_directory = runtime.parent / "cache/runtime-tests"
output_directory.mkdir(parents=True, exist_ok=True)


def run(name, command, cwd, expected=None, native=False):
    directory = Path(cwd) / "resources/logs/crashes"
    previous = set(directory.glob("*.txt")) if directory.exists() else set()
    result = subprocess.run(command, cwd=cwd, env=environment,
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
print("All runtime and crash-report regressions passed")
