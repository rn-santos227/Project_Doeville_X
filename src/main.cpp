#define SDL_MAIN_HANDLED
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <memory>
#include <SDL.h>
#include "core/GameEngine.h"
#include "utilities/exception/CrashReporter.h"

int main(int argc, char* argv[]) {
  using Project::Utilities::CrashReporter;
  CrashReporter::install();
  bool showDialog = true;
  for (int i = 1; i < argc; ++i) if (std::strcmp(argv[i], "--no-error-dialog") == 0) showDialog = false;
  std::unique_ptr<Project::Core::GameEngine> engine;
  try {
    CrashReporter::setPhase("construction");
    engine = std::make_unique<Project::Core::GameEngine>();
    engine->init();
    engine->run();
    engine->clean();
    if (CrashReporter::hasErrors()) throw std::runtime_error("An engine worker or shutdown operation failed; see diagnostic report");
    return EXIT_SUCCESS;
  } catch (...) {
    CrashReporter::reportException(std::current_exception());
    engine.reset();
    const char* destination = *CrashReporter::reportPath() ? CrashReporter::reportPath() : "unavailable; see standard error";
    std::fprintf(stderr, "Engine failed. Diagnostic report: %s\n", destination);
    if (showDialog) {
      char message[2300];
      std::snprintf(message, sizeof(message), "The engine stopped because of an error.\nDiagnostic report: %s", destination);
      SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "Engine failure", message, nullptr);
    }
    return EXIT_FAILURE;
  }
}
