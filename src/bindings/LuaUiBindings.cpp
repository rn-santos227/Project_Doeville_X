#include "LuaUiBindings.h"

#include <cmath>
#include <stdexcept>
#include <lua.hpp>

#include "services/ui/UiOverlay.h"
#include "states/GameState.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    Ui::Overlay& overlay(lua_State* lua) {
      return static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)))->getUi();
    }

    void field(lua_State* lua, int index, const char* name) {
      index = lua_absindex(lua, index);
      lua_pushstring(lua, name);
      lua_rawget(lua, index);
    }

    std::string stringField(lua_State* lua, int index, const char* name, const char* fallback = "") {
      field(lua, index, name);
      if (!lua_isnil(lua, -1) && lua_type(lua, -1) != LUA_TSTRING) {
        throw std::invalid_argument(std::string(name) + " must be a string");
      }
      std::size_t size = 0;
      const auto* input = lua_tolstring(lua, -1, &size);
      const std::string result = input ? std::string(input, size) : fallback;
      lua_pop(lua, 1);
      return result;
    }

    double numberField(lua_State* lua, int index, const char* name, double fallback) {
      field(lua, index, name);
      const auto value = lua_isnil(lua, -1) ? fallback : lua_tonumber(lua, -1);
      if (!lua_isnil(lua, -1) && (lua_type(lua, -1) != LUA_TNUMBER || !std::isfinite(value))) {
        throw std::invalid_argument(std::string(name) + " must be a finite number");
      }
      lua_pop(lua, 1);
      return value;
    }

    int pixelField(lua_State* lua, int index, const char* name, int fallback, int min) {
      const auto value = numberField(lua, index, name, fallback);
      if (value < min || value > 32768 || std::trunc(value) != value) {
        throw std::invalid_argument(std::string(name) + " must be an integer in the supported layout range");
      }
      return static_cast<int>(value);
    }

    Ui::Anchor parseAnchor(const std::string& name) {
      constexpr const char* anchors[] = {"top_left", "top", "top_right", "left", "center", "right",
                                        "bottom_left", "bottom", "bottom_right"};
      for (int i = 0; i < 9; ++i) {
        if (name == anchors[i]) return static_cast<Ui::Anchor>(i);
      }
      throw std::invalid_argument("Unknown UI anchor: " + name);
    }

    std::optional<Ui::AnchoredLayout> readLayout(lua_State* lua, int parent, bool widget) {
      field(lua, parent, "layout");
      const int index = lua_gettop(lua);
      if (lua_isnil(lua, index)) {
        lua_pop(lua, 1);
        return std::nullopt;
      }
      if (!lua_istable(lua, index)) throw std::invalid_argument("layout must be a table");
      Ui::AnchoredLayout layout;
      layout.anchor = parseAnchor(stringField(lua, index, "anchor", widget ? "top_left" : "center"));
      layout.x = pixelField(lua, index, "x", 0, -32768);
      layout.y = pixelField(lua, index, "y", 0, -32768);
      layout.width = pixelField(lua, index, "width", widget ? 120 : layout.width, 1);
      layout.height = pixelField(lua, index, "height", widget ? 40 : layout.height, 1);
      lua_pop(lua, 1);
      return layout;
    }

    Ui::Panel readPanel(lua_State* lua) {
      Ui::Panel panel;
      if (const auto layout = readLayout(lua, 1, false)) panel.layout = *layout;
      panel.title = stringField(lua, 1, "title");
      panel.hint = stringField(lua, 1, "hint");
      field(lua, 1, "widgets");
      const int widgets = lua_gettop(lua);
      const auto count = lua_rawlen(lua, widgets);
      if (!lua_istable(lua, widgets) || count == 0 || count > 64) {
        throw std::invalid_argument("widgets must be a list of 1 to 64 widget tables");
      }
      panel.widgets.reserve(count);
      for (std::size_t i = 1; i <= count; ++i) {
        lua_rawgeti(lua, widgets, i);
        const int index = lua_gettop(lua);
        if (!lua_istable(lua, index)) throw std::invalid_argument("Each widget must be a table");
        auto& widget = panel.widgets.emplace_back();
        widget.id = stringField(lua, index, "id");
        widget.label = stringField(lua, index, "label", widget.id.c_str());
        widget.layout = readLayout(lua, index, true);
        const auto type = stringField(lua, index, "type", "button");
        if (type == "slider") {
          widget.type = Ui::WidgetType::Slider;
          widget.minimum = numberField(lua, index, "min", widget.minimum);
          widget.maximum = numberField(lua, index, "max", widget.maximum);
          widget.step = numberField(lua, index, "step", (widget.maximum - widget.minimum) / 10);
          widget.value = numberField(lua, index, "value", widget.minimum);
          widget.suffix = stringField(lua, index, "suffix");
        } else if (type == "label") {
          widget.type = Ui::WidgetType::Label;
        } else if (type != "button") {
          throw std::invalid_argument("Unknown UI widget type: " + type);
        }
        lua_pop(lua, 1);
      }
      lua_pop(lua, 1);
      return panel;
    }

    int show(lua_State* lua) {
      luaL_checktype(lua, 1, LUA_TTABLE);
      const int top = lua_gettop(lua);
      try {
        overlay(lua).show(readPanel(lua));
      } catch (const std::exception& error) {
        lua_settop(lua, top);
        lua_pushnil(lua);
        lua_pushstring(lua, error.what());
        return 2;
      }
      lua_pushboolean(lua, true);
      return 1;
    }

    int hide(lua_State* lua) {
      overlay(lua).hide();
      return 0;
    }

    int isOpen(lua_State* lua) {
      lua_pushboolean(lua, overlay(lua).isOpen());
      return 1;
    }

    int focused(lua_State* lua) {
      const auto id = overlay(lua).focused();
      if (id.empty()) lua_pushnil(lua);
      else lua_pushlstring(lua, id.data(), id.size());
      return 1;
    }

    template<bool set>
    int value(lua_State* lua) {
      std::size_t size = 0;
      const auto* id = luaL_checklstring(lua, 1, &size);
      std::optional<double> result;
      if constexpr (set) {
        const auto number = luaL_checknumber(lua, 2);
        result = overlay(lua).setValue({id, size}, number);
      } else {
        result = overlay(lua).value({id, size});
      }
      if (result) lua_pushnumber(lua, *result);
      else lua_pushnil(lua);
      return 1;
    }

    int pollEvent(lua_State* lua) {
      const auto event = overlay(lua).pollEvent();
      if (!event) {
        lua_pushnil(lua);
        return 1;
      }
      lua_createtable(lua, 0, 3);
      const bool change = event->kind == Ui::Event::Kind::Change;
      lua_pushstring(lua, change ? "change" : event->kind == Ui::Event::Kind::Activate ? "activate" : "cancel");
      lua_setfield(lua, -2, "kind");
      if (!event->id.empty()) {
        lua_pushlstring(lua, event->id.data(), event->id.size());
        lua_setfield(lua, -2, "id");
      }
      if (change) {
        lua_pushnumber(lua, event->value);
        lua_setfield(lua, -2, "value");
      }
      return 1;
    }
  }

  void registerUi(lua_State* lua, States::GameState& state) {
    const luaL_Reg functions[] = {
      {"show", show}, {"hide", hide}, {"isOpen", isOpen}, {"focused", focused},
      {"value", value<false>}, {"setValue", value<true>}, {"pollEvent", pollEvent}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    luaL_setfuncs(lua, functions, 1);
    lua_setglobal(lua, "ui");
  }
}
