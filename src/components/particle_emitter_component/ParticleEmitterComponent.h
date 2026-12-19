#pragma once

#include <cstddef>
#include <optional>
#include <random>
#include <vector>

#include <SDL.h>

#include "components/BaseComponent.h"
#include "components/PositionableComponent.h"

namespace Project::Assets { class AssetsManager; }
namespace Project::Handlers { class CameraHandler; }

namespace Project::Components {
  class ParticleEmitterComponent : public BaseComponent, public PositionableComponent {
  public:
    ParticleEmitterComponent(SDL_Renderer* renderer, const Handlers::CameraHandler* camera,
                             Assets::AssetsManager* assets, Utilities::LogsManager& logs);

    ComponentType getType() const override { return ComponentType::PARTICLE_EMITTER; }
    void build(Utilities::LuaStateWrapper& lua, const std::string& tableName) override;
    void setEntityPosition(float x, float y) override { position = {x, y}; }
    void update(float deltaTime) override;
    void render() override;

    std::size_t burst(std::optional<std::size_t> count = std::nullopt);
    void setEmitting(bool enabled);
    std::size_t getParticleCount() const { return particles.size(); }
    static constexpr std::size_t MaxParticles = 4096;

  private:
    struct Settings {
      double rate = 0;
      std::size_t burstCount = 12;
      std::size_t capacity = 256;
      float lifetimeMin = 0.4f, lifetimeMax = 0.8f;
      float speedMin = 25, speedMax = 65;
      float direction = -90, spread = 360;
      float startSize = 5, endSize = 1;
      SDL_Color startColor{255, 255, 255, 255};
      SDL_Color endColor{255, 255, 255, 0};
      SDL_FPoint offset{};
      SDL_FPoint gravity{};
      SDL_BlendMode blend = SDL_BLENDMODE_BLEND;
      bool followCamera = true;
    };

    struct Particle {
      double born;
      double expires;
      SDL_FPoint origin;
      SDL_FPoint velocity;
    };

    static bool expiresLater(const Particle& first, const Particle& second) {
      return first.expires > second.expires;
    }
    void expire(double now);
    void emit(double born);

    SDL_Renderer* renderer;
    const Handlers::CameraHandler* camera;
    Assets::AssetsManager* assets;
    SDL_Texture* texture = nullptr;
    SDL_FRect uv{0, 0, 1, 1};
    SDL_FPoint position{};
    Settings settings;
    bool emitting = true;
    double time = 0;
    double emissionCredit = 0;
    std::minstd_rand random;
    std::vector<Particle> particles;
    std::vector<SDL_Vertex> vertices;
  };
}
