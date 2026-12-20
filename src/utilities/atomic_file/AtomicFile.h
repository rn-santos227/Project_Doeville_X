#ifndef ATOMIC_FILE_H
#define ATOMIC_FILE_H

#include <filesystem>

namespace Project::Utilities {
  class AtomicFile {
  public:
    explicit AtomicFile(const std::filesystem::path& destination);
    ~AtomicFile();
    AtomicFile(const AtomicFile&) = delete;
    AtomicFile& operator=(const AtomicFile&) = delete;

    const std::filesystem::path& temporaryPath() const { return temporary; }
    void commit();

  private:
    std::filesystem::path destination;
    std::filesystem::path directory;
    std::filesystem::path temporary;
  };
}

#endif
