#ifndef THREAD_POOL_H
#define THREAD_POOL_H
#include <condition_variable>
#include <exception>
#include <functional>
#include <mutex>
#include <queue>
#include <thread>
#include <vector>
#include "utilities/logs_manager/LogsManager.h"
namespace Project::Utilities {
  class ThreadPool {
  public:
    static ThreadPool& getInstance();
    void setLogger(LogsManager* logger);
    void enqueue(std::function<void()> job);
    // Drains all jobs, then rethrows the first task failure on the calling thread.
    void wait();
  private:
    ThreadPool();
    ~ThreadPool();
    std::vector<std::thread> workers;
    std::queue<std::function<void()>> tasks;
    std::condition_variable cv;
    std::mutex cvMutex;
    bool stop = false;
    size_t active = 0;
    std::exception_ptr failure;
    void worker();
  };
}
#endif
