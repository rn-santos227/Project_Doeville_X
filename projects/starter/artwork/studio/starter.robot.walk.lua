return {
  component = "GraphicsComponent",
  asset_name = "starter.robot.walk",
  animation = {
    initial = "walk",
    clips = {
      ["walk"] = { loop = true, frames = {
        { x = 0, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 24, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 48, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 72, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 96, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 120, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 144, y = 0, w = 24, h = 24, duration_ms = 90 },
        { x = 168, y = 0, w = 24, h = 24, duration_ms = 90 },
      } },
    },
    states = { ["walk"] = { clip = "walk" } },
  },
}
