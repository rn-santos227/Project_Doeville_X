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
      { key = "l", action = "action_3" }
    },
    bindings = { escape = "quit_game" }
  }
}

function quit_game()
  exitGame()
end
