#include "PoolAllocator.h"
#include <limits>
#include <stdexcept>
namespace Project::Utilities {
  PoolAllocator::PoolAllocator(std::size_t size, std::size_t count) : blockSize(size) {
    if (size == 0 || count == 0 || count > std::numeric_limits<std::size_t>::max() / size)
      throw std::invalid_argument("Invalid resource pool dimensions");
    blocks.resize(count);
    inUse.resize(count, false);
    freeIndices.reserve(count);
    for (std::size_t index = 0; index < count; ++index) freeIndices.push_back(index);
  }
  PoolAllocator::~PoolAllocator() = default;
  void* PoolAllocator::acquire() {
    std::lock_guard<std::mutex> lock(mutex);
    if (freeIndices.empty()) return nullptr;
    const auto index = freeIndices.back();
    // Reserve capacity without touching 128 MiB of unused buffers at startup.
    if (!blocks[index]) blocks[index] = std::make_unique<unsigned char[]>(blockSize);
    freeIndices.pop_back();
    inUse[index] = true;
    return blocks[index].get();
  }
  void PoolAllocator::release(void* pointer) {
    if (!pointer) return;
    std::lock_guard<std::mutex> lock(mutex);
    for (std::size_t index = 0; index < blocks.size(); ++index) {
      if (blocks[index].get() == pointer) {
        if (!inUse[index]) throw std::invalid_argument("Resource pool block already released");
        inUse[index] = false;
        freeIndices.push_back(index);
        return;
      }
    }
    throw std::invalid_argument("Pointer does not belong to resource pool");
  }
}
