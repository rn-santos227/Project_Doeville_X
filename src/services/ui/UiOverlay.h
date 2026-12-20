#pragma once

#include <cstddef>
#include <deque>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include <SDL.h>

namespace Project::Ui {
  enum class Anchor { TopLeft, Top, TopRight, Left, Center, Right, BottomLeft, Bottom, BottomRight };

  struct AnchoredLayout {
    Anchor anchor = Anchor::Center;
    int x = 0, y = 0, width = 340, height = 220;

    SDL_Rect resolve(SDL_Rect parent) const;
  };

  enum class WidgetType { Button, Slider, Label };
  struct Widget {
    WidgetType type = WidgetType::Button;
    std::string id;
    std::string label;
    std::optional<AnchoredLayout> layout;
    double minimum = 0, maximum = 100, step = 10, value = 0;
    std::string suffix;
  };

  struct Panel {
    AnchoredLayout layout;
    std::string title;
    std::string hint;
    std::vector<Widget> widgets;
  };

  struct Event {
    enum class Kind { Activate, Change, Cancel };
    Kind kind;
    std::string id;
    double value = 0;
  };

  class Overlay {
  public:
    explicit Overlay(SDL_Renderer* renderer);
    ~Overlay();

    void show(Panel panel);
    void hide();
    bool isOpen() const { return panel.has_value(); }
    bool handleInput(const SDL_Event& event);
    void render();

    std::optional<Event> pollEvent();
    std::string_view focused() const;
    std::optional<double> value(std::string_view id) const;
    std::optional<double> setValue(std::string_view id, double value);

  private:
    struct TextCache;
    SDL_Renderer* renderer;
    std::optional<Panel> panel;
    std::size_t focus = 0;
    std::deque<Event> events;
    std::unique_ptr<TextCache> text;

    void enqueue(Event event);
  };
}
