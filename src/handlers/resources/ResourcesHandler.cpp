#include "ResourcesHandler.h"
#include <chrono>
#include <memory>
#include <stdexcept>
#include "utilities/exception/CrashReporter.h"

#include "helpers/resource_cleaner/ResourceCleaner.h"
#include "libraries/constants/Constants.h"

namespace Project::Handlers {
  using Project::Utilities::LogsManager;
  using Project::Utilities::MemorySystem;
  using Project::Helpers::ResourceCleaner;

  namespace Constants = Project::Libraries::Constants;

  ResourcesHandler::ResourcesHandler(LogsManager& logsManager)
  : logsManager(logsManager),
    memoryTracker(logsManager),
    resourcePool(Constants::INDEX_FOUR * Constants::ALLOC_1024 * Constants::ALLOC_1024, Constants::BIT_32),
    asyncLoader(logsManager, resourcePool),
    backgroundLoader(logsManager, memoryTracker, resourcePool),
    streamingManager(asyncLoader, backgroundLoader),
    hotReload(logsManager) {
    memoryTracker.setBudget(
      MemorySystem::Textures, 
      Constants::ALLOC_256 * Constants::ALLOC_1024 * Constants::ALLOC_1024
    );
    
    memoryTracker.setBudget(
      MemorySystem::Meshes, 
      Constants::ALLOC_128 * Constants::ALLOC_1024 * Constants::ALLOC_1024
    );
    
    memoryTracker.setBudget(
      MemorySystem::Audio, 
      Constants::ALLOC_64 * Constants::ALLOC_1024 * Constants::ALLOC_1024
    );
  }

  ResourcesHandler::~ResourcesHandler() {
    cleanup();
  }

  void ResourcesHandler::cleanup() {
    {
      std::lock_guard<std::mutex> lock(pendingMutex);
      if (stopped) return;
      stopped = true;
    }
    hotReload.stop();
    asyncLoader.stop();
    std::vector<PendingTexture> pending;
    { std::lock_guard<std::mutex> lock(pendingMutex); pending.swap(pendingTextures); reloads.clear(); }
    for (auto& request : pending) {
      try { SDL_FreeSurface(request.surface.get()); }
      catch (...) { Project::Utilities::CrashReporter::reportException(std::current_exception()); }
      request.result.set_value(nullptr);
    }
    // Cache values borrow from the atlas or fallbackTextures.
    textureCache.clear();
    textureAtlas.cleanup();
    ResourceCleaner::cleanupMap(fallbackTextures, [](SDL_Texture* texture) { SDL_DestroyTexture(texture); });
  }

  void ResourcesHandler::requireOwnerThread() const {
    if (std::this_thread::get_id() != ownerThread) throw std::runtime_error("SDL resource operation must run on the engine thread");
  }

  std::string ResourcesHandler::cacheKey(SDL_Renderer* renderer, const std::string& path) const {
    return std::to_string(reinterpret_cast<uintptr_t>(renderer)) + ":" + path;
  }

  SDL_Texture* ResourcesHandler::upload(SDL_Renderer* renderer, const std::string& path, SDL_Surface* raw) {
    requireOwnerThread();
    std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(raw, SDL_FreeSurface);
    if (!surface) return getFallbackTexture(renderer);
    std::unique_ptr<SDL_Texture, decltype(&SDL_DestroyTexture)> texture(
      SDL_CreateTextureFromSurface(renderer, surface.get()), SDL_DestroyTexture);
    if (!texture) return getFallbackTexture(renderer);
    auto* atlas = textureAtlas.addTexture(renderer, texture.get(), surface->w, surface->h, path);
    return atlas ? atlas : getFallbackTexture(renderer);
  }

