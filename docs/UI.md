# Anchored UI panels

Use `ui.show` in a Lua state script to open a screen-space panel. The panel
anchors to the render viewport and recalculates its position when the viewport
changes. UI draws above the scene and global entities.

```lua
assert(ui.show({
  layout = { anchor = "bottom_right", x = -20, y = -18, width = 348, height = 218 },
  title = "Audio",
  hint = "Arrows / D-pad     Enter / A     Esc / B",
  widgets = {
    { type = "slider", id = "music", label = "Music", min = 0, max = 100, step = 10,
      value = audio.volume("music") * 100, suffix = "%" },
    { type = "button", id = "back", label = "Back" }
  }
}))
```

Layout dimensions and offsets use viewport pixels. The anchors are
`top_left`, `top`, `top_right`, `left`, `center`, `right`, `bottom_left`,
`bottom`, and `bottom_right`. Positive offsets move right and down. A panel
defaults to a centered 340 × 220 layout and fits inside the viewport.

Widgets are stacked in declaration order. For custom placement, give a widget
its own `layout` with the same fields. Widget layouts anchor to the panel's
content area, between its title and hint. Widget IDs must be unique within
the panel. Use `type = "label"` to display read-only text. Navigation skips labels.

| Keyboard | Gamepad | Action |
| --- | --- | --- |
| Up / Down | D-pad Up / Down | Move focus through the widget list, wrapping at either end. |
| Left / Right | D-pad Left / Right | Adjust the focused slider by its configured step. |
| Enter | A | Activate the focused button. |
| Esc | B | Send a cancel event to the state script. |

These navigation presses go to the open panel before gameplay input. The
first interactive widget receives focus when the panel opens. Sliders default to 0–100
with ten equal steps. An initial or programmatic value is clamped to the
slider's bounds. Navigation moves to the next step or endpoint.

```lua
function update()
  local event = ui.pollEvent()
  while event do
    if event.kind == "change" and event.id == "music" then
      local saved = audio.setVolume("music", event.value / 100)
      if not saved then ui.setValue("music", audio.volume("music") * 100) end
    elseif event.kind == "cancel" or (event.kind == "activate" and event.id == "back") then
      ui.hide()
    end
    event = ui.pollEvent()
  end
end
```

`pollEvent()` returns the next event or `nil`. A slider change includes
`id` and `value`, a button activation includes `id`, and cancel includes
only `kind`. `ui.isOpen()` reports visibility, `ui.focused()` returns the
focused widget ID, and `ui.value(id)` reads a slider. `ui.setValue(id, value)`
returns the applied value without emitting a change event. Invalid layout or
widget definitions return `nil` and an error from `ui.show`.

In the starter, open Audio with **M** or the **left stick button**. Adjust the
two volume sliders, then select **Back** with **Enter** or **A**. Volume changes
use the existing saved audio settings.
