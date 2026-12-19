#ifndef ANIMATION_H
#define ANIMATION_H

#include "PlaybackMode.h"

#include <future>
#include <string>
#include <string_view>
#include <vector>

#include <SDL.h>

#include "handlers/resources/ResourcesHandler.h"
#include "utilities/logs_manager/LogsManager.h"

namespace Project::Handlers {
  struct AnimationFrame {
    SDL_Texture* texture = nullptr;
    SDL_Rect source{};
    std::future<SDL_Texture*> future;
    std::string path;
    Uint32 duration = 0;
    std::string event;
  };

  class Animation {
  public:
    explicit Animation(SDL_Renderer* renderer, Project::Utilities::LogsManager& logsManager, Project::Handlers::ResourcesHandler& resourcesHandler);
    ~Animation();

    Animation(const Animation&) = delete;
    Animation& operator=(const Animation&) = delete;
    Animation(Animation&& other) noexcept;
    Animation& operator=(Animation&& other) noexcept;

    bool addFrame(const std::string& imagePath, Uint32 duration);
    bool addFrame(SDL_Texture* texture, SDL_Rect source, Uint32 duration, std::string event);
    
    void setPlaybackMode(PlaybackMode mode);
    void play(bool reset = true);
    void stop();
    void reset();
    void update(double milliseconds);

    struct Step {
      double remaining;
      bool enteredFrame;
    };
    // Advances at most one frame so the controller can process events and state changes in order.
    Step advance(double milliseconds);
    const AnimationFrame* getCurrentFrame();
    std::string_view getCurrentEvent() const { return frames.empty() ? std::string_view{} : frames[currentFrameIndex].event; }
    std::size_t getFrameNumber() const { return frames.empty() ? 0 : currentFrameIndex + 1; }
    PlaybackMode getPlaybackMode() const { return playbackMode; }
    static constexpr int MaxStepsPerUpdate = 4096;
    
    SDL_Texture* getCurrentFrameTexture();
    bool isFinished() const { return finished; }
    bool isPlaying() const { return playing; }
    
  private:
    Project::Utilities::LogsManager& logsManager;
    Project::Handlers::ResourcesHandler& resourcesHandler;

    SDL_Renderer* renderer;
    std::vector<AnimationFrame> frames;
    PlaybackMode playbackMode = PlaybackMode::LOOP;

    double elapsedTime = 0;
    size_t currentFrameIndex = 0;
    
    bool forward = true;
    bool playing = false;
    bool finished = false;
  };
}

#endif
