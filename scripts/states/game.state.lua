state_name = "GameState"
state_category = "STATIC_GAME_STATE"
dimension = "MAPPED"

exit_to_menu_requested = false

local exploration_music = [[
tempo 110 /4
meter 4/4
scale C major
beam connected

voice lead
instrument bright
| c4/4 [d4/8 e4/8] g4/4 e4/4 |
| a4/4 [g4/8 e4/8] d4/4 c4/4 |

voice bass
instrument sine
| @1:2/2 @5:2/2 |
| @6:2/2 @1:2/2 |
]]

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
  local ok, error_message = music.play(exploration_music, true)
  if not ok then print(error_message) end
end

function onExit()
  music.stop()
end
function update() end
function render() end
