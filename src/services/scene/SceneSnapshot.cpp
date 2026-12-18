#include "SceneSnapshot.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <locale>
#include <map>
#include <stdexcept>
#include <string_view>
#include <vector>

#include "components/PositionableComponent.h"
#include "components/numeric_component/NumericComponent.h"
#include "factories/entity/EntitiesFactory.h"
#include "libraries/keys/Keys.h"
#include "states/GameState.h"

namespace Project::Scenes {
  namespace {
    namespace fs = std::filesystem;
    namespace Keys = Libraries::Keys;
    using Components::NumericComponent;
    using Entities::EntitiesManager;
    using Entities::Entity;
    using States::GameState;

    constexpr int version = 1;
    constexpr std::uintmax_t maxFileSize = 16 * 1024 * 1024;

    struct Record {
      std::string templateName;
      std::string layer;
      float x = 0, y = 0, z = 0;
      bool active = true;
      std::map<std::string, NumericComponent::Values> numeric;
    };

    using Records = std::map<std::string, Record>;

    struct SceneLayer {
      std::string name;
      EntitiesManager* manager;
    };

    bool validName(std::string_view name, std::size_t limit, bool allowDots) {
      return !name.empty() && name.size() <= limit &&
        std::all_of(name.begin(), name.end(), [allowDots](char ch) {
          return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
                 (ch >= '0' && ch <= '9') || ch == '-' || ch == '_' || (allowDots && ch == '.');
        });
    }

    fs::path slotPath(const std::string& slot) {
      if (!validName(slot, 64, false)) throw std::runtime_error("Invalid scene save slot");
      return fs::path("saves") / ("slot-" + slot + ".scene");
    }

    std::vector<SceneLayer> sceneLayers(GameState& state) {
      std::vector<SceneLayer> result;
      if (auto* manager = state.getLayersManager()) {
        for (const auto& layer : manager->getLayers()) {
          if (auto entities = layer.getEntitiesManager()) result.push_back({layer.getName(), entities.get()});
        }
      } else if (auto* entities = state.getEntitiesManager()) {
        result.push_back({"", entities});
      }
      return result;
    }

    EntitiesManager& managerFor(const std::vector<SceneLayer>& layers, const std::string& name) {
      EntitiesManager* result = nullptr;
      for (const auto& layer : layers) {
        if (layer.name != name) continue;
        if (result) throw std::runtime_error("Ambiguous scene layer: " + name);
        result = layer.manager;
      }
      if (!result) throw std::runtime_error("Unknown scene layer: " + name);
      return *result;
    }

    std::shared_ptr<Entity> findEntity(GameState& state, const std::vector<SceneLayer>& layers,
        const std::string& id) {
      std::shared_ptr<Entity> match;
      if (auto* globals = state.getGlobalEntitiesManager()) {
        if (globals->hasEntity(id)) match = globals->getEntity(id);
      }
      for (const auto& layer : layers) {
        if (!layer.manager->hasEntity(id)) continue;
        if (match) throw std::runtime_error("Scene entity ID appears in more than one manager: " + id);
        match = layer.manager->getEntity(id);
      }
      return match;
    }

    std::shared_ptr<Entity> clone(GameState& state, const std::string& name, const std::string& id) {
      auto* factory = state.getEntitiesFactory();
      if (!factory || !factory->hasEntityTemplate(name) || factory->isEntityGlobal(name))
        throw std::runtime_error("Scene entity needs a local template: " + name);
      auto entity = factory->cloneEntity(name);
      if (!entity || !state.applyEntityScriptOverride(entity.get()) || entity->isGlobal())
        throw std::runtime_error("Could not create local scene entity from template: " + name);
      entity->getData().scenePersistent = true;
      entity->setEntityID(id);
      entity->getLuaStateWrapper().setGlobalString(Keys::ID, id);
      return std::shared_ptr<Entity>(std::move(entity));
    }

    void validate(const std::string& id, const Record& record) {
      if (!validName(id, 128, true) || record.templateName.empty() ||
          !std::isfinite(record.x) || !std::isfinite(record.y) || !std::isfinite(record.z))
        throw std::runtime_error("Invalid scene entity: " + id);
      for (const auto& [name, values] : record.numeric) {
        if (name.empty()) throw std::runtime_error("Empty numeric component name for scene entity: " + id);
        for (const auto& [key, number] : values) {
          if (key.empty() || !std::isfinite(number.get()) || !std::isfinite(number.getLimit()))
            throw std::runtime_error("Invalid numeric value for scene entity: " + id);
        }
      }
    }

