name = "welcome"
x = 42
y = 52
group = "ui"

components = {
  TextComponent = {
    component = "TextComponent",
    class = "welcome",
    text = "Count: 0",
    active = true
  },
  KeysComponent = {
    component = "KeysComponent",
    active = true,
    keys = {
      { key = "escape", action = "escape" },
      { key = "space", action = "action_1" },
      { key = "s", action = "action_2" },
      { key = "l", action = "action_3" },
      { key = "m", action = "action_4" },
      { key = "r", action = "interact" },
      { key = "tab", action = "menu_open" },
      { key = "up", action = "move_up" },
      { key = "down", action = "move_down" },
      { key = "left", action = "move_left" },
      { key = "right", action = "move_right" },
      { key = "k", action = "left_action_1" },
      { key = "g", action = "left_action_2" }
    },
    gamepad = {
      { control = "b", action = "escape" },
      { control = "a", action = "action_1" },
      { control = "x", action = "action_2" },
      { control = "y", action = "action_3" },
      { control = "leftstick", action = "action_4" },
      { control = "rightstick", action = "interact" },
      { control = "start", action = "menu_open" },
      { control = "dpup", action = "move_up" },
      { control = "dpdown", action = "move_down" },
      { control = "dpleft", action = "move_left" },
      { control = "dpright", action = "move_right" },
      { control = "rightshoulder", action = "left_action_2" }
    }
  }
}
