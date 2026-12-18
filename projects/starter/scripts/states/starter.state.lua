state_name = "StarterState"
state_category = "MAIN_MENU_STATE"
dimension = "BOXED"

local counter_id = "starter.counter"
local slot = "starter"
local held = {}

local function show_status(status)
  local count = getNumericValue(counter_id, "count")
  setEntityText("welcome", string.format("Count: %.0f  |  %s", count, status))
end

local function pressed(action)
  local down = isActionPressed("welcome", action)
  local changed = down and not held[action]
  held[action] = down
  return changed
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
  local loaded = restore()
  ensure_counter()
  show_status(loaded and "Restored" or (loaded == false and "New game" or "Load failed"))
end

function onEnter() end
function onExit() end

function update()
  if pressed("action_1") then
    addNumericValue(counter_id, "count", 1)
    show_status("Unsaved")
  end
  if pressed("action_2") then
    local saved, err = scene.save(slot)
    if err then print(err) end
    show_status(saved and "Saved" or "Save failed")
  end
  if pressed("action_3") then
    local loaded = restore()
    ensure_counter()
    show_status(loaded and "Restored" or (loaded == false and "No save yet" or "Load failed"))
  end
end

function render() end
