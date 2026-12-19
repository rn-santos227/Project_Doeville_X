#include "ParticleEmitterComponent.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <stdexcept>

#include "assets/AssetsManager.h"
#include "assets/texture_asset/TextureAsset.h"
#include "handlers/camera/CameraHandler.h"
#include "libraries/constants/FloatConstants.h"
#include "utilities/color/ColorUtils.h"
#include "utilities/lua_state_wrapper/LuaStateWrapper.h"

namespace Project::Components {
  namespace {
    std::atomic<unsigned> nextSeed{1};

    void field(lua_State* lua, const char* key) {
      lua_pushstring(lua, key);
      lua_rawget(lua, -2);
    }

    double number(lua_State* lua, const char* key, double fallback, double low, double high) {
      field(lua, key);
      const bool missing = lua_isnil(lua, -1);
      const auto value = missing ? fallback : lua_tonumber(lua, -1);
      const bool valid = missing || (lua_type(lua, -1) == LUA_TNUMBER && std::isfinite(value) && value >= low && value <= high);
      lua_pop(lua, 1);
      if (!valid) throw std::runtime_error(std::string(key) + " is outside the supported range");
      return value;
    }

    lua_Integer integer(lua_State* lua, const char* key, lua_Integer fallback, lua_Integer low, lua_Integer high) {
      field(lua, key);
      const bool missing = lua_isnil(lua, -1);
      const auto value = missing ? fallback : lua_tointeger(lua, -1);
      const bool valid = missing || (lua_isinteger(lua, -1) && value >= low && value <= high);
      lua_pop(lua, 1);
      if (!valid) throw std::runtime_error(std::string(key) + " must be an integer in the supported range");
      return value;
    }

    bool boolean(lua_State* lua, const char* key, bool fallback) {
      field(lua, key);
      const bool missing = lua_isnil(lua, -1);
      const bool value = missing ? fallback : lua_toboolean(lua, -1) != 0;
      const bool valid = missing || lua_isboolean(lua, -1);
      lua_pop(lua, 1);
      if (!valid) throw std::runtime_error(std::string(key) + " must be a boolean");
      return value;
    }

    std::string string(lua_State* lua, const char* key, const std::string& fallback) {
      field(lua, key);
      if (!lua_isnil(lua, -1) && lua_type(lua, -1) != LUA_TSTRING) {
        throw std::runtime_error(std::string(key) + " must be a string");
      }
      std::size_t size = 0;
      const auto* data = lua_tolstring(lua, -1, &size);
      const std::string result = data ? std::string(data, size) : fallback;
      lua_pop(lua, 1);
      return result;
    }

    SDL_Color color(const std::string& value, Uint8 alpha) {
      const std::size_t start = value.empty() || value.front() != '#' ? 0 : 1;
      if (value.size() - start != 6 || value.find_first_not_of("0123456789abcdefABCDEF", start) != std::string::npos) {
        throw std::runtime_error("particle colors must be #RRGGBB hex strings");
      }
      return Utilities::ColorUtils::hexToRGB(value, alpha);
    }
  }

  ParticleEmitterComponent::ParticleEmitterComponent(SDL_Renderer* renderer, const Handlers::CameraHandler* camera,
      Assets::AssetsManager* assets, Utilities::LogsManager& logs)
    : BaseComponent(logs), renderer(renderer), camera(camera), assets(assets),
      random(nextSeed.fetch_add(1, std::memory_order_relaxed)) {}

