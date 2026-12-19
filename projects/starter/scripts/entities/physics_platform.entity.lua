name = "physics_platform"
x = 242
y = 214

components = {
  TextComponent = { component = "TextComponent", class = "physics_platform", text = "-----  Layer 2  /  Pass through", active = true },
  BoundingBoxComponent = {
    component = "BoundingBoxComponent", active = true, solid = true,
    collision_layer = 2,
    boxes = { { x = 0, y = 8, w = 240, h = 8 } }
  }
}
