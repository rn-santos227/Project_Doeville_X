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

This is a discrete solver with adaptive collision steps, bounded to 256 steps
per update and 256 collision steps per integration step. It is not an exact
time-of-impact solver: extremely small colliders, large elapsed times, and deep
stacks can exceed its practical limits. Rotation is integrated separately;
contact impulses do not calculate rotational inertia or contact-point torque.
