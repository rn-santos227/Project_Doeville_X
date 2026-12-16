#include "AsyncResourceLoader.h"

#include <algorithm>
#include <limits>
#include <memory>
#include <stdexcept>

#include "utilities/memory/MemoryMappedFile.h"
#include "utilities/compression/CompressionUtils.h"
#include "utilities/texture/TextureUtils.h"
#include "libraries/constants/NumericConstants.h"

namespace Project::Handlers {
  using Project::Utilities::LogsManager;
  using Project::Utilities::PoolAllocator;

  AsyncResourceLoader::AsyncResourceLoader(LogsManager& logsManager, PoolAllocator& pool)
    : logsManager(logsManager), pool(pool) {
    threadCount = std::clamp(std::thread::hardware_concurrency(), 1u, 4u);
    workers.reserve(threadCount);
    try {
      for (size_t i = 0; i < threadCount; ++i) workers.emplace_back(&AsyncResourceLoader::workerLoop, this);
    } catch (...) { stop(); throw; }
  }

  AsyncResourceLoader::~AsyncResourceLoader() {
    stop();
  }

  std::future<SDL_Surface*> AsyncResourceLoader::loadSurface(const std::string& imagePath) {
    Task task;
    task.path = imagePath;
    std::future<SDL_Surface*> fut = task.promise.get_future();
    {
      std::lock_guard<std::mutex> lock(tasksMutex);
      if (!running) { task.promise.set_value(nullptr); return fut; }
      tasks.push(std::move(task));
    }
    cv.notify_one();
    return fut;
  }

  void AsyncResourceLoader::stop() {
    { std::lock_guard<std::mutex> lock(tasksMutex); running = false; }
    cv.notify_all();
    for (auto& w : workers) {
      if (w.joinable()) {
        w.join();
      }
    }
    {
      std::lock_guard<std::mutex> lock(tasksMutex);
      while (!tasks.empty()) {
        tasks.front().promise.set_value(nullptr);
        tasks.pop();
      }
    }
  }

  SDL_Surface* AsyncResourceLoader::loadFromFile(const std::string& path) {
    Project::Utilities::MemoryMappedFile mmf(path);
    if (!mmf.isValid()) {
      logsManager.logError("Failed to memory map: " + path);
      return nullptr;
    }
    const unsigned char* data = mmf.data();
    size_t size = mmf.size();
    SDL_Surface* surface = nullptr;
    if (size > static_cast<size_t>(std::numeric_limits<int>::max())) throw std::runtime_error("Image exceeds SDL input size limit");
    if (path.size() > 3 && path.substr(path.size() - 3) == ".gz") {
      void* block = pool.acquire();
      if (!block) {
        logsManager.logError("Failed to acquire buffer block for: " + path);
        return nullptr;
      }
      const auto release = [this](void* pointer) { pool.release(pointer); };
      std::unique_ptr<void, decltype(release)> buffer(block, release);
      size_t outSize = 0;
      if (!Project::Utilities::CompressionUtils::decompressTo(data, size, static_cast<unsigned char*>(block), pool.getBlockSize(), outSize)) {
        logsManager.logError("Failed to decompress: " + path);
        return nullptr;
      }
      SDL_RWops* rw = SDL_RWFromConstMem(block, static_cast<int>(outSize));
      surface = IMG_Load_RW(rw, 1);
    } else {
      SDL_RWops* rw = SDL_RWFromConstMem(data, static_cast<int>(size));
      surface = IMG_Load_RW(rw, 1);
    }
    return Project::Utilities::TextureUtils::selectMip(
      Project::Utilities::TextureUtils::compress(surface), Project::Libraries::Constants::DEFAULT_MAX_DIM);
  }

  void AsyncResourceLoader::workerLoop() {
    while (true) {
      Task task;
      {
        std::unique_lock<std::mutex> lock(tasksMutex);
        cv.wait(lock, [this] { return !tasks.empty() || !running; });
        if (!running && tasks.empty()) {
          return;
        }
        task = std::move(tasks.front());
        tasks.pop();
      }
      try {
        std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(loadFromFile(task.path), SDL_FreeSurface);
        task.promise.set_value(surface.get());
        surface.release();
      } catch (...) { task.promise.set_exception(std::current_exception()); }
    }
  }
}
