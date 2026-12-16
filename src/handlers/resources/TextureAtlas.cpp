#include "TextureAtlas.h"
#include <algorithm>

#include "libraries/constants/NumericConstants.h"

namespace Project::Handlers {
  namespace Constants = Project::Libraries::Constants;
  TextureAtlas::~TextureAtlas() { cleanup(); }

  void TextureAtlas::cleanup() {
    std::lock_guard<std::mutex> lock(mutex);
    for (auto& [renderer, data] : atlases) {
      if (data.texture) {
        SDL_DestroyTexture(data.texture);
        data.texture = nullptr;
      }
    }
    atlases.clear();
  }

  SDL_Texture* TextureAtlas::ensureAtlas(SDL_Renderer* renderer) {
    auto it = atlases.find(renderer);
    if (it != atlases.end()) return it->second.texture;

    AtlasData data;
    data.texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA8888, SDL_TEXTUREACCESS_TARGET, Constants::ATLAS_WIDTH, Constants::ATLAS_HEIGHT);
    if (!data.texture) return nullptr;
    atlases[renderer] = data;
    return data.texture;
  }

  SDL_Texture* TextureAtlas::addTexture(SDL_Renderer* renderer, SDL_Texture* source, int width, int height, const std::string& key) {
    if (!renderer || !source) return nullptr;

    std::lock_guard<std::mutex> lock(mutex);
    SDL_Texture* atlasTexture = ensureAtlas(renderer);
    if (!atlasTexture) return nullptr;

    AtlasData& data = atlases[renderer];
    if (width <= 0 || height <= 0 || width > Constants::ATLAS_WIDTH || height > Constants::ATLAS_HEIGHT) return nullptr;
    auto existing = data.regions.find(key);
    SDL_Rect dest{};
    if (existing != data.regions.end()) {
      // Preserve coordinates held by components during a same-size hot reload.
      if (existing->second.w != width || existing->second.h != height) return nullptr;
      dest = existing->second;
    } else {
      if (data.nextX + width > Constants::ATLAS_WIDTH) {
        data.nextX = 0; data.nextY += data.rowHeight; data.rowHeight = 0;
      }
      if (data.nextY + height > Constants::ATLAS_HEIGHT) return nullptr;
      dest = SDL_Rect{data.nextX, data.nextY, width, height};
    }
    auto* previousTarget = SDL_GetRenderTarget(renderer);
    if (SDL_SetRenderTarget(renderer, atlasTexture) != 0) return nullptr;
    const int copied = SDL_RenderCopy(renderer, source, nullptr, &dest);
    SDL_SetRenderTarget(renderer, previousTarget);
    if (copied != 0) return nullptr;
    if (existing == data.regions.end()) {
      data.regions[key] = dest;
      data.nextX += width;
      data.rowHeight = std::max(data.rowHeight, height);
    }
    return atlasTexture;
  }

  SDL_Rect TextureAtlas::getRegion(SDL_Renderer* renderer, const std::string& key) const {
    std::lock_guard<std::mutex> lock(mutex);
    auto it = atlases.find(renderer);
    if (it == atlases.end()) return SDL_Rect{0,0,0,0};
    const auto& regions = it->second.regions;
    auto rit = regions.find(key);
    if (rit == regions.end()) return SDL_Rect{0,0,0,0};
    return rit->second;
  }
}