    Records capture(GameState& state, const std::vector<SceneLayer>& layers) {
      Records result;
      for (const auto& layer : layers) {
        for (const auto& [id, entity] : layer.manager->getAllEntities()) {
          if (!entity || !entity->getData().scenePersistent) continue;
          managerFor(layers, layer.name);
          findEntity(state, layers, id);
          Record record{entity->getEntityName(), layer.name, entity->getX(), entity->getY(),
                        entity->getZ(), entity->isActive(), {}};
          for (const auto& name : entity->listComponentNames()) {
            if (auto* numeric = dynamic_cast<NumericComponent*>(entity->getComponent(name))) {
              record.numeric.emplace(name, numeric->getValues());
            }
          }
          validate(id, record);
          result.emplace(id, std::move(record));
        }
      }
      return result;
    }

    std::string readString(std::istream& input) {
      std::string value;
      input >> std::ws;
      if (input.peek() != '"' || !(input >> std::quoted(value)) || value.find('\0') != std::string::npos)
        throw std::runtime_error("Invalid quoted string in scene file");
      return value;
    }

    Records read(std::istream& input, const std::string& expectedState) {
      std::string token;
      int fileVersion = 0;
      if (!(input >> token >> fileVersion) || token != "DOEVILLE_SCENE")
        throw std::runtime_error("Invalid scene file header");
      if (fileVersion != version) throw std::runtime_error("Unsupported scene version: " + std::to_string(fileVersion));
      if (!(input >> token) || token != "state" || readString(input) != expectedState)
        throw std::runtime_error("Save belongs to a different scene");

      Records result;
      while (input >> token && token == "entity") {
        auto id = readString(input);
        Record record;
        record.templateName = readString(input);
        record.layer = readString(input);
        int active;
        if (!(input >> record.x >> record.y >> record.z >> active) || (active != 0 && active != 1))
          throw std::runtime_error("Invalid transform or active flag for scene entity: " + id);
        record.active = active != 0;
        while (input >> token && token == "numeric") {
          auto component = readString(input);
          auto [entry, inserted] = record.numeric.try_emplace(component);
          if (!inserted) throw std::runtime_error("Duplicate numeric component for scene entity: " + id);
          while (input >> token && token == "value") {
            auto key = readString(input);
            Components::NumericData number;
            if (!(input >> number.value >> number.limit) || !entry->second.emplace(std::move(key), number).second)
              throw std::runtime_error("Invalid or duplicate numeric data for scene entity: " + id);
          }
          if (!input || token != "end_numeric") throw std::runtime_error("Incomplete numeric component: " + component);
        }
        if (!input || token != "end_entity") throw std::runtime_error("Incomplete scene entity: " + id);
        validate(id, record);
        if (!result.emplace(id, std::move(record)).second) throw std::runtime_error("Duplicate scene entity ID: " + id);
      }
      if (!input || token != "end_scene") throw std::runtime_error("Incomplete scene file");
      input >> std::ws;
      if (!input.eof()) throw std::runtime_error("Unexpected data after end of scene");
      return result;
    }

    class TemporarySave {
    public:
      explicit TemporarySave(const fs::path& parent) {
        const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
        for (int attempt = 0; attempt < 64; ++attempt) {
          auto candidate = parent / (".scene-" + std::to_string(stamp) + "-" + std::to_string(attempt));
          if (fs::create_directory(candidate)) {
            directory = std::move(candidate);
            path = directory / "snapshot";
            return;
          }
        }
        throw std::runtime_error("Could not reserve a temporary scene save");
      }

      ~TemporarySave() {
        std::error_code ignored;
        fs::remove(path, ignored);
        fs::remove(directory, ignored);
      }

      const fs::path& file() const { return path; }

    private:
      fs::path directory;
      fs::path path;
    };

    void setScriptPosition(Entity& entity, const Record& record) {
      auto& script = entity.getLuaStateWrapper();
      script.setGlobalNumber(Keys::X, record.x);
      script.setGlobalNumber(Keys::Y, record.y);
      script.setGlobalNumber(Keys::Z, record.z);
    }

    void apply(Entity& entity, Record& record) {
      entity.setPosition(record.x, record.y, record.z);
      entity.setActive(record.active);
      setScriptPosition(entity, record);
      entity.getLuaStateWrapper().setGlobalBoolean(Keys::ACTIVE, record.active);
      for (const auto& name : entity.listComponentNames()) {
        if (auto* position = dynamic_cast<Components::PositionableComponent*>(entity.getComponent(name)))
          position->setEntityPosition(record.x, record.y);
      }
      for (auto& [name, values] : record.numeric) {
        auto& numeric = static_cast<NumericComponent&>(*entity.getComponent(name));
        numeric.restoreValues(std::move(values));
      }
    }
  }

