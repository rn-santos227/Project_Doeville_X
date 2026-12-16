#include "HotReloadWatcher.h"
#include <chrono>
#include "utilities/exception/CrashReporter.h"
namespace Project::Watchers {
  HotReloadWatcher::HotReloadWatcher(Project::Utilities::LogsManager& logs) : logsManager(logs) {}
  HotReloadWatcher::~HotReloadWatcher() { stop(); }
  void HotReloadWatcher::watchFile(const std::string& path, std::function<void()> onChange) {
    std::lock_guard<std::mutex> lock(watchMutex);
    if (stopped) return;
    for (auto& watch : watches) if (watch.path == path) { watch.callback = std::move(onChange); return; }
    std::error_code error;
    auto timestamp = std::filesystem::last_write_time(path, error);
    watches.push_back({path, timestamp, std::move(onChange)});
    if (!running) {
      running = true;
      try { worker = std::thread(&HotReloadWatcher::threadFunc, this); }
      catch (...) { running = false; throw; }
    }
  }
  void HotReloadWatcher::stop() {
    { std::lock_guard<std::mutex> lock(watchMutex); stopped = true; running = false; }
    cv.notify_all();
    if (worker.joinable()) worker.join();
  }
  void HotReloadWatcher::threadFunc() {
    try {
      std::unique_lock<std::mutex> lock(watchMutex);
      while (running) {
        if (cv.wait_for(lock, std::chrono::seconds(1), [this] { return !running; })) break;
        std::vector<std::function<void()>> callbacks;
        for (auto& watch : watches) {
          std::error_code error;
          auto current = std::filesystem::last_write_time(watch.path, error);
          if (!error && current != watch.lastWrite) { watch.lastWrite = current; callbacks.push_back(watch.callback); }
        }
        lock.unlock();
        for (auto& callback : callbacks) if (callback) callback();
        lock.lock();
      }
    } catch (...) { Project::Utilities::CrashReporter::reportException(std::current_exception()); }
  }
}
