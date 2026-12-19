# Particle emitters

Add one or more named `ParticleEmitterComponent` entries to an entity's
`components` table. A positive `rate` emits continuously. Lua can trigger
a burst on the same component at any time, including when continuous
emission is paused.

```lua
Exhaust = {
  component = "ParticleEmitterComponent",
  rate = 24,
  burst_count = 12,
  max_particles = 128,
  offset_x = 8, offset_y = 20,
  lifetime_min = 0.3, lifetime_max = 0.6,
  speed_min = 25, speed_max = 70,
  direction = 90, spread = 50,
  gravity_y = 40,
  start_size = 6, end_size = 1,
  start_color = "#ffd166", end_color = "#ef476f",
  start_alpha = 220, end_alpha = 0,
  blend = "add"
}
```

| Settings | Behavior |
| --- | --- |
| `rate`, `emitting` | Particles per second, default `0`. Use `emitting = false` to start paused. |
| `burst_count`, `max_particles` | Default burst size and shared live-particle limit. The defaults are 12 and 256. At the limit, new particles are skipped. The maximum supported rate, burst size, and live-particle limit are 4,096 each. |
| `lifetime_min`, `lifetime_max` | Random lifetime range in seconds, from 0.001 to 60. |
| `speed_min`, `speed_max` | Random launch speed in world units per second. |
| `direction`, `spread` | Center direction and full cone width in degrees. Zero points right and 90 points down. Spread ranges from 0 to 360. |
| `offset_x`, `offset_y` | Birth position relative to the entity. Live particles keep their own positions as the entity moves. |
| `gravity_x`, `gravity_y` | Acceleration in world units per second squared. |
| `start_size`, `end_size` | Quad size interpolated over the particle's lifetime. |
| `start_color`, `end_color`, `start_alpha`, `end_alpha` | Hex RGB colors and 0–255 alpha values interpolated over the particle's lifetime. The default fades from opaque white to transparent. |
| `blend`, `asset_name` | Use `"alpha"` or `"add"` and optionally a registered texture. With no texture, the emitter draws colored squares. |
| `follow_camera`, `seed` | The default is world-space rendering. Use `follow_camera = false` for screen coordinates and set `seed` for repeatable random choices. |

Call the particle API from a Lua state script with the entity ID and the
authored component name.

```lua
particles.burst("ship.player", "Exhaust", 18)
particles.setEmitting("ship.player", "Exhaust", false)
local live = particles.count("ship.player", "Exhaust")
```

`burst` returns the number spawned and uses the configured burst size when
the count is omitted. `count` returns the number of live particles. Both
return `nil` for an unknown emitter. `setEmitting` returns whether it found
the emitter. Stopping continuous emission lets held particles finish their
lifetimes and leaves bursts available.

In the starter, the robot's antenna emits a steady teal glow. Press **Space**
or gamepad **A** to make it cheer. Its animation frame event triggers an
18-particle gold burst.
