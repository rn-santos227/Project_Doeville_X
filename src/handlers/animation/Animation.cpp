#include "Animation.h"

#include <chrono>
#include <cmath>
#include <future>

#include <SDL_image.h>

#include "libraries/constants/NumericConstants.h"

namespace Project::Handlers {
  using Project::Utilities::LogsManager;
  using Project::Handlers::ResourcesHandler;

  Animation::Animation(SDL_Renderer* renderer, LogsManager& logsManager, ResourcesHandler& resourcesHandler)
    : renderer(renderer), logsManager(logsManager), resourcesHandler(resourcesHandler) {
    frames.reserve(Project::Libraries::Constants::INT_TEN);
  }

  Animation::Animation(Animation&& other) noexcept
    : logsManager(other.logsManager),
      resourcesHandler(other.resourcesHandler),
      renderer(other.renderer),
      frames(std::move(other.frames)),
      playbackMode(other.playbackMode),
      elapsedTime(other.elapsedTime),
      currentFrameIndex(other.currentFrameIndex),
      forward(other.forward),
      playing(other.playing),
      finished(other.finished) {
    other.renderer = nullptr;
    other.frames.clear();
  }

  Animation& Animation::operator=(Animation&& other) noexcept {
    if (this != &other) {
      renderer = other.renderer;
      frames = std::move(other.frames);
      playbackMode = other.playbackMode;
      elapsedTime = other.elapsedTime;
      currentFrameIndex = other.currentFrameIndex;
      forward = other.forward;
      playing = other.playing;
      finished = other.finished;

      other.renderer = nullptr;
      other.frames.clear();
    }
    return *this;
  }

  Animation::~Animation() = default;

  bool Animation::addFrame(const std::string& imagePath, Uint32 duration) {
    if (duration == 0) return false;
    AnimationFrame frame;
    frame.future = resourcesHandler.loadTextureAsync(renderer, imagePath);
    frame.path = imagePath;
    frame.duration = duration;
    frames.push_back(std::move(frame));
    return true;
  }

  bool Animation::addFrame(SDL_Texture* texture, SDL_Rect source, Uint32 duration, std::string event) {
    if (!texture || source.w <= 0 || source.h <= 0 || duration == 0) return false;
    frames.push_back({texture, source, {}, {}, duration, std::move(event)});
    return true;
  }

  void Animation::setPlaybackMode(PlaybackMode mode) {
    switch (mode) {
      case PlaybackMode::ONCE:
      case PlaybackMode::LOOP:
      case PlaybackMode::PINGPONG:
      case PlaybackMode::REVERSE:
        playbackMode = mode;
        reset();
        break;

      default:
        logsManager.logWarning("Invalid playback mode");
        break;
    }
  }

  void Animation::play(bool restart) {
    playing = true;
    finished = false;
    if (restart) reset();
  }

  void Animation::stop() {
    playing = false;
  }

  void Animation::reset() {
    currentFrameIndex = playbackMode == PlaybackMode::REVERSE && !frames.empty() ? frames.size() - 1 : 0;
    elapsedTime = 0;
    forward = true;
    finished = false;
  }

  void Animation::update(double milliseconds) {
    for (int i = 0; i < MaxStepsPerUpdate && milliseconds > 0; ++i) {
      milliseconds = advance(milliseconds).remaining;
    }
  }

  Animation::Step Animation::advance(double milliseconds) {
    if (!playing || finished || frames.empty() || !std::isfinite(milliseconds) || milliseconds <= 0) {
      return {0, false};
    }
    const double untilNext = frames[currentFrameIndex].duration - elapsedTime;
    if (milliseconds < untilNext) {
      elapsedTime += milliseconds;
      return {0, false};
    }

    elapsedTime = 0;
    const auto last = frames.size() - 1;
    switch (playbackMode) {
      case PlaybackMode::ONCE:
        if (currentFrameIndex == last) {
          finished = true;
          return {milliseconds - untilNext, false};
        }
        ++currentFrameIndex;
        break;
      case PlaybackMode::LOOP:
        currentFrameIndex = (currentFrameIndex + 1) % frames.size();
        break;
      case PlaybackMode::REVERSE:
        currentFrameIndex = currentFrameIndex == 0 ? last : currentFrameIndex - 1;
        break;
      case PlaybackMode::PINGPONG:
        if (last > 0) {
          if (currentFrameIndex == 0) forward = true;
          if (currentFrameIndex == last) forward = false;
          if (forward) ++currentFrameIndex;
          else --currentFrameIndex;
        }
        break;
      default:
        return {0, false};
    }
    return {milliseconds - untilNext, true};
  }

  const AnimationFrame* Animation::getCurrentFrame() {
    if (frames.empty()) return nullptr;

    AnimationFrame& frame = frames[currentFrameIndex];
    if (!frame.texture && frame.future.valid() &&
        frame.future.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
      SDL_Texture* tex = frame.future.get();
      if (!tex) {
        logsManager.logError("Failed to load animation frame: " + frame.path);
      } else {
        frame.texture = tex;
        frame.source = resourcesHandler.getTextureRegion(renderer, frame.path);
      }
    }

    return &frame;
  }

  SDL_Texture* Animation::getCurrentFrameTexture() {
    const auto* frame = getCurrentFrame();
    return frame ? frame->texture : nullptr;
  }
}
