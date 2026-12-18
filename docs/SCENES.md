# Scene files and save slots

Do this from a Lua game-state callback such as `initialize` or `update`.

```lua
function initialize()
  local loaded, err = scene.load("progress")
  if err then print(err) end
  if not loaded then
    assert(scene.spawn("coin", "cave.coin.01", 120, 80))
  end
end

function save_progress()
  local saved, err = scene.save("progress")
  if not saved then print(err) end
end
```

| Function | Result |
| --- | --- |
| `scene.spawn(template, id [, x, y, layer])` | Creates a scene-local entity using a registered Lua entity template. Returns the supplied ID or `nil, error`. The layer defaults to the first layer when the state uses layers. |
| `scene.save(slot)` | Writes the current state's managed entities to the slot. Returns `true` or `nil, error`. |
| `scene.load(slot)` | Restores the slot into the current state. Returns `true` on success, `false` for an empty slot, or `nil, error`. |
| `scene.loadAuthored(name)` | Loads `scenes/<name>.scene` for the current state. Returns `true`, `false` if the file is missing, or `nil, error`. |

Use an explicit, unique ID for each managed entity. IDs are case-sensitive
and accept up to 128 ASCII letters, digits, dots, underscores, or hyphens.
Layers and template names must still exist when a save is loaded. Keep the
same ID, template, and layer for each authored entity when updating a game.
Use ordinary `spawnEntity` for transient entities such as menu controls.

The loader updates matching entities, recreates missing entities through
their templates, and removes scene-managed entities absent from the slot.
Version 1 stores template and layer names, entity position and active state,
and values and limits from numeric components. Authored components and
scripts come from the templates. Game-specific Lua variables, active
physics velocities, and global entities are outside the v1 snapshot.

Each slot is a data-only text file at `saves/slot-<slot>.scene` under the
selected runtime directory. Slot names accept up to 64 ASCII letters,
digits, underscores, or hyphens. Saves are scoped to the named game state.
The engine validates the format and version before applying a snapshot.
Saving writes a temporary file and replaces the slot after the write succeeds.

Authored scene files use the same format and are staged by the project build
and package commands. The starter opens its authored scene when it has no
usable player save. [Open it in the scene editor](EDITOR.md).

The starter's slot shows the stable ID and persisted counter.

```text
DOEVILLE_SCENE 1
state "StarterState"
entity "starter.counter" "counter" "" 64 100 0 1
numeric "NumericComponent"
value "count" 1 999999
end_numeric
end_entity
end_scene
```
