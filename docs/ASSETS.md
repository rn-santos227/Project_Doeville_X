# Importing assets

The asset pipeline imports PNG textures and PCM WAV audio for standalone Lua
projects. Put each source inside the project, such as `artwork/grass.png`. The
source path in each command is relative to the project directory.

```sh
python -B tools/game_project.py import path/to/project artwork/grass.png --id level.grass
python -B tools/game_project.py reimport path/to/project level.grass
```

Import records the asset in the project's versioned `assets.json` registry.
Choose an ID once and use it in Lua. IDs accept up to 64 lowercase ASCII
letters, digits, dots, underscores, and hyphens, starting with a letter or
digit. Each ID must be unique across the project's imported and Lua-defined
assets.

After changing the source image, run `reimport` before the next build or
package. Use `--source` to point the same ID at a renamed or replacement file.

```sh
python -B tools/game_project.py reimport path/to/project level.grass --source artwork/new-grass.png
```

The importer checks PNG framing, chunk checksums, and dimensions. Images
can be up to 2048 pixels on either side and 32 MiB on disk. Build and package
check that the source matches its recorded content hash. They stage the
runtime registry and textures under `resources/imported/`. Keep source
artwork and `assets.json` with the project to support future reimports.
At runtime, loaded textures share the engine's texture atlas.

Use `--type sound` for a short effect or `--type music` for a streamed track.
The importer accepts 16-bit mono or stereo PCM WAV at 8–96 kHz. Sound effects
can be up to five seconds. The export commands convert WAVs to 48 kHz mono PCM
in the runtime bundle. Reimport preserves both the ID and the asset type.
[Sampled audio and volume settings](AUDIO.md)

Give a Lua graphics component the registered ID. The starter uses the
following component to display its imported texture.

```lua
GraphicsComponent = {
  component = "GraphicsComponent",
  asset_name = "starter.grass",
  active = true
}
```

## Tilesets and tilemaps

Import a PNG tileset with the width and height of one cell. The image must be
an exact grid with no margins or spacing. Reimport keeps the stable ID and
cell size and checks that the replacement image still fits the grid.

```sh
python -B tools/game_project.py import path/to/project artwork/tiles.png --id level.tiles --type tileset --tile-size 16 16
python -B tools/game_project.py reimport path/to/project level.tiles
```

Author a map asset under `scripts/assets/` in a file ending in `.asset.lua`.
Use rows of equal length. Tile IDs start at `1` in the PNG's top-left cell
and increase left to right, then top to bottom. A `0` cell is empty. Maps
support up to 4,096 cells on either axis and 262,144 cells in total.

```lua
function getAsset()
  return {
    name = "level.start",
    category = "map",
    tileset = "level.tiles",
    solid_tiles = { 2 },
    collision_layer = 3,
    map = {
      { 1, 1, 0, 1 },
      { 2, 2, 2, 2 }
    }
  }
end
```

Load the map in the state's `initialize()` with
`loadMapAsset("level.start", 64, 128)`. The two optional coordinates place
the map in world space. The renderer draws it behind entities and scrolls
with the camera. A `MAPPED` state uses one map for its world bounds. A
`BOUNDED` state clips the tiles and their colliders to its configured bounds.

Only IDs in `solid_tiles` block movement. The static tile colliders use the
same [collision layers, masks, and raycasts](PHYSICS.md) as entity colliders.
`collision_layer` defaults to `1` and `collision_mask` defaults to all layers.
In a state with scene layers, solid tiles go into the first camera-following
layer by default. Pass the target gameplay layer as the fourth argument to
`loadMapAsset` when bodies in a different layer should collide with the tiles.
