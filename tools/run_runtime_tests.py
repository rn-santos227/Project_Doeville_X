"""Run isolated engine regressions, including intentional child-process crashes."""
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

from game_project import load_project
from scene_editor import EditorProject

runtime = Path(sys.argv[1]).resolve()
engine = Path(sys.argv[2]).resolve()
environment = dict(os.environ, SDL_VIDEODRIVER="dummy", SDL_AUDIODRIVER="dummy")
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
    edited_project = work / "starter source"
    shutil.copytree(root / "projects/starter", edited_project)
    editor = EditorProject(load_project(edited_project), None)
    document = editor.get()
    edited = document["scene"]
    counter = next(entity for entity in edited["entities"] if entity["id"] == "starter.counter")
    counter.update(x=208, y=112)
    counter["numeric"]["NumericComponent"]["count"]["value"] = 6
    edited["entities"].append(dict(id="editor.placed", template="grass_preview", layer="",
                                   x=320, y=172, z=0, active=True, numeric={}))
    editor.save(edited, document["revision"])
    starter_script = edited_project / "scripts/states/starter.state.lua"
    with starter_script.open("a", encoding="utf-8") as script:
        script.write("""
local starter_initialize = initialize
local starter_update = update
local saw_cheer_tick = false
local animation_reported = false
local saw_spark_burst = false
local particles_reported = false
function initialize()
  local play = audio.playEffect
  audio.playEffect = function(id)
    local accepted, err = play(id)
    if accepted then print("Started sampled effect " .. id) end
    return accepted, err
  end
  local poll = animation.pollEvent
  animation.pollEvent = function(id)
    local event = poll(id)
    if id == "robot" and event and event.name == "tick" and event.state == "cheer" and event.frame == 2 then
      saw_cheer_tick = true
    end
    return event
  end
  local burst = particles.burst
  particles.burst = function(id, emitter)
    local emitted = burst(id, emitter)
    if id == "robot" and emitter == "CheerSparks" and emitted == 18 then saw_spark_burst = true end
    return emitted
  end
  local poll_ui = ui.pollEvent
  ui.pollEvent = function()
    local event = poll_ui()
    if event and event.kind == "activate" and event.id == "back" then
      print("Starter UI activated Back.")
    end
    return event
  end
  starter_initialize()
end
function update()
  starter_update()
  if saw_cheer_tick and not animation_reported and animation.state("robot") == "idle" then
    animation_reported = true
    print("Starter sprite played cheer, delivered its frame event, and returned to idle.")
  end
  if saw_spark_burst and not particles_reported and particles.count("robot", "AntennaGlow") > 0
      and particles.count("robot", "CheerSparks") > 0 then
    particles_reported = true
    print("Starter particles verified: continuous antenna glow and 18-particle cheer burst.")
  end
end
""")
    export_project("package", edited_project, archive_path)
    with ZipFile(archive_path) as archive:
        assert not any("/resources/logs/" in name or "/cache/" in name or "/saves/" in name or "/settings/" in name
                       for name in archive.namelist())
        starter_build = work / Path(archive.namelist()[0]).parts[0]
        assert f"{starter_build.name}/scenes/starter.scene" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/registry.txt" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/texture-starter.grass.png" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/texture-starter.robot.png" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/tileset-starter.platforms.png" in archive.namelist()
        assert f"{starter_build.name}/scripts/assets/platforms.asset.lua" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/sound-starter.tick.pcm" in archive.namelist()
        assert f"{starter_build.name}/resources/imported/music-starter.theme.pcm" in archive.namelist()
        assert not any("/artwork/" in name or "/audio/" in name or name.endswith("/assets.json") for name in archive.namelist())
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
    starter_messages = starter_log.read_text(encoding="utf-8")
    assert "Initial state 'StarterState' set and entered." in starter_messages
    assert "Imported texture 'starter.grass' loaded (96x96)." in starter_messages
    assert "Imported tileset 'starter.platforms' loaded (32x32)." in starter_messages
    assert "Playing streamed music 'starter.theme'." in starter_messages
    assert "Asset not found or not a texture: starter.grass" not in starter_messages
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
    run("starter-rendering", [str(runtime), "--starter-rendering"], starter_build)
    run("starter-animation", [str(runtime), "--starter-animation"], starter_build)
    animation_demo = (output_directory / "starter-animation.log").read_text(encoding="utf-8")
    assert "Starter sprite played cheer, delivered its frame event, and returned to idle." in animation_demo
    assert animation_demo.count("Started sampled effect starter.tick") == 1
    assert "Starter particles verified: continuous antenna glow and 18-particle cheer burst." in animation_demo
    run("starter-physics", [str(runtime), "--starter-physics"], starter_build)
    physics_demo = (output_directory / "starter-physics.log").read_text(encoding="utf-8")
    assert "Tilemap demo verified: passable grass, filtered platform, and solid tile floor." in physics_demo
    save = starter_build / "saves/slot-starter.scene"
    run("starter-save", [str(runtime), "--starter-save"], starter_build)
    assert "Started sampled effect starter.tick" in (output_directory / "starter-save.log").read_text(encoding="utf-8")
    first = save.read_text(encoding="utf-8")
    assert first.startswith('DOEVILLE_SCENE 1\nstate "StarterState"\n')
    assert 'entity "starter.counter" "counter" "" 208 112 0 1\n' in first
    assert 'entity "editor.placed" "grass_preview" "" 320 172 0 1\n' in first
    assert 'numeric "NumericComponent"\nvalue "count" 7 999999\nend_numeric\n' in first
    run("starter-restart", [str(starter_launcher), "--no-error-dialog", "--check-runtime"], sample_build,
        env=launch_env)
    assert save.read_text(encoding="utf-8") == first
    run("starter-resave", [str(runtime), "--starter-save"], starter_build)
    second = save.read_text(encoding="utf-8")
    assert second == first.replace('"count" 7 999999', '"count" 8 999999')

    run("starter-gamepad", [str(runtime), "--starter-gamepad"], starter_build)
    gamepad_save = save.read_text(encoding="utf-8")
    assert gamepad_save == second.replace('"count" 8 999999', '"count" 9 999999')
    run("starter-rebind", [str(runtime), "--starter-rebind"], starter_build)
    bindings = starter_build / "settings/input.bindings"
    registered = bindings.read_text(encoding="utf-8")
    assert registered == 'DOEVILLE_BINDINGS 1\nACTION_1 keyboard "J"\nACTION_1 gamepad "leftshoulder"\n'
    run("starter-old-controls", [str(runtime), "--starter-old-controls"], starter_build)
    assert save.read_text(encoding="utf-8") == gamepad_save
    run("starter-custom-keyboard", [str(runtime), "--starter-custom-keyboard"], starter_build)
    keyboard_save = save.read_text(encoding="utf-8")
    assert keyboard_save == gamepad_save.replace('"count" 9 999999', '"count" 10 999999')
    run("starter-custom-gamepad", [str(runtime), "--starter-custom-gamepad"], starter_build)
    customized = save.read_text(encoding="utf-8")
    assert customized == keyboard_save.replace('"count" 10 999999', '"count" 11 999999')
    assert bindings.read_text(encoding="utf-8") == registered

    run("starter-audio-mix", [str(runtime), "--starter-audio-mix"], starter_build)
    run("starter-audio-controls", [str(runtime), "--starter-audio-controls"], starter_build)
    ui_demo = (output_directory / "starter-audio-controls.log").read_text(encoding="utf-8")
    assert ui_demo.count("Starter UI activated Back.") == 2
    audio_settings = starter_build / "settings/audio.volumes"
    original_volumes = audio_settings.read_text(encoding="utf-8")
    version, music, effects = original_volumes.splitlines()
    assert version == "DOEVILLE_AUDIO 1"
    assert math.isclose(float(music.split()[1]), 0.8, abs_tol=1e-6)
    assert math.isclose(float(effects.split()[1]), 0.7, abs_tol=1e-6)
    run("starter-audio-restart", [str(starter_launcher), "--no-error-dialog", "--check-runtime"], sample_build,
        env=launch_env)
    audio_restart = (output_directory / "starter-audio-restart.log").read_text(encoding="utf-8")
    assert "Restored audio volumes: music=80% effects=70%" in audio_restart
    assert "Playing streamed music 'starter.theme'." in audio_restart
    assert audio_settings.read_text(encoding="utf-8") == original_volumes

    invalid = customized.replace("DOEVILLE_SCENE 1", "DOEVILLE_SCENE 99", 1)
    save.write_text(invalid, encoding="utf-8")
    run("starter-unsupported-save", [str(runtime), "--starter-smoke"], starter_build)
    assert "Unsupported scene version: 99" in (output_directory / "starter-unsupported-save.log").read_text(encoding="utf-8")
    assert save.read_text(encoding="utf-8") == invalid
    run("exported-sample-loop", [str(runtime), "--engine-smoke"], sample_build)

print("All runtime, standalone project, and crash-report regressions passed")
