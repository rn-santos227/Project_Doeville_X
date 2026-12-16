#include "BackgroundLoader.h"

#include <fstream>
#include <iterator>
#include <thread>
#include <stdexcept>

#include "libraries/constants/IndexConstants.h"

namespace Project::Handlers {
  using Project::Utilities::LogsManager;
  using Project::Utilities::MemorySystem;
  using Project::Utilities::MemoryBudgetTracker;
  using Project::Utilities::PoolAllocator;
  using Project::Utilities::TextureUtils::compress;
  using Project::Utilities::TextureUtils::selectMip;

  BackgroundLoader::BackgroundLoader(LogsManager& logsManager, MemoryBudgetTracker& budgetTracker, PoolAllocator& pool)
    : logsManager(logsManager), budgetTracker(budgetTracker), pool(pool) {}

  BackgroundLoader::~BackgroundLoader() = default;

  std::future<SDL_Texture*> BackgroundLoader::streamTexture(SDL_Renderer* renderer, const std::string& path, int maxDim) {
    const auto owner = std::this_thread::get_id();
    // Legacy API: get() performs the GPU upload on its calling render thread.
    return std::async(std::launch::deferred, [renderer, path, maxDim, owner]() {
      if (owner != std::this_thread::get_id()) throw std::runtime_error("Texture upload must run on the requesting render thread");
      SDL_Surface* raw = selectMip(compress(IMG_Load(path.c_str())), maxDim);
      std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(raw, SDL_FreeSurface);
      if (!surface) return static_cast<SDL_Texture*>(nullptr);
      return SDL_CreateTextureFromSurface(renderer, surface.get());
    });
  }

  std::future<MeshData> BackgroundLoader::streamMesh(const std::string& path) {
    auto reserve = budgetTracker.reserver(MemorySystem::Meshes);
    const auto limit = pool.getBlockSize();
    return std::async(std::launch::async, [path, limit, reserve]() {
      std::ifstream file(path, std::ios::binary | std::ios::ate);
      if (!file) throw std::runtime_error("Failed to load mesh: " + path);
      const std::streamsize size = file.tellg();
      if (size <= 0 || static_cast<std::size_t>(size) > limit) throw std::runtime_error("Mesh too large or empty: " + path);
      MeshData data;
      data.size = static_cast<std::size_t>(size);
      data.reservation = reserve(data.size);
      data.data = std::shared_ptr<unsigned char>(new unsigned char[data.size],
        [lease = data.reservation](unsigned char* pointer) { delete[] pointer; });
      file.seekg(0, std::ios::beg);
      if (!file.read(reinterpret_cast<char*>(data.data.get()), size)) throw std::runtime_error("Failed to read mesh: " + path);
      return data;
    });
  }

  std::future<AudioData> BackgroundLoader::streamAudio(const std::string& path) {
    auto reserve = budgetTracker.reserver(MemorySystem::Audio);
    return std::async(std::launch::async, [path, reserve]() {
      AudioData audio;
      if (!SDL_LoadWAV(path.c_str(), &audio.spec, &audio.buffer, &audio.length))
        throw std::runtime_error("Failed to load audio: " + path + " - " + SDL_GetError());
      audio.storage = std::shared_ptr<Uint8>(audio.buffer, SDL_FreeWAV);
      audio.reservation = reserve(audio.length);
      // Tie accounting to storage even when callers keep only the storage handle.
      auto storage = audio.storage;
      audio.storage = std::shared_ptr<Uint8>(audio.buffer,
        [storage, lease = audio.reservation](Uint8*) {});
      return audio;
    });
  }
}
