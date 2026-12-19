#include "AnimationHandler.h"

#include <stdexcept>

namespace Project::Handlers {
  using Project::Utilities::LogsManager;

  AnimationHandler::AnimationHandler(SDL_Renderer* renderer, LogsManager& logsManager)
  : renderer(renderer), logsManager(logsManager) {}

  AnimationHandler::~AnimationHandler() = default;

  void AnimationHandler::addAnimation(const std::string& name, Animation animation) {
    animations.emplace(name, std::move(animation));
  }

  void AnimationHandler::playAnimation(const std::string& name) {
    const auto state = states.find(name);
    if (state != states.end()) start(state->second.clip, state->first);
    else if (animations.count(name)) start(name, "");
  }

  void AnimationHandler::setStates(std::unordered_map<std::string, AnimationState> definitions,
                                   const std::string& initial) {
    if (!definitions.count(initial)) throw std::runtime_error("unknown initial animation state '" + initial + "'");
    for (const auto& [name, state] : definitions) {
      const auto clip = animations.find(state.clip);
      if (clip == animations.end()) throw std::runtime_error("state '" + name + "' uses unknown clip '" + state.clip + "'");
      if (!state.next.empty() && (!definitions.count(state.next) || clip->second.getPlaybackMode() != PlaybackMode::ONCE)) {
        throw std::runtime_error("state '" + name + "' requires a one-shot clip and a valid next state");
      }
      for (const auto& [signal, target] : state.transitions) {
        if (!definitions.count(target)) throw std::runtime_error("signal '" + signal + "' targets unknown state '" + target + "'");
      }
    }
    states = std::move(definitions);
    events.reset();
    playAnimation(initial);
  }

  bool AnimationHandler::trigger(const std::string& signal) {
    const auto state = states.find(currentState);
    if (state == states.end()) return false;
    const auto transition = state->second.transitions.find(signal);
    if (transition == state->second.transitions.end()) return false;
    playAnimation(transition->second);
    return true;
  }

  void AnimationHandler::start(const std::string& clip, const std::string& state) {
    currentAnimation = &animations.at(clip);
    currentState = state;
    currentClip = clip;
    currentAnimation->play();
    queueFrameEvent();
  }

  void AnimationHandler::update(double milliseconds) {
    if (!currentAnimation) return;
    for (int i = 0; i < Animation::MaxStepsPerUpdate && milliseconds > 0; ++i) {
      const auto step = currentAnimation->advance(milliseconds);
      milliseconds = step.remaining;
      if (step.enteredFrame) queueFrameEvent();
      if (currentAnimation->isFinished()) {
        const auto state = states.find(currentState);
        if (state == states.end() || state->second.next.empty()) break;
        playAnimation(state->second.next);
      }
    }
  }

  void AnimationHandler::queueFrameEvent() {
    const auto event = currentAnimation->getCurrentEvent();
    if (event.empty()) return;
    constexpr std::size_t maxEvents = 256;
    if (!events) events.emplace();
    if (events->size() == maxEvents) events->pop_front();
    events->push_back({std::string(event), currentState, currentClip, getFrameNumber()});
  }

  std::optional<AnimationEvent> AnimationHandler::pollEvent() {
    if (!events || events->empty()) return std::nullopt;
    auto event = std::move(events->front());
    events->pop_front();
    return event;
  }

  const AnimationFrame* AnimationHandler::getCurrentFrame() {
    return currentAnimation ? currentAnimation->getCurrentFrame() : nullptr;
  }

  SDL_Texture* AnimationHandler::getCurrentFrameTexture() {
    const auto* frame = getCurrentFrame();
    return frame ? frame->texture : nullptr;
  }

  bool AnimationHandler::isAnimationActive() const {
    return currentAnimation && currentAnimation->isPlaying();
  }
}