  void ParticleEmitterComponent::build(Utilities::LuaStateWrapper& lua, const std::string& tableName) {
    auto* state = lua.get();
    const int top = lua_gettop(state);
    lua_getglobal(state, tableName.c_str());
    particles.clear();
    time = emissionCredit = 0;
    texture = nullptr;
    uv = {0, 0, 1, 1};
    try {
      if (!lua_istable(state, -1)) throw std::runtime_error("expected an emitter settings table");
      Settings config;
      config.rate = number(state, "rate", config.rate, 0, MaxParticles);
      config.burstCount = static_cast<std::size_t>(integer(state, "burst_count", config.burstCount, 0, MaxParticles));
      config.capacity = static_cast<std::size_t>(integer(state, "max_particles", config.capacity, 1, MaxParticles));
      const double lifetimeMin = number(state, "lifetime_min", 0.4, 0.001, 60);
      const double speedMin = number(state, "speed_min", config.speedMin, 0, 10000);
      config.lifetimeMin = static_cast<float>(lifetimeMin);
      config.lifetimeMax = static_cast<float>(number(state, "lifetime_max", std::max(lifetimeMin, 0.8), lifetimeMin, 60));
      config.speedMin = static_cast<float>(speedMin);
      config.speedMax = static_cast<float>(number(state, "speed_max", std::max(speedMin, 65.0), speedMin, 10000));
      config.direction = static_cast<float>(std::remainder(number(state, "direction", config.direction, -1e9, 1e9), 360));
      config.spread = static_cast<float>(number(state, "spread", config.spread, 0, 360));
      config.startSize = static_cast<float>(number(state, "start_size", config.startSize, 0, 4096));
      config.endSize = static_cast<float>(number(state, "end_size", config.endSize, 0, 4096));
      config.offset.x = static_cast<float>(number(state, "offset_x", 0, -10000, 10000));
      config.offset.y = static_cast<float>(number(state, "offset_y", 0, -10000, 10000));
      config.gravity.x = static_cast<float>(number(state, "gravity_x", 0, -10000, 10000));
      config.gravity.y = static_cast<float>(number(state, "gravity_y", 0, -10000, 10000));
      const auto start = string(state, "start_color", "#ffffff");
      config.startColor = color(start, static_cast<Uint8>(integer(state, "start_alpha", 255, 0, 255)));
      config.endColor = color(string(state, "end_color", start), static_cast<Uint8>(integer(state, "end_alpha", 0, 0, 255)));
      const auto blend = string(state, "blend", "alpha");
      if (blend == "add") config.blend = SDL_BLENDMODE_ADD;
      else if (blend != "alpha") throw std::runtime_error("blend must be alpha or add");
      config.followCamera = boolean(state, "follow_camera", true);
      const bool startEmitting = boolean(state, "emitting", true);
      const auto seed = integer(state, "seed", 0, 1, 2147483646);

      const auto assetName = string(state, "asset_name", "");
      if (!assetName.empty()) {
        const auto* asset = assets ? dynamic_cast<Assets::TextureAsset*>(assets->getAsset(assetName)) : nullptr;
        int width = 0, height = 0;
        if (!asset || !asset->getTexture() || SDL_QueryTexture(asset->getTexture(), nullptr, nullptr, &width, &height) != 0 ||
            width <= 0 || height <= 0 || asset->getSourceRect().w <= 0 || asset->getSourceRect().h <= 0) {
          throw std::runtime_error("missing particle texture asset '" + assetName + "'");
        }
        const auto region = asset->getSourceRect();
        uv = {static_cast<float>(region.x) / width, static_cast<float>(region.y) / height,
              static_cast<float>(region.w) / width, static_cast<float>(region.h) / height};
        texture = asset->getTexture();
      }
      if (seed != 0) random.seed(static_cast<std::minstd_rand::result_type>(seed));
      settings = config;
      emitting = startEmitting;
    } catch (const std::exception& error) {
      settings = {};
      settings.capacity = 0;
      emitting = false;
      logsManager.logError("Invalid particle emitter '" + tableName + "': " + error.what());
    }
    lua_settop(state, top);
  }

  void ParticleEmitterComponent::setEmitting(bool enabled) {
    if (emitting == enabled) return;
    emitting = enabled;
    emissionCredit = 0;
  }

  std::size_t ParticleEmitterComponent::burst(std::optional<std::size_t> count) {
    if (!isActive()) return 0;
    const auto emitted = std::min(count.value_or(settings.burstCount), settings.capacity - particles.size());
    for (std::size_t i = 0; i < emitted; ++i) emit(time);
    return emitted;
  }

