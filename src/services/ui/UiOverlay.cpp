#include "UiOverlay.h"

#include <algorithm>
#include <cmath>
#include <iomanip>
#include <sstream>
#include <stdexcept>
#include <unordered_set>

#include <SDL_ttf.h>

#include "libraries/constants/PathConstants.h"

namespace Project::Ui {
  namespace {
    enum class Command { None, Up, Down, Left, Right, Confirm, Cancel };

    Command keyboardCommand(SDL_Scancode key) {
      switch (key) {
        case SDL_SCANCODE_UP: return Command::Up;
        case SDL_SCANCODE_DOWN: return Command::Down;
        case SDL_SCANCODE_LEFT: return Command::Left;
        case SDL_SCANCODE_RIGHT: return Command::Right;
        case SDL_SCANCODE_RETURN:
        case SDL_SCANCODE_KP_ENTER: return Command::Confirm;
        case SDL_SCANCODE_ESCAPE: return Command::Cancel;
        default: return Command::None;
      }
    }

    Command gamepadCommand(Uint8 button) {
      switch (button) {
        case SDL_CONTROLLER_BUTTON_DPAD_UP: return Command::Up;
        case SDL_CONTROLLER_BUTTON_DPAD_DOWN: return Command::Down;
        case SDL_CONTROLLER_BUTTON_DPAD_LEFT: return Command::Left;
        case SDL_CONTROLLER_BUTTON_DPAD_RIGHT: return Command::Right;
        case SDL_CONTROLLER_BUTTON_A: return Command::Confirm;
        case SDL_CONTROLLER_BUTTON_B: return Command::Cancel;
        default: return Command::None;
      }
    }

    double adjust(const Widget& widget, Command command) {
      if ((command == Command::Right && widget.value == widget.maximum) ||
          (command == Command::Left && widget.value == widget.minimum)) return widget.value;
      const double step = (widget.value - widget.minimum) / widget.step;
      const double next = command == Command::Right ? std::floor(step + 1e-9) + 1 : std::ceil(step - 1e-9) - 1;
      return std::clamp(widget.minimum + next * widget.step, widget.minimum, widget.maximum);
    }

    void fill(SDL_Renderer* renderer, SDL_Rect rect, SDL_Color color) {
      SDL_SetRenderDrawColor(renderer, color.r, color.g, color.b, color.a);
      SDL_RenderFillRect(renderer, &rect);
    }

    void outline(SDL_Renderer* renderer, const SDL_Rect& rect, SDL_Color color) {
      SDL_SetRenderDrawColor(renderer, color.r, color.g, color.b, color.a);
      SDL_RenderDrawRect(renderer, &rect);
    }

    class Text {
    public:
      void draw(SDL_Renderer* renderer, TTF_Font* font, const std::string& value, SDL_Color color,
                SDL_Rect box, bool right = false) {
        if (value.empty() || !font || box.w <= 0 || box.h <= 0) return;
        if (value != cached) {
          cached = value;
          std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(
            TTF_RenderUTF8_Blended(font, value.c_str(), color), SDL_FreeSurface);
          texture.reset(surface ? SDL_CreateTextureFromSurface(renderer, surface.get()) : nullptr);
          width = surface ? surface->w : 0;
          height = surface ? surface->h : 0;
        }
        if (!texture) return;
        const SDL_Rect source{0, 0, std::min(box.w, width), std::min(box.h, height)};
        const SDL_Rect dest{right ? box.x + box.w - source.w : box.x, box.y + (box.h - source.h) / 2, source.w, source.h};
        SDL_RenderCopy(renderer, texture.get(), &source, &dest);
      }

    private:
      std::unique_ptr<SDL_Texture, decltype(&SDL_DestroyTexture)> texture{nullptr, SDL_DestroyTexture};
      std::string cached;
      int width = 0, height = 0;
    };
  }

  struct Overlay::TextCache {
    std::unique_ptr<TTF_Font, decltype(&TTF_CloseFont)> titleFont{
      TTF_OpenFont(Libraries::Constants::DEFAULT_FONT_PATH, 24), TTF_CloseFont};
    std::unique_ptr<TTF_Font, decltype(&TTF_CloseFont)> bodyFont{
      TTF_OpenFont(Libraries::Constants::DEFAULT_FONT_PATH, 17), TTF_CloseFont};
    std::unique_ptr<TTF_Font, decltype(&TTF_CloseFont)> hintFont{
      TTF_OpenFont(Libraries::Constants::DEFAULT_FONT_PATH, 13), TTF_CloseFont};
    Text title, hint;
    std::vector<Text> labels, values;
  };

