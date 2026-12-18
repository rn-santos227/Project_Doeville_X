# Input and saved controls

Keyboard and SDL gamepad input drive the same actions. Authored defaults stay
in Lua. A custom binding overrides only the selected action and device, so
a custom keyboard key can coexist with the default gamepad control.

## Starter controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Increment the counter | Space | A |
| Save the game | S | X |
| Load the game | L | Y |
| Open Controls | Tab | Start |
| Select an action in Controls | Up / Down | D-pad Up / Down |
| Capture a keyboard binding | K | |
| Capture a gamepad binding | G | Right shoulder |
| Cancel, go back, or quit | Esc | B |

In **Controls**, select an action, choose a device, then press the new key
or gamepad control. A successful change is saved immediately. Esc and
gamepad B cancel capture. Controls that are already assigned to another
action are reported so you can pick a different one.

The game stores custom bindings in `settings/input.bindings` under its runtime
directory. Reopen the same built copy to keep them. The project exporter
stages game content independently of this player settings file.

## Lua defaults

```lua
KeysComponent = {
  component = "KeysComponent",
  keys = { { key = "space", action = "action_1" } },
  gamepad = { { control = "a", action = "action_1" } }
}
```

Use the SDL gamepad button names, such as `a`, `leftshoulder`, and `dpup`.
Use a suffix for a digital axis direction, such as `leftx-` for left or
`lefttrigger+` for a trigger. Stick and trigger bindings engage past a
threshold and release closer to neutral. Connected controllers share an
action profile.

State scripts can use the `input` table.

| Function | Result |
| --- | --- |
| `input.isPressed(action)` | Whether the action is currently held on either device. |
| `input.binding(action)` | The effective keyboard and gamepad names, with `nil` for an unassigned device. |
| `input.beginRebind(action, device)` | Starts a capture for `"keyboard"` or `"gamepad"`. Returns whether capture started. |
| `input.rebindResult()` | Consumes the result of the last capture. Returns `nil` while waiting, `"saved"`, `"cancelled"`, or `"error", message`. |

The existing entity-level `isActionPressed(entity, action)` and
`KeysComponent` callbacks also respond to gamepads. Esc, gamepad B, and
the engine's function keys are reserved during capture.
