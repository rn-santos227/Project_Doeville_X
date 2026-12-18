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
local audio_bus = "music"
local theme_playing = false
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
  elseif audio_open then
    local music_label = audio_bus == "music" and "> Music" or "Music"
    local effects_label = audio_bus == "effects" and "> Effects" or "Effects"
    setEntityText("instructions", string.format("Audio  |  %s %.0f%%    %s %.0f%%",
      music_label, audio.volume("music") * 100, effects_label, audio.volume("effects") * 100))
    setEntityText("controls_hint", "Up/Down: Select    Left/Right: Volume    Esc/B: Back")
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

function initialize()
  setBackgroundColor(24, 32, 44, 255)
  spawnEntity("welcome")
  spawnEntity("instructions")
  spawnEntity("controls_hint")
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

function update()
  local increase, save_game, load_game = pressed("action_1"), pressed("action_2"), pressed("action_3")
  local back, toggle = pressed("escape"), pressed("menu_open")
  local toggle_audio = pressed("action_4")
  local up, down = pressed("move_up"), pressed("move_down")
  local left, right = pressed("move_left"), pressed("move_right")
  local capture_key, capture_pad = pressed("left_action_1"), pressed("left_action_2")
  local result, err = input.rebindResult()
  if result then
    waiting_for = nil
    show_status(result == "saved" and "Binding saved" or (err or "Rebind cancelled"))
    show_controls()
    return
  end
  if waiting_for then return end
  if toggle_audio then
    audio_open = not audio_open
    settings_open = false
    show_controls()
    return
  end
  if toggle then
    settings_open = not settings_open
    audio_open = false
    show_controls()
    return
  end
  if back then
    if settings_open or audio_open then
      settings_open = false
      audio_open = false
      show_controls()
    else
      exitGame()
    end
    return
  end
  if audio_open then
    if up or down then audio_bus = audio_bus == "music" and "effects" or "music" end
    if left ~= right then
      local step = math.floor(audio.volume(audio_bus) * 10 + 0.5)
      local next_step = math.max(0, math.min(10, step + (right and 1 or -1)))
      if next_step ~= step then
        local saved, volume_error = audio.setVolume(audio_bus, next_step / 10)
        if saved then
          if audio_bus == "effects" then play_tick() end
          show_status("Audio settings saved")
        else
          print(volume_error)
          show_status("Audio save failed")
        end
      end
    end
    if up or down or left or right then show_controls() end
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
  if increase then
    addNumericValue(counter_id, "count", 1)
    play_tick()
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