  SDL_Rect AnchoredLayout::resolve(SDL_Rect parent) const {
    const int w = std::clamp(width, 0, std::max(parent.w, 0));
    const int h = std::clamp(height, 0, std::max(parent.h, 0));
    const int horizontal = static_cast<int>(anchor) % 3;
    const int vertical = static_cast<int>(anchor) / 3;
    const int left = std::clamp((parent.w - w) * horizontal / 2 + x, 0, std::max(parent.w - w, 0));
    const int top = std::clamp((parent.h - h) * vertical / 2 + y, 0, std::max(parent.h - h, 0));
    return {parent.x + left, parent.y + top, w, h};
  }

  Overlay::Overlay(SDL_Renderer* renderer) : renderer(renderer) {}
  Overlay::~Overlay() = default;

  void Overlay::show(Panel definition) {
    if (definition.widgets.empty() || definition.widgets.size() > 64) {
      throw std::invalid_argument("A UI panel requires between 1 and 64 widgets");
    }
    std::unordered_set<std::string> ids;
    for (auto& widget : definition.widgets) {
      if (widget.id.empty() || !ids.insert(widget.id).second) {
        throw std::invalid_argument("Widget IDs must be nonempty and unique");
      }
      if (widget.type != WidgetType::Slider) continue;
      const double range = widget.maximum - widget.minimum;
      if (!std::isfinite(range) || range <= 0 || !std::isfinite(widget.step) || widget.step <= 0 ||
          !std::isfinite(range / widget.step) || !std::isfinite(widget.value)) {
        throw std::invalid_argument("Slider bounds, step and initial value must be finite with max > min and step > 0");
      }
      widget.value = std::clamp(widget.value, widget.minimum, widget.maximum);
    }
    panel = std::move(definition);
    const auto first = std::find_if(panel->widgets.begin(), panel->widgets.end(),
      [](const Widget& widget) { return widget.type != WidgetType::Label; });
    focus = static_cast<std::size_t>(first - panel->widgets.begin());
    events.clear();
    text.reset();
  }

  void Overlay::hide() {
    panel.reset();
    events.clear();
    text.reset();
  }

  bool Overlay::handleInput(const SDL_Event& event) {
    if (!panel) return false;
    Command command = Command::None;
    if (event.type == SDL_KEYDOWN) {
      command = keyboardCommand(event.key.keysym.scancode);
      if (command != Command::None && event.key.repeat && command != Command::Left && command != Command::Right) return true;
    } else if (event.type == SDL_CONTROLLERBUTTONDOWN) {
      command = gamepadCommand(event.cbutton.button);
    }

    auto& widgets = panel->widgets;
    switch (command) {
      case Command::Up:
      case Command::Down: {
        if (focus == widgets.size()) break;
        const auto step = command == Command::Up ? widgets.size() - 1 : 1;
        do { focus = (focus + step) % widgets.size(); } while (widgets[focus].type == WidgetType::Label);
        break;
      }
      case Command::Confirm:
        if (focus < widgets.size() && widgets[focus].type == WidgetType::Button) {
          enqueue({Event::Kind::Activate, widgets[focus].id});
        }
        break;
      case Command::Cancel: enqueue({Event::Kind::Cancel, {}}); break;
      case Command::Left:
      case Command::Right: {
        if (focus == widgets.size()) break;
        auto& widget = widgets[focus];
        if (widget.type != WidgetType::Slider) break;
        const double next = adjust(widget, command);
        if (next != widget.value) {
          widget.value = next;
          enqueue({Event::Kind::Change, widget.id, next});
        }
        break;
      }
      case Command::None: return false;
    }
    return true;
  }

  void Overlay::enqueue(Event event) {
    if (events.size() == 128) events.pop_front();
    events.push_back(std::move(event));
  }

  std::optional<Event> Overlay::pollEvent() {
    if (events.empty()) return std::nullopt;
    auto event = std::move(events.front());
    events.pop_front();
    return event;
  }

  std::string_view Overlay::focused() const {
    return panel && focus < panel->widgets.size() ? std::string_view(panel->widgets[focus].id) : std::string_view{};
  }

  std::optional<double> Overlay::value(std::string_view id) const {
    if (!panel) return std::nullopt;
    for (const auto& widget : panel->widgets) {
      if (widget.id == id && widget.type == WidgetType::Slider) return widget.value;
    }
    return std::nullopt;
  }

