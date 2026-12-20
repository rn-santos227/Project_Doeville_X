#include "AtomicFile.h"

#include <chrono>
#include <stdexcept>
#include <utility>

namespace Project::Utilities {
  namespace fs = std::filesystem;

  AtomicFile::AtomicFile(const fs::path& target) : destination(target) {
    const auto parent = destination.parent_path();
    fs::create_directories(parent);
    const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
    for (int attempt = 0; attempt < 64; ++attempt) {
      auto candidate = parent / (".write-" + std::to_string(stamp) + "-" + std::to_string(attempt));
      auto file = candidate / "pending";
      if (fs::create_directory(candidate)) {
        directory = std::move(candidate);
        temporary = std::move(file);
        return;
      }
    }
    throw std::runtime_error("Could not reserve a temporary file for " + destination.string());
  }

  AtomicFile::~AtomicFile() {
    std::error_code ignored;
    fs::remove(temporary, ignored);
    fs::remove(directory, ignored);
  }

  void AtomicFile::commit() {
    fs::rename(temporary, destination);
  }
}
