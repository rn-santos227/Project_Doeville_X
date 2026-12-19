# Physics behavior and configuration

Build and run the engine as described in [RUNNING.md](RUNNING.md). From the
project root, run the headless regression suite with:

```powershell
make -j4 test-physics
```

The tests use the engine's actual components and spatial index without opening
a game window. Runtime files and test logs are prepared under `bin/`. Use
`make MODE=debug test-physics` to test a debug build.

## Movement and timing

Standard directional input is normalized: diagonal input has the same maximum
speed and acceleration as horizontal input. Opposing keys cancel. Acceleration
mode retains momentum, while friction slows coasting without reversing it.

Physics updates integrate elapsed time in steps of at most 1/60 second. A
positive `setTickRate()` selects a smaller step; larger values remain capped at
1/60 second. Update-frequency categories and distance from the scene center do
not alter simulation time. Behavior runs before motion, which runs before physics.

Fast bodies take additional collision steps based on their smallest shape
dimension. After a collision, the remaining time uses the new velocity. Non-solid
triggers allow movement to continue; solid triggers block inward movement. Both
invoke `onTrigger()` on the trigger entity at most once per moving body per
physics update.

## Body settings

Add both `PhysicsComponent` and `BoundingBoxComponent` to a colliding moving
entity. `MotionComponent` supplies player movement when needed. For example:

```lua
PhysicsComponent = {
  component = "PhysicsComponent",
  active = true,
  static = false,
  kinematic = false,
  mass = 1.0,
  gravity = false,
  gravity_scale = 1.0,
  density = 0.2,
  friction = 0.2,
  damping = 0.0,
  restitution = 0.5
},
BoundingBoxComponent = {
  component = "BoundingBoxComponent",
  active = true,
  solid = true,
  surface = "bounce",
  friction = 0.2,
  restitution = 0.5,
  boxes = { { x = 0, y = 0, w = 16, h = 16 } }
}
```

| Setting | Effect |
| --- | --- |
| `static = true` | Body stays fixed and has infinite collision mass. A bounding box without physics also acts as a fixed collider. |
| `kinematic = true` | Body follows its prescribed velocity, ignores forces and resistance, and has infinite collision mass. Use `false` for pushable objects such as the sample box and ball. |
| `mass` | Positive mass determines acceleration from force and momentum transfer. Invalid or nonpositive mass has zero inverse collision mass. |
| `gravity` / `gravity_scale` | Enable downward acceleration, independent of mass, and scale it. |
| Physics `friction` | Linear deceleration during free movement, in distance units per second squared. |
| `density` | Exponential velocity decay per second. It preserves movement direction. |
| Bounding-box `friction` | Coulomb friction at contact; combined using the geometric mean of both surfaces. |
| `collision_layer` | Collider membership, an integer from 1 to 32. Defaults to layer 1. |
| `collision_mask` | Unsigned 32-bit bit mask of layers the collider accepts. Defaults to `0xffffffff` (all layers). |
| `restitution` | Bounce coefficient clamped to 0–1; contact uses the lower value from the participating bodies and bounding boxes. |
| `damping` | Additional exponential decay after contact with a fixed collider. |

Forces and acceleration added before an update act throughout that update, then
clear. Apply a sustained force each update. Zero or invalid elapsed time leaves
pending input untouched. Linear speed is capped at 800 distance units per second.
The legacy `force`/push-force setting remains accepted for compatibility; contact
impulses now determine pushing rather than multiplying the other body's velocity.

## Collision response and limits

Rectangles, rotated rectangles, and circles use their actual geometry, including
circle-to-rotated-rectangle contacts. `use_proxy` keeps these shapes in narrow
phase; its bounding rectangle is used for broad-phase queries. Polygon-only and
capsule-only colliders retain their AABB approximation when `use_proxy` is enabled.
Mixed definitions currently resolve the supported rectangles and circles.

Bounce changes the velocity along the contact normal. Tangential motion is
preserved except for contact friction. `rest` and `slide` remove inward normal
velocity; `stick` stops both axes. Separating bodies receive no additional bounce.
Penetration correction is weighted by inverse mass and adds a small separation
margin to prevent repeated overlap. Ignored entities are matched by name or ID.

Contacts and trigger events require both colliders' masks to include the other
collider's layer. Pathfinding applies the same filter when the mover has a
collider. To accept layers 2 and 4, use
`collision_mask = (1 << (2 - 1)) | (1 << (4 - 1))` in `BoundingBoxComponent`.
A zero mask disables contacts and trigger events for that collider. Invalid
filter values log a warning and disable the invalid layer or mask.

This is a discrete solver with adaptive collision steps, bounded to 256 steps
per update and 256 collision steps per integration step. It is not an exact
time-of-impact solver: extremely small colliders, large elapsed times, and deep
stacks can exceed its practical limits. Rotation is integrated separately;
contact impulses do not calculate rotational inertia or contact-point torque.

## Raycasts from Lua

Call `physics.raycast` in a state script with a start and an end in world
coordinates. It returns the nearest surface hit along the segment, or `nil`
for a miss or a zero-length segment. A segment starting inside a shape can hit
its exit. The query reads live colliders, including during state initialization.

```lua
local hit = physics.raycast(64, 100, 400, 100, {
  mask = (1 << (2 - 1)) | (1 << (4 - 1)),
  layer = 1,
  ignore = "player.main",
  include_triggers = true
})
if hit then
  print(hit.id, hit.x, hit.y, hit.normal_x, hit.normal_y, hit.distance)
end
```

| Option | Effect |
| --- | --- |
| `mask` | Select target layers. Defaults to all layers. |
| `layer` | When supplied, require targets' collision masks to include this ray layer. |
| `ignore` | Skip the entity with this ID. |
| `include_triggers` | Include non-solid trigger colliders. Defaults to `false`. |

The hit also includes `fraction` (0–1 along the segment), `layer` (the target's
collision layer), and `trigger` (whether the target is a trigger). Raycasts check
active colliders in the current state, its active scene layers, and global
entities. Ghost surfaces are excluded. Queries test rectangle, rotated rectangle,
circle, polygon, and capsule geometry without invoking collision callbacks.

In the standalone starter, press **R** or the **right stick button** to cast
rays restricted to layers 2 and 3. The ball passes through decorative tiles
and the layer 2 platform, then lands on the solid tiles in layer 3.
