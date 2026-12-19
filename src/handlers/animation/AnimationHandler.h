#ifndef ANIMATION_HANDLER_H
#define ANIMATION_HANDLER_H

#include "Animation.h"

#include <deque>
#include <optional>
#include <string>
#include <unordered_map>

#include "utilities/logs_manager/LogsManager.h"

namespace Project::Handlers {
  struct AnimationState {
    std::string clip;
    std::string next;
    std::unordered_map<std::string, std::string> transitions;
  };

  struct AnimationEvent {
    std::string name;
    std::string state;
    std::string clip;
    std::size_t frame;
  };

  class AnimationHandler {
    public:
      explicit AnimationHandler(SDL_Renderer* renderer, Project::Utilities::LogsManager& logsManager);
      ~AnimationHandler();

      void addAnimation(const std::string& name, Animation animation);
      void playAnimation(const std::string& name);
      void setStates(std::unordered_map<std::string, AnimationState> states, const std::string& initial);
      bool trigger(const std::string& signal);
      const std::string& getState() const { return currentState; }
      std::size_t getFrameNumber() const { return currentAnimation ? currentAnimation->getFrameNumber() : 0; }
      std::optional<AnimationEvent> pollEvent();

      void update(double milliseconds);

      const AnimationFrame* getCurrentFrame();
      SDL_Texture* getCurrentFrameTexture();
      bool isAnimationActive() const;
      
    private:
      SDL_Renderer* renderer;
      Project::Utilities::LogsManager& logsManager;

      Animation* currentAnimation = nullptr;
      std::unordered_map<std::string, Animation> animations;
      std::unordered_map<std::string, AnimationState> states;
      std::string currentState;
      std::string currentClip;
      std::optional<std::deque<AnimationEvent>> events;

      void start(const std::string& clip, const std::string& state);
      void queueFrameEvent();
  };
}

#endif
