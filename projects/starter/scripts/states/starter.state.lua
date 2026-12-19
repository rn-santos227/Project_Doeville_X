state_name = "StarterState"
state_category = "MAIN_MENU_STATE"
dimension = "BOXED"

local counter_id = "starter.counter"
local slot = "starter"
local held = {}
local settings_open = false
local waiting_for
local selected = 1
local audio_open = false
local theme_playing = false
local physics_demo_started = false
local physics_demo_floor
local physics_demo_landed_frames = 0
local actions = {
  { id = "action_1", name = "Increment" },
  { id = "action_2", name = "Save game" },
  { id = "action_3", name = "Load game" }
}
local pad_labels = { leftshoulder = "LB", rightshoulder = "RB", ["lefttrigger+"] = "LT", ["righttrigger+"] = "RT",
                     dpup = "D-pad Up", dpdown = "D-pad Down", dpleft = "D-pad Left", dpright = "D-pad Right" }

local function show_status(status)
  local count = getNumericValue(counter_id, "count")
  setEntityText("welcome", string.format("Count: %.0f  |  %s", count, status))
end

local function pressed(action)
  local down = input.isPressed(action)
  local changed = down and not held[action]
  held[action] = down
  return changed
end

local function controls_for(action)
  local key, pad = input.binding(action)
  return (key or "-") .. "/" .. (pad_labels[pad] or string.upper(pad or "-"))
end

