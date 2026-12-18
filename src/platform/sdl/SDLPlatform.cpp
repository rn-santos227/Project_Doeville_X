#include "SDLPlatform.h"
#include <cstring>

#include "libraries/constants/Constants.h"

namespace Project::Platform {
  using Project::Utilities::LogsManager;

  namespace Constants = Project::Libraries::Constants;
  SDLPlatform::SDLPlatform(LogsManager& logsManager)
    : logsManager(logsManager), rendererAPI(nullptr), 
      window(nullptr), renderer(nullptr), exitRequested(false), initialized(false) {}

  SDLPlatform::~SDLPlatform() {
    cleanup();
  }

  SDL_Renderer* SDLPlatform::getRenderer() const {
    return renderer;
  }

  SDL_Window* SDLPlatform::getWindow() const {
    return window;
  }

  bool SDLPlatform::init(const std::string& title, int width, int height, bool fullscreen, bool vsync, bool opengl) {
    SDL_SetMainReady();
    SDL_SetHint(SDL_HINT_NO_SIGNAL_HANDLERS, "1"); // Preserve the engine crash handlers.
    if (logsManager.checkAndLogError(SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS) < 0, "SDL could not initialize! SDL_Error: " + std::string(SDL_GetError()))) {
      return false;
    }

    Uint32 windowFlags = SDL_WINDOW_SHOWN;
    if (fullscreen) {
      windowFlags |= SDL_WINDOW_FULLSCREEN;
    }

    window = SDL_CreateWindow(title.c_str(), SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, width, height, windowFlags);
    if (logsManager.checkAndLogError(!window, "Window could not be created! SDL_Error: " + std::string(SDL_GetError()))) {
      return false;
    }

    std::string mode = fullscreen ? Constants::FULLSCREEN : Constants::WINDOWED;
    logsManager.logMessage("Window created. Mode: " + mode + ", Size: " + std::to_string(width) + "x" + std::to_string(height));

    const Uint32 rendererFlags = SDL_RENDERER_ACCELERATED | (vsync ? SDL_RENDERER_PRESENTVSYNC : 0);
    if (opengl) {
      for (int index = 0; index < SDL_GetNumRenderDrivers(); ++index) {
        SDL_RendererInfo info{};
        if (SDL_GetRenderDriverInfo(index, &info) == 0 && std::strcmp(info.name, "opengl") == 0) {
          renderer = SDL_CreateRenderer(window, index, rendererFlags);
          break;
        }
      }
      if (!renderer) logsManager.logWarning("SDL OpenGL renderer unavailable. Trying the platform default.");
    }
    if (!renderer) renderer = SDL_CreateRenderer(window, -1, rendererFlags);
    if (!renderer && vsync) renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_ACCELERATED);
    if (!renderer) {
      logsManager.logWarning("Accelerated renderer unavailable. Trying software rendering.");
      renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_SOFTWARE);
    }
    if (logsManager.checkAndLogError(!renderer, "Renderer could not be created! SDL_Error: " + std::string(SDL_GetError()))) {
      return false;
    }

    if (rendererAPI) {
      rendererAPI->init();
    }

    SDL_RendererInfo rendererInfo{};
    if (SDL_GetRendererInfo(renderer, &rendererInfo) == 0 && rendererInfo.name) {
      logsManager.logMessage(std::string("SDL renderer: ") + rendererInfo.name);
    }
    initialized = true;
    return true;
  }

  void SDLPlatform::present() {
    if (rendererAPI) {
      rendererAPI->present();
      return;
    }
    if (renderer) {
      SDL_RenderPresent(renderer);
    } else {
      logsManager.logError("Attempted to present but renderer is null.");
    }
  }

  void SDLPlatform::cleanup() {
    music.close();
    if (renderer) {
      SDL_DestroyRenderer(renderer);
      renderer = nullptr;
    }

    if (window)  {
      SDL_DestroyWindow(window);
      window = nullptr;
    }

    SDL_Quit();
    initialized = false;
  }

  void SDLPlatform::clear() {
    if (rendererAPI) {
      rendererAPI->clear();
      return;
    }

    if (renderer) {
      SDL_SetRenderDrawColor(renderer,
        Constants::DEFAULT_BACKGROUND_COLOR.r,
        Constants::DEFAULT_BACKGROUND_COLOR.g,
        Constants::DEFAULT_BACKGROUND_COLOR.b,
        Constants::DEFAULT_BACKGROUND_COLOR.a);
      SDL_RenderClear(renderer);
    } else {
      logsManager.logError("Attempted to clear but renderer is null.");
    }
  }

  void SDLPlatform::requestExit() {
    exitRequested = true;
  }

  bool SDLPlatform::isExitRequested() const {
    return exitRequested;
  }

  void SDLPlatform::clearExitRequest() {
    exitRequested = false;
  }

  void SDLPlatform::setRendererAPI(std::unique_ptr<RendererAPI> api) {
    rendererAPI = std::move(api);
  }
}