  void ResourcesHandler::processPendingLoads() {
    requireOwnerThread();
    std::vector<PendingTexture> ready;
    {
      std::lock_guard<std::mutex> lock(pendingMutex);
      if (stopped) return;
      for (auto& reload : reloads) {
        PendingTexture request{reload.first, reload.second, asyncLoader.loadSurface(reload.second), {}};
        pendingTextures.push_back(std::move(request));
      }
      reloads.clear();
      for (auto it = pendingTextures.begin(); it != pendingTextures.end();) {
        if (it->surface.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
          ready.push_back(std::move(*it));
          it = pendingTextures.erase(it);
        } else ++it;
      }
    }
    for (auto& request : ready) {
      try {
        auto* texture = upload(request.renderer, request.path, request.surface.get());
        { std::lock_guard<std::mutex> lock(textureCacheMutex); textureCache[cacheKey(request.renderer, request.path)] = texture; }
        request.result.set_value(texture);
      } catch (...) { request.result.set_exception(std::current_exception()); }
    }
  }

  std::string ResourcesHandler::getResourcePath(const std::string& relativePath) {
    namespace fs = std::filesystem;

    if (relativePath.empty() || relativePath[0] == '/' || relativePath.find("..") != std::string::npos) {
      logsManager.logError("Invalid resource path: " + relativePath);
      return "";
    }

    std::string basePath = getBasePath();
    if (!basePath.empty() && basePath.back() == '\\') {
      basePath.pop_back();
    }

    fs::path resourceDir = fs::weakly_canonical(fs::path(basePath) / Constants::DEFAULT_RESOURCES_FOLDER);
    fs::path absPath = fs::weakly_canonical(fs::path(basePath) / relativePath);

    std::string resStr = resourceDir.string();
    std::string absStr = absPath.string();

    if (absStr.rfind(resStr, 0) != 0) {
      logsManager.logError("Resource path outside resources directory: " + relativePath);
      return "";
    }

    return absStr;
  }

  SDL_Texture* ResourcesHandler::loadTexture(SDL_Renderer* renderer, const std::string& imagePath) {
    requireOwnerThread();
    auto future = loadTextureAsync(renderer, imagePath);
    while (future.wait_for(std::chrono::milliseconds(1)) != std::future_status::ready) processPendingLoads();
    return future.get();
  }

  std::future<SDL_Texture*> ResourcesHandler::loadTextureAsync(SDL_Renderer* renderer, const std::string& imagePath) {
    std::promise<SDL_Texture*> result;
    auto future = result.get_future();
    std::lock_guard<std::mutex> pendingLock(pendingMutex);
    if (stopped || !renderer) { result.set_value(nullptr); return future; }
    {
      std::lock_guard<std::mutex> lock(textureCacheMutex);
      auto it = textureCache.find(cacheKey(renderer, imagePath));
      if (it != textureCache.end()) { result.set_value(it->second); return future; }
    }
    pendingTextures.push_back(PendingTexture{renderer, imagePath, asyncLoader.loadSurface(imagePath), std::move(result)});
    hotReload.watchFile(imagePath, [this, renderer, imagePath] {
      std::lock_guard<std::mutex> lock(pendingMutex);
      if (!stopped) reloads.emplace_back(renderer, imagePath);
    });
    return future;
  }

  SDL_Texture* ResourcesHandler::cropImage(SDL_Renderer* renderer, const std::string& imagePath, SDL_Rect cropRect) {
    SDL_Texture* fullTexture = loadTexture(renderer, imagePath);
    if (!fullTexture) return nullptr;

    int texWidth, texHeight;
    SDL_QueryTexture(fullTexture, nullptr, nullptr, &texWidth, &texHeight);

    if (cropRect.x < 0 || cropRect.y < 0 || cropRect.w <= 0 || cropRect.h <= 0 || cropRect.x + cropRect.w > texWidth || cropRect.y + cropRect.h > texHeight) {
      logsManager.logWarning("Invalid crop dimensions: (" + 
        std::to_string(cropRect.x) + "," + std::to_string(cropRect.y) + "," + 
        std::to_string(cropRect.w) + "," + std::to_string(cropRect.h) + 
        ") (Image size: " + std::to_string(texWidth) + "x" + std::to_string(texHeight) + ")");
    
      return nullptr;
    }

    SDL_Texture* croppedTexture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA8888, SDL_TEXTUREACCESS_TARGET, cropRect.w, cropRect.h);
    SDL_SetRenderTarget(renderer, croppedTexture);
    SDL_RenderCopy(renderer, fullTexture, &cropRect, nullptr);
    SDL_SetRenderTarget(renderer, nullptr);

