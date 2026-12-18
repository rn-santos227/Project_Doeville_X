# Sampled audio and volume settings

Import short effects and music tracks with stable asset IDs.

```sh
python -B tools/game_project.py import path/to/project audio/click.wav --id ui.click --type sound
python -B tools/game_project.py import path/to/project audio/theme.wav --id level.theme --type music
```

Build or package the project to stage the audio. Sound effects are loaded as
short clips. Music reads ahead from disk into a fixed-size buffer and can loop.
Both use the existing SDL output device. Sampled and synthesized playback
share the two volume controls.

```lua
audio.playMusic("level.theme", true)
audio.playEffect("ui.click")
audio.setVolume("music", 0.6)
audio.setVolume("effects", 0.8)
```

| Lua function | Behavior |
| --- | --- |
| `audio.playMusic(id, loop)` | Starts a track on the music bus. |
| `audio.stopMusic()` | Stops the music bus. |
| `audio.playEffect(id)` | Plays a clip on the effects bus. Returns whether a voice was available. |
| `audio.volume(bus)` | Reads the current music or effects gain. |
| `audio.setVolume(bus, gain)` | Saves and applies the gain in the range 0–1. |

Playback and setting commands report failures as `nil, error`. The
`music` table remains the interface for synthesized scores, which also use
the music bus.

## Starter

The starter loops its theme on entry and plays a short WAV-backed tick when
the counter increments. Open Audio with **M** or **left stick click (L3)**.
Use **Up/Down** to select **Music** or **Effects**, and **Left/Right** to adjust
its volume in ten-point steps. The game stores changes in
`settings/audio.volumes` and restores them when you reopen the same built copy.
