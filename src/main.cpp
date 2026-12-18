#define SDL_MAIN_HANDLED
#include <cstdlib>
#include <cstdio>
#include <exception>
#include <filesystem>
#include <memory>
#include <stdexcept>
#include <string_view>
#include <SDL.h>
#include "core/GameEngine.h"
#include "libraries/keys/Keys.h"
#include "utilities/exception/CrashReporter.h"
#include "utilities/exception/EngineException.h"

namespace {
  namespace fs = std::filesystem;
  using Project::Utilities::EngineException;
  using Project::Utilities::ErrorCategory;

  void selectRuntimeDirectory(const char* requested) {
    if (requested) {
      std::error_code error;
      fs::current_path(fs::path(requested), error);
      if (error) throw EngineException("Cannot open the requested runtime directory: " + error.message(), ErrorCategory::CONFIG);
      return;
    }

    constexpr auto config = Project::Libraries::Keys::CONFIG_FILE;
    std::error_code error;
    // Exported projects own the data beside their launcher. An explicit override still wins.
    std::unique_ptr<char, decltype(&SDL_free)> base(SDL_GetBasePath(), SDL_free);
    const auto bundled = base ? fs::u8path(base.get()) : fs::path{};
    if (!bundled.empty() && fs::is_regular_file(bundled / "project.json", error)) {
      fs::current_path(bundled);
      return;
    }

    if (!fs::is_regular_file(config, error) && !bundled.empty() &&
        fs::is_regular_file(bundled / config, error)) {
      fs::current_path(bundled);
    }
  }
}

int main(int argc, char* argv[]) {
  using Project::Utilities::CrashReporter;
  SDL_SetMainReady();

  bool showDialog = true;
  bool checkRuntime = false;
  const char* runtimeDirectory = nullptr;
  for (int i = 1; i < argc; ++i) {
    const std::string_view argument(argv[i]);
    if (argument == "--no-error-dialog") showDialog = false;
    if (argument == "--check-runtime") checkRuntime = true;
    if (argument == "--runtime-dir") {
      if (i + 1 == argc) {
        std::fprintf(stderr, "--runtime-dir requires a directory\n");
        return EXIT_FAILURE;
      }
      runtimeDirectory = argv[++i];
    }
  }

  std::unique_ptr<Project::Core::GameEngine> engine;
  try {
    selectRuntimeDirectory(runtimeDirectory);
    CrashReporter::install();
    CrashReporter::setPhase("construction");
    engine = std::make_unique<Project::Core::GameEngine>();
    engine->init();
    if (!checkRuntime) engine->run();
    engine->clean();
    if (CrashReporter::hasErrors()) throw std::runtime_error("An engine worker or shutdown operation failed. See the diagnostic report.");
    return EXIT_SUCCESS;
  } catch (...) {
    CrashReporter::install();
    CrashReporter::reportException(std::current_exception());
    engine.reset();
    const char* destination = *CrashReporter::reportPath() ? CrashReporter::reportPath() : "unavailable, see standard error";
    std::fprintf(stderr, "Engine failed. Diagnostic report: %s\n", destination);
    if (showDialog) {
      char message[2300];
      std::snprintf(message, sizeof(message), "The engine stopped because of an error.\nDiagnostic report: %s", destination);
      SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "Engine failure", message, nullptr);
    }
    return EXIT_FAILURE;
  }
}
