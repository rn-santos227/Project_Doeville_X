# Scene editor

Start the editor, then open the printed local URL in a browser.

```sh
python -B tools/game_project.py edit projects/starter
```

Pass a scene name after the project path when the project has several
authored scenes. Use `--port` to choose a local port.

- Select an entity in the hierarchy or the viewport. The hierarchy groups
  entities by layer and shows their stable IDs.
- Change position and active state in the inspector. Numeric components expose
  editable values and limits. Other component details come from the Lua
  templates. The viewport previews registered PNG textures.
- Choose a template and select **Place entity**, then click the viewport.
  Drag existing entities to move them, or focus the viewport and use its
  arrow keys. Hold **Shift** with an arrow key to move 16 pixels.
- Select **Save scene** or press **Ctrl+S** to write the versioned file under
  `scenes/`. The editor reads literal template metadata from `*.entity.lua`.

Build the starter after saving and run the new launcher to see the edited
layout. Existing player saves take precedence when reopening a built copy.

```sh
python -B tools/game_project.py build projects/starter
```

The starter uses the `starter.counter` entity for its counter. It creates a
default counter when the scene has no counter. World scripts and runtime
save slots are managed by the game. [Scene format and Lua API](SCENES.md)