local function show_controls()
  if waiting_for then
    local prompt = waiting_for == "keyboard" and "Press a keyboard key" or "Press a gamepad button or move a stick"
    setEntityText("instructions", "Rebind " .. actions[selected].name .. "  |  " .. prompt)
    setEntityText("controls_hint", "Esc/B: Cancel")
  elseif settings_open then
    local action = actions[selected]
    setEntityText("instructions", string.format("Controls  %d/%d  %s  [%s]", selected, #actions, action.name, controls_for(action.id)))
    setEntityText("controls_hint", "Up/Down: Select    K: Key    G/RB: Pad    Esc/B: Back")
  else
    setEntityText("instructions", string.format("%s: +1    %s: Save    %s: Load",
      controls_for("action_1"), controls_for("action_2"), controls_for("action_3")))
    setEntityText("controls_hint", "Tab/Start: Controls    M/L3: Audio    Esc/B: Quit")
  end
end

local function restore()
  local loaded, err = scene.load(slot)
  if err then print(err) end
  return loaded
end

local function ensure_counter()
  if getNumericValue(counter_id, "count") == nil then
    assert(scene.spawn("counter", counter_id, 64, 100))
  end
end

local function start_physics_demo()
  if physics_demo_started then return end
  local decoration = physics.raycast(260, 150, 260, 206)
  local platform = physics.raycast(260, 150, 260, 320, { mask = 1 << 1 })
  local floor = physics.raycast(260, 150, 260, 320, { mask = 1 << 2, layer = 1 })
  if decoration or not platform or platform.id ~= "physics_platform" or not floor or not floor.id:match("^tilemap%.")
      or platform.distance >= floor.distance or floor.normal_y ~= -1 then
    setEntityText("physics_hint", "Tilemap collision check failed")
    return
  end
  physics_demo_started = true
  physics_demo_floor = floor.y
  spawnEntity("physics_ball")
  setEntityText("physics_hint", "Dropping ball through the grass tiles...")
end

local function check_physics_demo()
  if not physics_demo_floor then return end
  local ball = physics.raycast(260, 150, 260, 320, { mask = 1 })
  if ball and ball.id == "physics_ball" and math.abs(ball.y + 14 - physics_demo_floor) < 1 then
    physics_demo_landed_frames = physics_demo_landed_frames + 1
    if physics_demo_landed_frames >= 8 then
      physics_demo_floor = nil
      setEntityText("physics_hint", "Ball passed through grass and landed on stone.")
      print("Tilemap demo verified: passable grass, filtered platform, and solid tile floor.")
    end
  else
    physics_demo_landed_frames = 0
  end
end

function initialize()
  setBackgroundColor(24, 32, 44, 255)
  assert(loadMapAsset("starter.tilemap", 242, 178))
  spawnEntity("welcome")
  spawnEntity("instructions")
  spawnEntity("controls_hint")
  spawnEntity("robot")
  spawnEntity("physics_platform")
  spawnEntity("physics_floor")
  spawnEntity("physics_hint")
  local loaded = restore()
  if not loaded then
    local authored, err = scene.loadAuthored("starter")
    if not authored then print(err or "Missing authored scene: starter") end
  end
  ensure_counter()
  show_status(loaded and "Restored" or (loaded == false and "New game" or "Load failed"))
  show_controls()
end

function onEnter()
  if theme_playing then return end
  local started, err = audio.playMusic("starter.theme", true)
  theme_playing = started == true
  if err then print(err) end
end

function onExit()
  audio.stopMusic()
  theme_playing = false
end

local function play_tick()
  local _, err = audio.playEffect("starter.tick")
  if err then print(err) end
end

local function play_animation_events()
  local event = animation.pollEvent("robot")
  while event do
    if event.name == "tick" then
      play_tick()
      particles.burst("robot", "CheerSparks")
    end
    event = animation.pollEvent("robot")
  end
end

local function volume_percent(bus)
  return math.floor(audio.volume(bus) * 100 + 0.5)
end

local function open_audio()
  local shown, err = ui.show({
    layout = { anchor = "bottom_right", x = -20, y = -18, width = 348, height = 218 },
    title = "Audio",
    hint = "Arrows / D-pad     Enter / A     Esc / B",
    widgets = {
      { id = "music", type = "slider", label = "Music", value = volume_percent("music"), suffix = "%" },
      { id = "effects", type = "slider", label = "Sound effects", value = volume_percent("effects"), suffix = "%" },
      { id = "back", type = "button", label = "Back" }
    }
  })
  if not shown then print(err) end
  audio_open = shown == true
  settings_open = false
  show_controls()
end

local function close_audio()
  ui.hide()
  audio_open = false
end

local function update_audio()
  local event = ui.pollEvent()
  while event do
    if event.kind == "cancel" or (event.kind == "activate" and event.id == "back") then
      close_audio()
      return
    end
    if event.kind == "change" then
      local saved, err = audio.setVolume(event.id, event.value / 100)
      if saved then
        ui.setValue(event.id, event.value)
        if event.id == "effects" then play_tick() end
        show_status("Audio settings saved")
      else
        ui.setValue(event.id, volume_percent(event.id))
        print(err)
        show_status("Audio save failed")
      end
    end
    event = ui.pollEvent()
  end
end

function update()
  play_animation_events()
  check_physics_demo()
  local increase, save_game, load_game = pressed("action_1"), pressed("action_2"), pressed("action_3")
  local back, toggle = pressed("escape"), pressed("menu_open")
  local toggle_audio = pressed("action_4")
  local up, down = pressed("move_up"), pressed("move_down")
  local capture_key, capture_pad = pressed("left_action_1"), pressed("left_action_2")
  local physics_demo = pressed("interact")
  local result, err = input.rebindResult()
  if result then
    waiting_for = nil
    show_status(result == "saved" and "Binding saved" or (err or "Rebind cancelled"))
    show_controls()
    return
  end
  if waiting_for then return end
  if toggle_audio then
    if audio_open then close_audio() else open_audio() end
    return
  end
  if toggle then
    settings_open = not settings_open
    close_audio()
    show_controls()
    return
  end
  if audio_open then
    update_audio()
    return
  end
  if back then
    if settings_open then
      settings_open = false
      show_controls()
    else
      exitGame()
    end
    return
  end
  if settings_open then
    if up or down then
      selected = (selected - 1 + (down and 1 or -1)) % #actions + 1
      show_controls()
    elseif capture_key or capture_pad then
      local device = capture_key and "keyboard" or "gamepad"
      if input.beginRebind(actions[selected].id, device) then
        waiting_for = device
        show_controls()
      end
    end
    return
  end
  if physics_demo then start_physics_demo() end
  if increase then
    addNumericValue(counter_id, "count", 1)
    if not animation.trigger("robot", "increment") then play_tick() end
    show_status("Unsaved")
  end
  if save_game then
    local saved, err = scene.save(slot)
    if err then print(err) end
    show_status(saved and "Saved" or "Save failed")
  end
  if load_game then
    local loaded = restore()
    ensure_counter()
    show_status(loaded and "Restored" or (loaded == false and "No save yet" or "Load failed"))
  end
end

function render() end
