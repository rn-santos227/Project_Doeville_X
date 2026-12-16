#ifndef POOL_ALLOCATOR_H
#define POOL_ALLOCATOR_H

#include <cstddef>
#include <memory>
#include <vector>
#include <mutex>

namespace Project::Utilities {
  class PoolAllocator {
  public:
    PoolAllocator(std::size_t blockSize, std::size_t blockCount);
    ~PoolAllocator();

    void* acquire();
    void release(void* ptr);
    std::size_t getBlockSize() const { return blockSize; }

  private:
    std::size_t blockSize{0};
    std::vector<std::unique_ptr<unsigned char[]>> blocks;
    std::vector<std::size_t> freeIndices;
    std::vector<bool> inUse;
    std::mutex mutex;
  };
}

#endif
