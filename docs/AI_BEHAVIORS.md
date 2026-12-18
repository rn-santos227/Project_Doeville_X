# Lua entity behaviors

Add a `BehaviorComponent` to the entity's `components` table. The bundled investigation behavior listens for noises and alerts, follows waypoints, and moves on when a lead is unreachable. Give the entity a `MotionComponent` for movement and physics with a solid collider to resolve collisions.

```lua
components = {
  BehaviorComponent = {
    component = "BehaviorComponent",
    script_path = "scripts/behaviors/investigate.behavior.lua",
    settings = { alerts_first = true },
  },
  -- Add movement, collision, and other entity components here.
}
```

A `.behavior.lua` file returns a table with an `update(ctx, state, settings)` function. Each assignment has its own Lua environment, persistent `state` table, copy of `settings`, and engine memory. An update returns a waypoint as `{ x = ..., y = ... }` or `nil` to stop. The engine supplies a fresh `ctx` on each call. Keep durable values in `state` or engine memory. If an update raises an error or returns an invalid waypoint, the engine logs the script path and stops that behavior instance.

| Context method | Result or effect |
| --- | --- |
| `ctx:get_position()`, `ctx:get_delta_time()` | Current position and simulation step in seconds |
| `ctx:get_movement_status()` | `"idle"`, `"moving"`, `"arrived"`, `"blocked"`, or `"unavailable"` for the previous movement request |
| `ctx:get_numeric_value(name)` | Value of a numeric entity attribute, or `nil` if missing |
| `ctx:observe_entity(id, range)` | A table with `visible_position` when seen. It returns `nil` when the entity is absent or inactive. |
| `ctx:remember(state_name, fact, value, seconds[, target_id])` | Stores a boolean, number, string, or point for a simulation-time lifetime. Returns whether the fact was stored. |
| `ctx:recall(state_name, fact[, target_id])` | Stored value and age in seconds, or `nil` when absent or expired |
| `ctx:forget(state_name, fact[, target_id])` | Removes that fact |
| `ctx:recall_events()` | Remembered events in receipt order. Each has `id`, `type` (`"noise"` or `"alert"`), `origin`, `position`, `source_id`, `target_id`, `age_seconds`, `radius`, and `memory_seconds`. Missing IDs are empty strings. |
| `ctx:forget_event(id)` | Removes a remembered event after it has been investigated or ruled out |
| `ctx:emit_noise(position, radius[, seconds])` | Queues a noise for the next behavior tick. Its default memory lifetime is five seconds. |
| `ctx:emit_alert(position, radius[, target_id[, seconds]])` | Queues an alert for entities near the sender. Its default memory lifetime is ten seconds. |
| `ctx:find_path(destination[, subject_id])` | Returns an ordered waypoint array or `nil` when unreachable. A solid entity named by `subject_id` can be approached at its edge. |

Settings accept data tables with boolean, numeric, or string keys, and boolean, numeric, string, or table values. Set `alerts_first = false` to investigate leads in receipt order.
