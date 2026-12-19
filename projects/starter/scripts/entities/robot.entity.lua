name = "robot"
x = 158
y = 170

local function frame(column, duration, event)
  return { x = column * 24, y = 0, w = 24, h = 24, duration_ms = duration, event = event }
end

components = {
  GraphicsComponent = {
    component = "GraphicsComponent",
    asset_name = "starter.robot",
    width = 60,
    height = 60,
    active = true,
    animation = {
      initial = "idle",
      clips = {
        idle = { frames = { frame(0, 480, "idle_ready"), frame(1, 120) } },
        cheer = {
          loop = false,
          frames = { frame(2, 80, "raise"), frame(3, 170, "tick"), frame(4, 100, "lower") }
        }
      },
      states = {
        idle = { clip = "idle", on = { increment = "cheer" } },
        cheer = { clip = "cheer", on = { increment = "cheer" }, next = "idle" }
      }
    }
  },
  AntennaGlow = {
    component = "ParticleEmitterComponent",
    rate = 16,
    max_particles = 24,
    offset_x = 30, offset_y = 6,
    lifetime_min = 0.35, lifetime_max = 0.55,
    speed_min = 24, speed_max = 42,
    direction = -90, spread = 46,
    start_size = 4, end_size = 1,
    start_color = "#82ffd2", end_color = "#389fb1",
    start_alpha = 210, end_alpha = 0
  },
  CheerSparks = {
    component = "ParticleEmitterComponent",
    burst_count = 18,
    max_particles = 72,
    offset_x = 30, offset_y = 12,
    lifetime_min = 0.35, lifetime_max = 0.65,
    speed_min = 38, speed_max = 105,
    direction = -90, spread = 150,
    gravity_y = 110,
    start_size = 6, end_size = 2,
    start_color = "#ffed99", end_color = "#ff884e",
    start_alpha = 255, end_alpha = 0,
    blend = "add"
  }
}