    return croppedTexture;
  }

  std::vector<SDL_Texture*> ResourcesHandler::sliceImage(SDL_Renderer* renderer, const std::string& imagePath, int frameWidth, int frameHeight) {
    std::vector<SDL_Texture*> frames;
    SDL_Texture* fullTexture = loadTexture(renderer, imagePath);

    if (!fullTexture) return frames;

    int texWidth, texHeight;
    SDL_QueryTexture(fullTexture, nullptr, nullptr, &texWidth, &texHeight);

    if (frameWidth <= 0 || frameHeight <= 0 || frameWidth > texWidth || frameHeight > texHeight) {
      logsManager.logWarning("Invalid frame size for slicing: " + std::to_string(frameWidth) + "x" + std::to_string(frameHeight) +
      " (Image size: " + std::to_string(texWidth) + "x" + std::to_string(texHeight) + ")");
      return frames;
    }

    const int totalFramesX = texWidth / frameWidth;
    const int totalFramesY = texHeight / frameHeight;
    frames.reserve(totalFramesX * totalFramesY);

    for (int y = 0; y < texHeight; y += frameHeight) {
      for (int x = 0; x < texWidth; x += frameWidth) {
        SDL_Rect srcRect = {x, y, frameWidth, frameHeight};

        if (x + frameWidth > texWidth || y + frameHeight > texHeight) continue;

        SDL_Texture* cropped = cropImage(renderer, imagePath, srcRect);
        if (cropped) frames.push_back(cropped);
      }
    }
    return frames;
  }

  SDL_Rect ResourcesHandler::getTextureRegion(SDL_Renderer* renderer, const std::string& imagePath) {
    return textureAtlas.getRegion(renderer, imagePath);
  }

  std::future<MeshData> ResourcesHandler::loadMeshAsync(const std::string& path) {
    return backgroundLoader.streamMesh(path);
  }

  std::future<AudioData> ResourcesHandler::loadAudioAsync(const std::string& path) {
    return backgroundLoader.streamAudio(path);
  }

  SDL_Texture* ResourcesHandler::getFallbackTexture(SDL_Renderer* renderer) {
    std::lock_guard<std::mutex> lock(fallbackMutex);
    auto it = fallbackTextures.find(renderer);
    if (it != fallbackTextures.end()) {
      return it->second;
    }

    SDL_Surface* surface = SDL_CreateRGBSurfaceWithFormat(0, Constants::INDEX_TWO, Constants::INDEX_TWO, Constants::BIT_32, SDL_PIXELFORMAT_RGBA32);
    if (!surface) {
      logsManager.logError(std::string("Failed to create fallback surface: ") + SDL_GetError());
      return nullptr;
    }

    Uint32 magenta = SDL_MapRGBA(surface->format, Constants::BIT_255, 0, Constants::BIT_255, Constants::BIT_255);
    Uint32 black = SDL_MapRGBA(surface->format, 0, 0, 0, Constants::BIT_255);
    Uint32* pixels = static_cast<Uint32*>(surface->pixels);
    pixels[Constants::INDEX_ZERO] = magenta;
    pixels[Constants::INDEX_ONE] = black;
    pixels[Constants::INDEX_TWO] = black;
    pixels[Constants::INDEX_THREE] = magenta;

    int texW = surface ? surface->w : 0;
    int texH = surface ? surface->h : 0;
    SDL_Texture* texture = SDL_CreateTextureFromSurface(renderer, surface);
    SDL_FreeSurface(surface);
    if (!texture) {
      logsManager.logError(std::string("Failed to create fallback texture: ") + SDL_GetError());
      return nullptr;
    }

    fallbackTextures[renderer] = texture;
    return texture;
  }

  std::string ResourcesHandler::getBasePath() {
    char* basePath = SDL_GetBasePath();
    std::string path = basePath ? basePath : Constants::EMPTY_STRING;
    SDL_free(basePath);
    return path;
  }
}
