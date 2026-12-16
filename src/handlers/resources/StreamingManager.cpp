#include "StreamingManager.h"

#include <utility>
#include <stdexcept>

namespace Project::Handlers {
  StreamingManager::StreamingManager(AsyncResourceLoader& texLoader, BackgroundLoader& modelLoader)
    : textureLoader(texLoader), modelLoader(modelLoader) {}

  std::future<SDL_Texture*> StreamingManager::requestTexture(SDL_Renderer* renderer, const std::string& path) {
    return std::async(std::launch::deferred, [renderer, path, owner = std::this_thread::get_id()] {
      if (owner != std::this_thread::get_id()) throw std::runtime_error("Texture upload must run on the requesting render thread");
      std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(IMG_Load(path.c_str()), SDL_FreeSurface);
      return surface ? SDL_CreateTextureFromSurface(renderer, surface.get()) : nullptr;
    });
  }

  std::future<MeshData> StreamingManager::requestModel(const std::string& path) {
    return modelLoader.streamMesh(path);
  }
}