  void ParticleEmitterComponent::update(float deltaTime) {
    if (!isActive() || !std::isfinite(deltaTime) || deltaTime <= 0) return;
    time += deltaTime;

    if (emitting && settings.rate > 0) {
      // Place births at their scheduled times so large updates do not emit a clump at the end.
      const double credit = emissionCredit + deltaTime * settings.rate;
      const double whole = std::floor(credit);
      emissionCredit = credit - whole;
      const auto attempts = static_cast<std::size_t>(std::min(whole, static_cast<double>(MaxParticles)));
      for (std::size_t i = attempts; i > 0; --i) {
        const double born = time - (i - 1 + emissionCredit) / settings.rate;
        expire(born);
        if (particles.size() < settings.capacity) emit(born);
      }
    }
    expire(time);
  }

  void ParticleEmitterComponent::expire(double now) {
    while (!particles.empty() && particles.front().expires <= now) {
      std::pop_heap(particles.begin(), particles.end(), expiresLater);
      particles.pop_back();
    }
  }

  void ParticleEmitterComponent::emit(double born) {
    const auto sample = [&](float low, float high) {
      return low == high ? low : std::uniform_real_distribution<float>(low, high)(random);
    };
    const float angle = (settings.direction + sample(-settings.spread * 0.5f, settings.spread * 0.5f)) *
      Libraries::Constants::DEG_TO_RAD;
    const float speed = sample(settings.speedMin, settings.speedMax);
    particles.push_back({born, born + sample(settings.lifetimeMin, settings.lifetimeMax),
      {position.x + settings.offset.x, position.y + settings.offset.y},
      {std::cos(angle) * speed, std::sin(angle) * speed}});
    std::push_heap(particles.begin(), particles.end(), expiresLater);
  }

  void ParticleEmitterComponent::render() {
    if (!isActive() || !renderer || particles.empty()) return;
    const auto* view = settings.followCamera ? camera : nullptr;
    const float zoom = view ? view->getZoom() : 1.0f;
    const float cameraX = view ? view->getX() : 0.0f;
    const float cameraY = view ? view->getY() : 0.0f;
    vertices.clear();
    for (const auto& particle : particles) {
      const float age = static_cast<float>(time - particle.born);
      const float progress = static_cast<float>((time - particle.born) / (particle.expires - particle.born));
      const auto lerp = [progress](float first, float last) { return first + (last - first) * progress; };
      const auto channel = [&](Uint8 first, Uint8 last) { return static_cast<Uint8>(std::lround(lerp(first, last))); };
      const auto a = settings.startColor, b = settings.endColor;
      const SDL_Color tint{channel(a.r, b.r), channel(a.g, b.g), channel(a.b, b.b), channel(a.a, b.a)};
      const float half = lerp(settings.startSize, settings.endSize) * zoom * 0.5f;
      if (tint.a == 0 || half <= 0) continue;
      const float x = (particle.origin.x + particle.velocity.x * age + settings.gravity.x * age * age * 0.5f - cameraX) * zoom;
      const float y = (particle.origin.y + particle.velocity.y * age + settings.gravity.y * age * age * 0.5f - cameraY) * zoom;
      if (!std::isfinite(x) || !std::isfinite(y)) continue;
      const SDL_Vertex topLeft{{x - half, y - half}, tint, {uv.x, uv.y}};
      const SDL_Vertex topRight{{x + half, y - half}, tint, {uv.x + uv.w, uv.y}};
      const SDL_Vertex bottomLeft{{x - half, y + half}, tint, {uv.x, uv.y + uv.h}};
      const SDL_Vertex bottomRight{{x + half, y + half}, tint, {uv.x + uv.w, uv.y + uv.h}};
      vertices.insert(vertices.end(), {topLeft, topRight, bottomLeft, topRight, bottomRight, bottomLeft});
    }
    if (vertices.empty()) return;

    SDL_BlendMode previous = SDL_BLENDMODE_NONE;
    if (texture) {
      SDL_GetTextureBlendMode(texture, &previous);
      SDL_SetTextureBlendMode(texture, settings.blend);
    } else {
      SDL_GetRenderDrawBlendMode(renderer, &previous);
      SDL_SetRenderDrawBlendMode(renderer, settings.blend);
    }
    SDL_RenderGeometry(renderer, texture, vertices.data(), static_cast<int>(vertices.size()), nullptr, 0);
    if (texture) SDL_SetTextureBlendMode(texture, previous);
    else SDL_SetRenderDrawBlendMode(renderer, previous);
  }
}
