name = "physics_ball"
x = 253
y = 155

components = {
  TextComponent = { component = "TextComponent", class = "physics_ball", text = "o", active = true },
  BoundingBoxComponent = {
    component = "BoundingBoxComponent", active = true, solid = true, surface = "rest",
    collision_layer = 1, collision_mask = 1 << (3 - 1),
    boxes = { { x = 7, y = 7, radius = 7 } }
  },
  PhysicsComponent = {
    component = "PhysicsComponent", active = true, gravity = true, gravity_scale = 60,
    damping = 0, restitution = 0
  }
}