  std::optional<double> Overlay::setValue(std::string_view id, double value) {
    if (!panel || !std::isfinite(value)) return std::nullopt;
    for (auto& widget : panel->widgets) {
      if (widget.id == id && widget.type == WidgetType::Slider) {
        widget.value = std::clamp(value, widget.minimum, widget.maximum);
        return widget.value;
      }
    }
    return std::nullopt;
  }

  void Overlay::render() {
    if (!renderer || !panel) return;
    SDL_Rect viewport{};
    SDL_RenderGetViewport(renderer, &viewport);
    if (viewport.w <= 0 || viewport.h <= 0) return;
    if (!text) {
      text = std::make_unique<TextCache>();
      text->labels.resize(panel->widgets.size());
      text->values.resize(panel->widgets.size());
    }
    const SDL_Rect view{0, 0, viewport.w, viewport.h};
    const auto bounds = panel->layout.resolve(view);
    constexpr SDL_Color paper{24, 33, 49, 255};
    constexpr SDL_Color label{234, 240, 250, 255};
    constexpr SDL_Color muted{174, 192, 216, 255};
    constexpr SDL_Color accent{130, 210, 255, 255};
    SDL_BlendMode previousBlend{};
    SDL_Color previousColor{};
    SDL_GetRenderDrawBlendMode(renderer, &previousBlend);
    SDL_GetRenderDrawColor(renderer, &previousColor.r, &previousColor.g, &previousColor.b, &previousColor.a);
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_BLEND);
    fill(renderer, view, {9, 14, 23, 174});
    fill(renderer, bounds, paper);
    outline(renderer, bounds, {80, 104, 137, 255});

    const int pad = std::min(16, bounds.w / 6);
    const int header = panel->title.empty() ? 10 : std::min(48, bounds.h / 4);
    const int footer = panel->hint.empty() ? 10 : std::min(30, bounds.h / 5);
    const SDL_Rect body{bounds.x + pad, bounds.y + header, bounds.w - 2 * pad,
                        std::max(0, bounds.h - header - footer)};
    text->title.draw(renderer, text->titleFont.get(), panel->title, label,
                     {body.x, bounds.y + 4, body.w, std::max(0, header - 8)});
    text->hint.draw(renderer, text->hintFont.get(), panel->hint, muted,
                    {body.x, body.y + body.h, body.w, footer});

    const int rowPitch = body.h / static_cast<int>(panel->widgets.size());
    for (std::size_t i = 0; i < panel->widgets.size(); ++i) {
      const auto& widget = panel->widgets[i];
      const auto rect = widget.layout ? widget.layout->resolve(body) :
        SDL_Rect{body.x, body.y + static_cast<int>(i) * rowPitch, body.w, std::max(0, rowPitch - 5)};
      if (rect.w < 4 || rect.h < 4) continue;
      const bool selected = i == focus;
      if (widget.type != WidgetType::Label) {
        fill(renderer, rect, selected ? SDL_Color{45, 69, 101, 255} : SDL_Color{32, 45, 64, 255});
      }
      if (selected) outline(renderer, rect, accent);

      const int inset = std::min(12, rect.w / 6);
      const int width = rect.w - 2 * inset;
      const bool slider = widget.type == WidgetType::Slider;
      const int labelHeight = slider ? rect.h * 2 / 3 : rect.h;
      const int valueWidth = slider ? width / 3 : 0;
      text->labels[i].draw(renderer, text->bodyFont.get(), widget.label, label,
                           {rect.x + inset, rect.y, width - valueWidth, labelHeight});
      if (!slider) continue;

      std::ostringstream caption;
      caption << std::setprecision(6) << widget.value << widget.suffix;
      text->values[i].draw(renderer, text->bodyFont.get(), caption.str(), label,
                          {rect.x + inset + width - valueWidth, rect.y, valueWidth, labelHeight}, true);
      const int thickness = std::max(1, std::min(4, rect.h - labelHeight));
      const SDL_Rect track{rect.x + inset, rect.y + labelHeight + (rect.h - labelHeight - thickness) / 2, width, thickness};
      fill(renderer, track, {85, 106, 135, 255});
      const double fraction = (widget.value - widget.minimum) / (widget.maximum - widget.minimum);
      fill(renderer, {track.x, track.y, static_cast<int>(std::lround(track.w * fraction)), track.h}, accent);
    }
    SDL_SetRenderDrawBlendMode(renderer, previousBlend);
    SDL_SetRenderDrawColor(renderer, previousColor.r, previousColor.g, previousColor.b, previousColor.a);
  }
}
