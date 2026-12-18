# Writing music in Lua

The SDL music player synthesizes notes from text at runtime. Start the sample game to hear a looping score with a bright lead and sine bass. The score lives in `scripts/states/game.state.lua`.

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
- `music.stop()` fades out the current score and clears any queued score. Call it from `onExit` when music belongs to that state.
- Play and queue return `true` on success or `nil, message` if the score or audio device cannot be used. A rejected score leaves playback intact. The audio device opens the first time a score plays.

Compose variations in Lua by assembling score text and passing it to `music.queue`. A variation can use different notes, instruments, tempo, or meter. The switch follows a bar line in the score already playing.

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
