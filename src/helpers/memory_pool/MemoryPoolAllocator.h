#ifndef MEMORY_POOL_ALLOCATOR_H
#define MEMORY_POOL_ALLOCATOR_H

#include <cstddef>
#include <vector>
#include <new>
#include <limits>

namespace Project::Helpers {
  template <typename T, std::size_t BlockSize = 1024>
  class MemoryPoolAllocator {
  public:
    static_assert(BlockSize > 0, "Pool block size must be positive");
    using value_type = T;

    MemoryPoolAllocator() noexcept = default;
    MemoryPoolAllocator(const MemoryPoolAllocator&) = delete;
    MemoryPoolAllocator& operator=(const MemoryPoolAllocator&) = delete;
    template <class U> constexpr MemoryPoolAllocator(const MemoryPoolAllocator<U, BlockSize>&) noexcept {}

    T* allocate(std::size_t n) {
      if (n > std::numeric_limits<std::size_t>::max() / sizeof(T)) throw std::bad_array_new_length();
      if (n != 1) {
        return static_cast<T*>(::operator new(n * sizeof(T), std::align_val_t(alignof(T))));
      }
      if (!freeList) {
        expandPool();
      }
      Node* head = freeList;
      freeList = head->next;
      return reinterpret_cast<T*>(head);
    }

    void deallocate(T* p, std::size_t n) noexcept {
      if (!p) return;
      if (n != 1) {
        ::operator delete(p, std::align_val_t(alignof(T)));
        return;
      }
      Node* node = reinterpret_cast<Node*>(p);
      node->next = freeList;
      freeList = node;
    }

    ~MemoryPoolAllocator() {
      for (auto& block : blocks) {
        ::operator delete(block, std::align_val_t(alignof(Node)));
      }
    }

  private:
    union Node {
      alignas(T) unsigned char storage[sizeof(T)];
      Node* next;
    };

    std::vector<Node*> blocks;
    Node* freeList = nullptr;

    void expandPool() {
      static_assert(BlockSize <= std::numeric_limits<std::size_t>::max() / sizeof(Node));
      Node* block = static_cast<Node*>(::operator new(sizeof(Node) * BlockSize, std::align_val_t(alignof(Node))));
      try { blocks.push_back(block); }
      catch (...) { ::operator delete(block, std::align_val_t(alignof(Node))); throw; }
      for (std::size_t i = 0; i < BlockSize - 1; ++i) {
        block[i].next = &block[i + 1];
      }
      block[BlockSize - 1].next = nullptr;
      freeList = block;
    }
  };
}

#endif
