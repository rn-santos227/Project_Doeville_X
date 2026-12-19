# Sprite animation

Import a PNG sprite sheet as a texture and assign its registered ID to
`GraphicsComponent.asset_name`. Add an `animation` table to define the clips
and the states that play them. Frame coordinates are measured in source pixels
from the sheet's top-left corner.

```lua
GraphicsComponent = {
  component = "GraphicsComponent",
  asset_name = "player.sheet",
  width = 48,
  height = 48,
  animation = {
    initial = "idle",
    clips = {
      idle = { frames = { { x = 0, y = 0, w = 24, h = 24, duration_ms = 500 } } },
      jump = {
        loop = false,
        frames = {
          { x = 24, y = 0, w = 24, h = 24, duration_ms = 80 },
          { x = 48, y = 0, w = 24, h = 24, duration_ms = 180, event = "takeoff" }
        }
      }
    },
    states = {
      idle = { clip = "idle", on = { jump = "jump" } },
      jump = { clip = "jump", next = "idle" }
    }
  }
}
```

Clips loop by default. Set `loop = false` to play a clip once. Each frame
needs a positive integer `duration_ms`. A one-shot state can use `next` to
enter another state as soon as its last frame's duration elapses. Without
`next`, it holds its last frame. Signal transitions defined in `on` start
the target state's clip from the first frame, including transitions back
to the current state. The sprite keeps one display size throughout playback.
It defaults to the initial frame's size when `width` and `height` are omitted.

State scripts use an entity ID to control playback and read events.

```lua
animation.trigger("player.main", "jump")
local name, frame = animation.state("player.main")
local event = animation.pollEvent("player.main")
while event do
  if event.name == "takeoff" then
    audio.playEffect("player.jump")
  end
  event = animation.pollEvent("player.main")
end
```

- `animation.trigger(id, signal)` returns whether the current state accepted the signal.
- `animation.state(id)` returns the active state name and 1-based frame number, or `nil` for an entity without a configured state.
- `animation.pollEvent(id)` removes and returns the oldest queued event, or `nil` when the queue is empty. It contains `name`, `state`, `clip`, and the 1-based `frame`.

Events fire on entering a frame, including the first frame, loop boundaries,
and frames crossed during a long update. An entity retains its most recent
256 unconsumed events. Poll every update for timely delivery.

In the starter, press **Space** or gamepad **A** to make the robot cheer. The
counter sound plays when the robot reaches its highlighted frame, then it
returns to idle.
