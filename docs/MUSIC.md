# Writing music in Lua

The SDL music player synthesizes notes at runtime. Start the sample game to hear a generated melody and bass. Firing cues the action arrangement and a full reload cues the calm arrangement, both at the next bar. The gameplay cues live in `scripts/states/game.state.lua`.

```lua
local score = [[
tempo 120 /4
meter 4/4
scale C major
beam connected

voice lead
instrument bright
| c4/4 [d4/8 e4/8] g4/4{accent} e4/4 |

voice bass
instrument sine
| @1:2/2 @5:2/2 |
]]

function onEnter()
  local ok, message = music.play(score, true)
  if not ok then print(message) end
end

function onExit()
  music.stop()
end
```

## Playback

- `music.play(score, loop)` starts the score immediately and replaces current playback. `loop` defaults to `false`.
- `music.queue(score, loop)` switches to the new score at the next available bar line. It starts immediately when playback is idle. Each call replaces any queued score.
- `music.compose(options)` generates two bars of melody and bass and queues them as a loop. It starts immediately when playback is idle.
- `music.stop()` fades out the current score and clears any queued score. Call it from `onExit` when music belongs to that state.
- Play, queue, and compose return `true` on success or `nil, message` if the score, options, or audio device cannot be used. A rejected score leaves playback intact. The audio device opens the first time a score plays.

## Generating variations

```lua
music.compose { scale = "D minor", style = "action", tempo = 110, seed = 12 }
```

- `scale` defaults to `C major`. Use a named tonic with `major` or `minor`. The lead and bass draw from the same scale and share a harmonic progression.
- `style` defaults to `calm`, with sustained tones and longer bass notes. `action` uses a brighter lead, plucked bass, and more eighth notes.
- `tempo` defaults to `110` quarter notes per minute. Generated phrases use `4/4`.
- `seed` defaults to `0`. Use the same seed and settings to replay a phrase, or change the seed to select a different variation.

Call the composer when your game changes music cues. If several cues arrive before the bar line, the most recent successful call supplies the next phrase. For authored variations, pass score text to `music.queue`.

## Score notation

Put score settings before the first voice. Each line of music begins and ends with `|`, with a shared `|` between bars on the same line. Each bar must fill the meter. Use `--` for comments.

| Text | Meaning |
| --- | --- |
| `tempo 120 /4` | 120 quarter-note pulses per minute. Use `tempo 80 /4.` for dotted-quarter pulses. Defaults to 120 quarter-note pulses. |
| `meter 4/4` | Four quarters per bar. `6/8` holds six eighths per bar. Defaults to `4/4`. |
| `c4/4`, `f#4/8`, `bb4/16` | C4 quarter note, F-sharp eighth note, and B-flat sixteenth note. Each note has its own octave and accidental. |
| `r/8`, `c4/4.` | An eighth-note rest and a dotted quarter note. A dot adds half the written duration. Durations range from `/1` to `/64` in powers of two. |
| `scale G major`, `@7:4/4` | The seventh degree of G major starting from G4, which gives F-sharp in octave 5. Named pitches use their written accidentals. Time and register work the same way in major and natural minor. The default scale is C major. |
| `beam connected`, `[d4/8 e4/8]` | Groups two or more pitched eighth notes or shorter notes. `connected` holds each interior note to the next onset. `plain` is the default. |
| `c4/8{stem=down}` | Accepts `stem=up` or `stem=down` as a visual hint. Unbeamed eighth notes imply one flag, sixteenths imply two, and shorter values follow the same pattern. Playback uses the written duration and articulation. |
| `c4/8{accent,staccato}` | Plays the note louder with a shorter gate. Staccato takes precedence over a connected beam. |
| `voice bass`, `instrument sine` | Give each voice a unique name and one instrument. Voices play together and fill the same number of bars. A score with no explicit voice uses a single lead voice. |

Available instruments are `sine` for a sustained pure tone, `pluck` for a decaying sine, `bright` for a pluck with harmonics, and `triangle` for a sustained triangle tone. The default is `sine`.

## Entity sound effects

Add a `SoundEffectComponent` to an entity's `components` table and give each effect a name and a short score. Call `playSoundEffect(name)` from one of that entity's Lua callbacks.

```lua
components = {
  SoundEffectComponent = {
    effects = {
      pickup = {
        volume = 0.5,
        score = [[
          tempo 240
          meter 1/4
          instrument bright
          | c5/8 e5/8 |
        ]]
      }
    }
  }
}

function collect()
  playSoundEffect("pickup")
end
```

`volume` ranges from `0` to `1` and defaults to `1`. Effect scores use the same notation as music and run once for up to five seconds. Up to eight effects can play over the music. A triggered effect begins on the next audio buffer and can finish after its entity is removed. The call returns `true` when playback starts or `nil, message` when the effect is missing, the component is inactive, or audio is unavailable. When all eight effect slots are busy, the existing sounds continue and the new trigger returns `nil, message`.

The sample player has effects for firing and completing a reload. Its projectile has an impact effect.