  void spawn(GameState& state, const std::string& templateName, const std::string& id,
      std::optional<float> x, std::optional<float> y, const std::string& layer) {
    if (!validName(id, 128, true) || (x && !std::isfinite(*x)) || (y && !std::isfinite(*y)))
      throw std::runtime_error("Invalid stable scene ID or position");
    const auto layers = sceneLayers(state);
    if (layers.empty()) throw std::runtime_error("No entity manager for the current scene");
    if (findEntity(state, layers, id)) throw std::runtime_error("Scene entity ID already in use: " + id);
    auto& manager = managerFor(layers, layer.empty() ? layers.front().name : layer);
    auto entity = clone(state, templateName, id);
    if (x) entity->getLuaStateWrapper().setGlobalNumber(Keys::X, *x);
    if (y) entity->getLuaStateWrapper().setGlobalNumber(Keys::Y, *y);
    entity->initialize();
    if (manager.addEntity(std::move(entity), id).empty()) throw std::runtime_error("Could not add scene entity: " + id);
  }

  void save(GameState& state, const std::string& slot) {
    const auto path = slotPath(slot);
    const auto records = capture(state, sceneLayers(state));
    fs::create_directories(path.parent_path());
    TemporarySave temporary(path.parent_path());
    std::ofstream output(temporary.file(), std::ios::binary);
    output.imbue(std::locale::classic());
    output << std::setprecision(std::numeric_limits<float>::max_digits10)
           << "DOEVILLE_SCENE " << version << '\n' << "state " << std::quoted(state.getStateName()) << '\n';
    for (const auto& [id, record] : records) {
      output << "entity " << std::quoted(id) << ' ' << std::quoted(record.templateName) << ' '
             << std::quoted(record.layer) << ' ' << record.x << ' ' << record.y << ' ' << record.z
             << ' ' << record.active << '\n';
      for (const auto& [name, values] : record.numeric) {
        output << "numeric " << std::quoted(name) << '\n';
        const std::map<std::string, Components::NumericData> ordered(values.begin(), values.end());
        for (const auto& [key, value] : ordered)
          output << "value " << std::quoted(key) << ' ' << value.get() << ' ' << value.getLimit() << '\n';
        output << "end_numeric\n";
      }
      output << "end_entity\n";
    }
    output << "end_scene\n";
    output.close();
    if (!output || fs::file_size(temporary.file()) > maxFileSize)
      throw std::runtime_error("Could not write scene save within the size limit");
    fs::rename(temporary.file(), path);
  }

  bool load(GameState& state, const std::string& slot) {
    const auto path = slotPath(slot);
    if (!fs::exists(path)) return false;
    if (!fs::is_regular_file(path) || fs::file_size(path) > maxFileSize)
      throw std::runtime_error("Invalid scene save file");
    std::ifstream input(path, std::ios::binary);
    if (!input) throw std::runtime_error("Could not open scene save");
    input.imbue(std::locale::classic());
    auto records = read(input, state.getStateName());
    const auto layers = sceneLayers(state);

    struct Restore {
      const std::string& id;
      Record& record;
      EntitiesManager& manager;
      std::shared_ptr<Entity> entity;
      bool newEntity;
    };
    std::vector<Restore> pending;
    for (auto& [id, record] : records) {
      auto& manager = managerFor(layers, record.layer);
      auto entity = findEntity(state, layers, id);
      if (entity && (!entity->getData().scenePersistent || entity->getEntitiesManager() != &manager ||
                     entity->getEntityName() != record.templateName))
        throw std::runtime_error("Scene entity ID conflicts with the current scene: " + id);
      const bool newEntity = !entity;
      if (newEntity) entity = clone(state, record.templateName, id);
      for (const auto& [name, values] : record.numeric) {
        if (!dynamic_cast<NumericComponent*>(entity->getComponent(name)))
          throw std::runtime_error("Missing numeric component for scene entity " + id + ": " + name);
      }
      pending.push_back({id, record, manager, std::move(entity), newEntity});
    }

    for (auto& item : pending) {
      if (item.newEntity) {
        setScriptPosition(*item.entity, item.record);
        item.entity->initialize();
        apply(*item.entity, item.record);
        if (item.manager.addEntity(item.entity, item.id).empty())
          throw std::runtime_error("Could not restore scene entity: " + item.id);
      } else {
        apply(*item.entity, item.record);
      }
    }
    for (const auto& layer : layers) {
      std::vector<std::string> removed;
      for (const auto& [id, entity] : layer.manager->getAllEntities()) {
        if (entity && entity->getData().scenePersistent && !records.count(id)) removed.push_back(id);
      }
      for (const auto& id : removed) {
        auto entity = layer.manager->getEntity(id);
        if (state.getActiveCamera() && state.getActiveCamera()->getOwner() == entity.get()) state.setActiveCamera(nullptr);
        if (state.getPlayerEntity() == entity) state.setPlayerEntity("");
        layer.manager->removeEntity(id);
      }
    }
    return true;
  }
}
