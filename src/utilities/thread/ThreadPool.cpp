#include "ThreadPool.h"
#include <algorithm>
#include <stdexcept>
#include <utility>
namespace Project::Utilities {
  ThreadPool& ThreadPool::getInstance() {
    static ThreadPool instance;
    return instance;
  }
  ThreadPool::ThreadPool() {
    const auto count = std::clamp(std::thread::hardware_concurrency(), 2u, 8u);
    workers.reserve(count);
    try {
      for (unsigned i = 0; i < count; ++i) workers.emplace_back(&ThreadPool::worker, this);
    } catch (...) {
      { std::lock_guard<std::mutex> lock(cvMutex); stop = true; }
      cv.notify_all();
      for (auto& thread : workers) thread.join();
      throw;
    }
  }
  ThreadPool::~ThreadPool() {
    { std::lock_guard<std::mutex> lock(cvMutex); stop = true; }
    cv.notify_all();
    for (auto& thread : workers) if (thread.joinable()) thread.join();
  }
  void ThreadPool::setLogger(LogsManager* logger) {
    // A process-wide singleton must not retain an engine-owned logger.
    if (logger) logger->logMessage("ThreadPool: " + std::to_string(workers.size()) + " workers");
  }
  void ThreadPool::enqueue(std::function<void()> job) {
    if (!job) return;
    {
      std::lock_guard<std::mutex> lock(cvMutex);
      if (stop) throw std::runtime_error("ThreadPool is stopping");
      tasks.push(std::move(job));
    }
    cv.notify_one();
  }
  void ThreadPool::wait() {
    std::exception_ptr error;
    {
      std::unique_lock<std::mutex> lock(cvMutex);
      cv.wait(lock, [this] { return tasks.empty() && active == 0; });
      error = std::exchange(failure, nullptr);
    }
    if (error) std::rethrow_exception(error);
  }
  void ThreadPool::worker() {
    while (true) {
      std::function<void()> job;
      {
        std::unique_lock<std::mutex> lock(cvMutex);
        cv.wait(lock, [this] { return stop || !tasks.empty(); });
        if (stop && tasks.empty()) return;
        job = std::move(tasks.front());
        tasks.pop();
        ++active;
      }
      try { job(); }
      catch (...) {
        std::lock_guard<std::mutex> lock(cvMutex);
        if (!failure) failure = std::current_exception();
      }
      {
        std::lock_guard<std::mutex> lock(cvMutex);
        --active;
      }
      cv.notify_all();
    }
  }
}
