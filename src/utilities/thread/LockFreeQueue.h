#ifndef LOCK_FREE_QUEUE_H
#define LOCK_FREE_QUEUE_H
#include <deque>
#include <mutex>
#include <utility>
namespace Project::Utilities {
  // Compatibility name. Serialized reclamation prevents access to freed nodes.
  template <typename T>
  class LockFreeQueue {
  public:
    void push(T value) {
      std::lock_guard<std::mutex> lock(mutex);
      values.push_back(std::move(value));
    }
    bool pop(T& result) {
      std::lock_guard<std::mutex> lock(mutex);
      if (values.empty()) return false;
      result = std::move(values.front());
      values.pop_front();
      return true;
    }
    bool empty() const {
      std::lock_guard<std::mutex> lock(mutex);
      return values.empty();
    }
  private:
    mutable std::mutex mutex;
    std::deque<T> values;
  };
}
#endif
