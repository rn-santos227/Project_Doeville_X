state_name = "GameState"
state_category = "STATIC_GAME_STATE"
dimension = "MAPPED"

exit_to_menu_requested = false

local soundtrack = { scale = "C major", tempo = 110, seed = 0 }
local requested_style
local full_ammo

local function cue_music(style)
  if requested_style == style then return end
  requested_style = style
  soundtrack.style = style
  soundtrack.seed = soundtrack.seed + 1
  local ok, error_message = music.compose(soundtrack)
  if not ok then print(error_message) end
end

layer_scripts = {
  "scripts/layers/gameplay/game.layer.lua",
  "scripts/layers/gameplay/hud.layer.lua"
}

function initialize()
  print("Initializing GameState")
  setBackgroundColor(50, 45, 34, 255)
  setTimeDarknessLayer("game")
  loadMapAsset("grass_map")
  
  spawnEntity("player", nil, nil, "game")
  spawnEntity("teleporter", nil, nil, "game")
  setPlayerEntity("player", 100, 100)

  local seeder_id = startEntitySeeder(nil, "game", nil, { x = 1280, y = 800 })
  addEntityToSeed("ball", seeder_id, 5)
  addEntityToSeed("box", seeder_id, 5)
  addEntityToSeed("wall_v", seeder_id, 5)
  addEntityToSeed("wall_h", seeder_id, 5)

  spawnEntity("health_meter", nil, nil, "hud")
  spawnEntity("ammo_meter", nil, nil, "hud")
  spawnEntity("speed_meter", nil, nil, "hud")

  spawnEntity("game_input")
  spawnEntity("exit_modal", nil, nil, "hud")
end

function show_exit_modal()
  return exit_to_menu_requested
end

function confirm_exit_to_menu()
  exit_to_menu_requested = false
  changeState("MainMenuState")
end

function cancel_exit_to_menu()
  exit_to_menu_requested = false
end

function onEnter()
  full_ammo = getNumericValue("player", "ammo")
  requested_style = nil
  cue_music("calm")
end

function onExit()
  music.stop()
end
function update()
  local ammo = getNumericValue("player", "ammo")
  if ammo == nil then return end
  full_ammo = full_ammo or ammo
  cue_music(ammo < full_ammo and "action" or "calm")
end
function render() end
