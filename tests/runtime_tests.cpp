#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <SDL_image.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <csignal>
#include <filesystem>
#include <fstream>
#include <future>
#include <iostream>
#include <stdexcept>
#include <thread>
#include <vector>
#include "core/GameEngine.h"
#include "assets/tile_asset/TileAsset.h"
#include "assets/texture_asset/TextureAsset.h"
#include "bindings/LuaAnimationBindings.h"
#include "bindings/LuaParticleBindings.h"
#include "bindings/LuaUiBindings.h"
#include "bindings/LuaMusicBindings.h"
#include "components/sound_effect_component/SoundEffectComponent.h"
#include "components/particle_emitter_component/ParticleEmitterComponent.h"
#include "factories/asset/AssetsFactory.h"
#include "factories/entity/EntitiesFactory.h"
#include "handlers/animation/Animation.h"
#include "handlers/font/FontHandler.h"
#include "handlers/resources/ResourcesHandler.h"
#include "helpers/object_pool/ObjectPool.h"
#include "platform/sdl/MusicOutput.h"
#include "services/network/NetworkService.h"
#include "services/music/MusicComposer.h"
#include "services/ui/UiOverlay.h"
#include "utilities/exception/CrashReporter.h"
#include "utilities/exception/EngineException.h"
#include "utilities/physics/Raycast.h"
#include "utilities/thread/LockFreeQueue.h"
#include "utilities/thread/ThreadPool.h"
#include "utilities/texture/TextureUtils.h"
#ifdef _WIN32
#include <windows.h>
#endif
using namespace Project::Utilities;
using namespace Project::Handlers;
namespace {
void require(bool valid, const char* message) { if (!valid) throw std::runtime_error(message); }
template<class Function> void rejects(Function function, const char* message) {
  bool rejected = false;
  try { function(); } catch (...) { rejected = true; }
  require(rejected, message);
}
struct alignas(128) Aligned { unsigned char data[128]{}; };
struct Throws { explicit Throws(bool fail) { if (fail) throw std::runtime_error("constructor failure"); } };
void incompatibleLuaCache() {
  const std::string path = "cache/runtime-cache-recovery.lua";
  { std::ofstream source(path); source << "cache_recovered = true"; }
  {
    BinaryFileCache cache(Project::Libraries::Constants::LUA_BYTECODE_CACHE_FILE);
    cache.setData(path, {'\x1b', 'L', 'u', 'a', '\x50'});
    cache.save();
  }
  LogsManager logs;
  LuaStateWrapper lua(logs);
  require(lua.loadScript(path) && lua.getGlobalBoolean("cache_recovered", false),
          "An incompatible Lua cache prevented loading the source script");
}
void queues() {
  LockFreeQueue<unsigned> queue;
  constexpr unsigned count = 16000;
  std::vector<std::atomic<unsigned>> seen(count);
  for (auto& value : seen) value = 0;
  std::atomic<unsigned> consumed{0};
  std::vector<std::thread> threads;
  for (unsigned producer = 0; producer < 4; ++producer) threads.emplace_back([&, producer] {
    for (unsigned i = producer; i < count; i += 4) queue.push(i);
  });
  for (unsigned consumer = 0; consumer < 4; ++consumer) threads.emplace_back([&] {
    while (consumed < count) {
      unsigned item;
      if (queue.pop(item)) {
        if (item < count) ++seen[item];
        ++consumed;
      } else std::this_thread::yield();
    }
  });
  for (auto& thread : threads) thread.join();
  for (auto& value : seen) require(value == 1, "Concurrent queue lost or duplicated an item");
  auto& pool = ThreadPool::getInstance();
  std::atomic<unsigned> completed{0};
  for (unsigned i = 0; i < 4000; ++i) pool.enqueue([&] { ++completed; });
  pool.wait();
  require(completed == 4000, "ThreadPool wait returned before jobs finished");
  pool.enqueue([] { throw std::runtime_error("worker failure"); });
  pool.enqueue([&] { ++completed; });
  rejects([&] { pool.wait(); }, "Worker exception did not reach caller");
  require(completed == 4001, "Worker failure prevented draining other jobs");
  pool.enqueue([&] { ++completed; }); pool.wait();
  require(completed == 4002, "Pool could not recover after observed failure");
}
void pools() {
  auto& pool = Project::Helpers::ObjectPool<Aligned>::getInstance();
  auto aligned = pool.acquire();
  require(reinterpret_cast<uintptr_t>(aligned.get()) % alignof(Aligned) == 0, "Pool did not respect over-alignment");
  auto& throwing = Project::Helpers::ObjectPool<Throws>::getInstance();
  for (int i = 0; i < 2048; ++i) rejects([&] { throwing.acquire(true); }, "Throwing constructor was swallowed");
  auto valid = throwing.acquire(false);
  PoolAllocator buffers(1024, 2);
  auto* first = buffers.acquire(); auto* second = buffers.acquire();
  require(first && second && !buffers.acquire(), "Buffer pool did not enforce capacity");
  buffers.release(first);
  rejects([&] { buffers.release(first); }, "Double release was accepted");
  require(buffers.acquire() == first, "Released block was not reusable");
  buffers.release(first); buffers.release(second);
  rejects([] { PoolAllocator invalid(0, 4); }, "Invalid pool size accepted");
}
void logs() {
  LogsManager survivor;
  {
    LogsManager temporary;
    temporary.logMessage("temporary logger");
    ThreadPool::getInstance().setLogger(&temporary);
    temporary.flushLogs();
  }
  std::vector<std::thread> writers;
  for (unsigned i = 0; i < 4; ++i) writers.emplace_back([&, i] {
    for (unsigned j = 0; j < 32; ++j) survivor.logMessage("concurrent logger " + std::to_string(i));
  });
  for (auto& writer : writers) writer.join();
  survivor.logMessage("surviving-logger-flush-marker");
  survivor.flushLogs();
  std::ifstream file(survivor.getLogFilePath());
  std::string text((std::istreambuf_iterator<char>(file)), {});
  require(text.find("surviving-logger-flush-marker") != std::string::npos, "Flush did not persist a surviving logger");
}
void resources() {
  require(SDL_Init(SDL_INIT_VIDEO) == 0, SDL_GetError());
  IMG_Init(IMG_INIT_PNG);
  auto* target = SDL_CreateRGBSurfaceWithFormat(0, 64, 64, 32, SDL_PIXELFORMAT_RGBA32);
  require(target, "Software render target creation failed");
  auto* renderer = SDL_CreateSoftwareRenderer(target);
  require(renderer, "Software renderer creation failed");
  {
    LogsManager logs;
    ResourcesHandler resources(logs);
    auto* input = SDL_CreateRGBSurfaceWithFormat(0, 32, 32, 32, SDL_PIXELFORMAT_RGBA32);
    require(SDL_SaveBMP(input, "cache/runtime-image.bmp") == 0, "Fixture save failed");
    SDL_FreeSurface(input);
    auto* texture = resources.loadTexture(renderer, "cache/runtime-image.bmp");
    require(texture, "Image load failed");
    {
      std::ofstream script("cache/runtime-asset.lua");
      script << "function getAsset() return { name='fixture', path='cache/runtime-image.bmp', width=32, height=32 } end";
      script.close();
      Project::Assets::TextureAsset textureAsset(renderer, logs, resources);
      Project::Assets::TileAsset tileAsset(renderer, logs, resources);
      require(textureAsset.loadFromLua("cache/runtime-asset.lua", ""), "Texture asset fixture failed");
      require(tileAsset.loadFromLua("cache/runtime-asset.lua", ""), "Tile asset fixture failed");
    }
    int textureWidth = 0;
    require(SDL_QueryTexture(texture, nullptr, nullptr, &textureWidth, nullptr) == 0, "Asset destructor destroyed a borrowed atlas");
    auto* second = resources.loadTexture(renderer, "cache/runtime-image.bmp");
    require(second == texture, "Texture cache did not reuse a borrowed texture");
    auto region = resources.getTextureRegion(renderer, "cache/runtime-image.bmp");
    require(region.w == 32 && region.h == 32, "Image was not placed in atlas");
    auto* fallback1 = resources.loadTexture(renderer, "cache/missing-1.bmp");
    auto* fallback2 = resources.loadTexture(renderer, "cache/missing-2.bmp");
    require(fallback1 && fallback2 == fallback1, "Fallback was not shared");
    std::vector<std::future<SDL_Texture*>> pending;
    for (int i = 0; i < 20; ++i) pending.push_back(resources.loadTextureAsync(renderer, "cache/missing-" + std::to_string(i) + ".bmp"));
    std::future<MeshData> mesh;
    { std::ofstream out("cache/runtime-mesh.bin", std::ios::binary); out << "mesh fixture"; }
    mesh = resources.loadMeshAsync("cache/runtime-mesh.bin");
    std::future<MeshData> outliving;
    {
      ResourcesHandler transient(logs);
      outliving = transient.loadMeshAsync("cache/runtime-mesh.bin");
    }
    auto outlivingData = outliving.get();
    require(outlivingData.size == 12 && outlivingData.data.get()[0] == 'm', "Mesh future did not outlive its resource service");
    outlivingData = {};
    auto data = mesh.get();
    require(data.size == 12, "Mesh size incorrect");
    resources.cleanup(); resources.cleanup();
    for (auto& request : pending) require(request.wait_for(std::chrono::seconds(0)) == std::future_status::ready, "Shutdown left an unresolved image future");
    data = {}; // Must not call into the destroyed loader or its buffer pool.
    auto stopped = resources.loadTextureAsync(renderer, "cache/runtime-image.bmp");
    require(stopped.get() == nullptr, "Stopped resource service accepted an upload");
    FontHandler fonts(logs);
    auto* fontFallback1 = fonts.renderText(renderer, "", "missing", SDL_Color{});
    auto* fontFallback2 = fonts.renderText(renderer, "", "missing", SDL_Color{});
    require(fontFallback1 && fontFallback2 && fontFallback1 != fontFallback2, "Text fallback ownership is shared with callers");
    SDL_DestroyTexture(fontFallback1); SDL_DestroyTexture(fontFallback2);
    {
      PoolAllocator decodePool(1024, 1);
      AsyncResourceLoader decoder(logs, decodePool);
      auto* strip = SDL_CreateRGBSurfaceWithFormat(0, 4096, 1, 32, SDL_PIXELFORMAT_RGBA32);
      require(SDL_SaveBMP(strip, "cache/runtime-strip.bmp") == 0, "Strip fixture save failed");
      SDL_FreeSurface(strip);
      auto loaded = decoder.loadSurface("cache/runtime-strip.bmp");
      strip = loaded.get();
      require(strip && strip->w == 2048 && strip->h == 1, "Decoded textures did not preserve mip size limits");
      SDL_FreeSurface(strip);
      decoder.stop();
      require(decoder.loadSurface("cache/runtime-strip.bmp").get() == nullptr, "Stopped decoder accepted work");
    }
    Animation animation(renderer, logs, resources);
    animation.setPlaybackMode(PlaybackMode::REVERSE);
    animation.addFrame("cache/runtime-image.bmp", 1);
    animation.setPlaybackMode(PlaybackMode::PINGPONG);
    animation.play(); animation.update(100); animation.getCurrentFrameTexture();
    auto* mip = SDL_CreateRGBSurfaceWithFormat(0, 128, 128, 32, SDL_PIXELFORMAT_RGBA32);
    mip = TextureUtils::selectMip(mip, 16);
    require(mip && mip->w == 16 && mip->h == 16, "Mip generation failed");
    SDL_FreeSurface(mip);
  }
  SDL_DestroyRenderer(renderer); SDL_FreeSurface(target);
  IMG_Quit(); SDL_Quit();
}
void leases() {
  LogsManager logs;
  MemoryBudgetTracker tracker(logs);
  tracker.setBudget(MemorySystem::Meshes, 16);
  auto reserve = tracker.reserver(MemorySystem::Meshes);
  auto first = reserve(12);
  rejects([&] { reserve(8); }, "Resource budget not enforced");
  require(tracker.getUsage(MemorySystem::Meshes) == 12, "Rejected reservation changed accounting");
  first.reset();
  require(tracker.getUsage(MemorySystem::Meshes) == 0, "Released resource remained charged");
}
void hotReload() {
  LogsManager logs;
  const std::string path = "cache/runtime-watch.txt";
  { std::ofstream file(path); file << "initial"; }
  std::atomic<bool> called{false};
  Project::Watchers::HotReloadWatcher watcher(logs);
  watcher.watchFile(path, [&] { watcher.watchFile(path, [] {}); called = true; });
  const auto original = std::filesystem::last_write_time(path);
  std::filesystem::last_write_time(path, original + std::chrono::seconds(2));
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(3);
  while (!called && std::chrono::steady_clock::now() < deadline) std::this_thread::sleep_for(std::chrono::milliseconds(5));
  watcher.stop(); watcher.stop();
  require(called, "Hot reload callback could not reenter watcher");
}
void network() {
  LogsManager logs;
  using Project::Services::NetworkService;
  using Project::Services::NetworkProtocol;
  NetworkService service(logs);
  unsigned messages = 0, replies = 0;
  const auto subscription = service.onPayload([&](const auto&) { ++messages; service.send({1}); });
  service.send({1}); service.poll();
  require(messages == 1, "Reentrant callback delivery failed");
  service.removePayloadHandler(subscription); service.poll();
  service.asyncGet("fixture", [&](const auto&) { ++replies; service.asyncGet("second", nullptr); });
  auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(3);
  while (!replies && std::chrono::steady_clock::now() < deadline) { service.poll(); std::this_thread::sleep_for(std::chrono::milliseconds(1)); }
  require(replies == 1, "Async network reply not delivered");
  for (unsigned i = 0; i < 100; ++i) {
    NetworkService temporary(logs);
    temporary.connect("fixture", NetworkProtocol::WebSocket);
    temporary.asyncGet("fixture", nullptr);
  } // Outstanding tasks must be joined before service state is destroyed.
}
void synthesizedMusic() {
  using namespace Project::Music;
  const auto score = parseScore(R"(
tempo 80 /4.
meter 6/8
scale A minor
beam connected
voice lead
instrument bright
| [@3:4/8{accent} d5/8 e5/8{staccato}] r/4. |
voice reference
| c5/4. r/4. |
)");
  const auto& lead = score.voices[0].notes;
  require(score.barEnds == std::vector<Frame>{72000}, "Dotted-quarter tempo set the wrong bar time");
  require(lead[0].angularStep == score.voices[1].notes[0].angularStep, "Scale degree resolved to the wrong pitch");
  const auto flatRoot = parseScore("scale Cb major\n| @1:4/2 b3/2 |");
  require(flatRoot.voices[0].notes[0].angularStep == flatRoot.voices[0].notes[1].angularStep,
          "A flattened tonic at C shifted its degree up an octave");
  require(lead[0].end == lead[1].start && lead[0].gain > 1.0f, "Beam connection or accent was lost");
  require(lead[2].start == 24000 && lead[2].end == 30600, "Staccato changed the rhythm or did not shorten the gate");
  rejects([] { parseScore("| c4/4 |"); }, "An incomplete bar was accepted");
  rejects([] { parseScore("| [c4/4 d4/4] r/2 |"); }, "A beam accepted quarter notes");
  rejects([] { parseScore("voice a\n| c4/1 | c4/1 |\nvoice b\n| r/1 |"); }, "Mismatched voice lengths were accepted");

  ScorePlayer player;
  ScorePlayer reference;
  constexpr std::size_t firstBlock = 1024;
  std::vector<float> actual(2 * SampleRate + firstBlock);
  std::vector<float> expected(actual.size());
  player.play(parseScore("| a4/1 | a4/1 |"), true);
  player.render(actual.data(), firstBlock);
  player.queue(parseScore("| e4/1 |"), true);
  player.render(actual.data() + firstBlock, actual.size() - firstBlock);
  reference.play(parseScore("| a4/1 | e4/1 |"), false);
  reference.render(expected.data(), expected.size());
  require(actual == expected, "Queued score switched away from the bar line");
  require(std::any_of(actual.begin(), actual.begin() + firstBlock, [](float value) { return std::abs(value) > 0.1f; }),
          "The oscillator produced no audible signal");
  player.stop();
  player.render(actual.data(), firstBlock);
  require(std::all_of(actual.begin() + 240, actual.begin() + firstBlock, [](float value) { return value == 0.0f; }),
          "Music continued after stopping");

  LogsManager logs;
  LuaStateWrapper lua(logs);
  MusicOutput audio;
  Project::Bindings::LuaBindings::registerMusic(lua.get(), audio);
  const auto status = luaL_dostring(lua.get(), R"(
    assert(music.play('| c4/1 |', true))
    local ok, message = music.queue('tempo 100\n| c4/4 |')
    assert(ok == nil and message:find('line 2', 1, true))
    assert(music.queue('| r/1 |'))
    music.stop()
  )");
  if (status != LUA_OK) throw std::runtime_error(lua_tostring(lua.get(), -1));
  audio.close();
  require(SDL_WasInit(SDL_INIT_AUDIO) == 0, "Closing music retained its audio subsystem reference");
}
void adaptiveMusic() {
  using namespace Project::Music;
  const auto pitches = [](const Voice& voice) {
    std::vector<int> midi;
    for (const auto& note : voice.notes) {
      const double a440 = 440.0 * 6.283185307179586 / SampleRate;
      midi.push_back(static_cast<int>(std::lround(69 + 12 * std::log2(note.angularStep / a440))));
    }
    return midi;
  };
  ComposerSettings cue{"F# minor", Arrangement::Calm, 12, 120};
  const auto calm = composeScore(cue);
  const auto repeat = composeScore(cue);
  cue.seed = 34;
  const auto variation = composeScore(cue);
  cue.arrangement = Arrangement::Action;
  const auto action = composeScore(cue);
  require(calm.barEnds == std::vector<Frame>{96000, 192000} && action.barEnds == calm.barEnds,
          "An arrangement changed the meter or tempo");
  require(calm.voices.size() == 2 && action.voices.size() == 2, "Composer did not produce lead and bass");
  const std::vector<int> scale{1, 2, 4, 6, 8, 9, 11};
  for (std::size_t voice = 0; voice < calm.voices.size(); ++voice) {
    require(pitches(calm.voices[voice]) == pitches(repeat.voices[voice]), "Composition seed was not repeatable");
    require(pitches(calm.voices[voice]) != pitches(variation.voices[voice]), "Changing seed did not vary a part");
    const auto actionPitches = pitches(action.voices[voice]);
    require(actionPitches.size() > calm.voices[voice].notes.size(), "Action arrangement did not increase note density");
    for (const auto* score : {&calm, &action, &variation}) {
      for (const auto pitch : pitches(score->voices[voice])) {
        require(std::find(scale.begin(), scale.end(), pitch % 12) != scale.end(), "Composer left the selected scale");
      }
    }
  }

  ScorePlayer switching;
  ScorePlayer reference;
  constexpr std::size_t window = 768;
  std::vector<float> actual(calm.barEnds.front() + window);
  std::vector<float> expected(window);
  switching.play(calm, true);
  switching.render(actual.data(), window);
  switching.queue(variation, true);
  switching.queue(action, true);
  switching.render(actual.data() + window, actual.size() - window);
  reference.play(action, true);
  reference.render(expected.data(), expected.size());
  require(std::equal(expected.begin(), expected.end(), actual.end() - window),
          "Latest composer cue did not start on the next bar");

  LogsManager logs;
  LuaStateWrapper lua(logs);
  MusicOutput output;
  Project::Bindings::LuaBindings::registerMusic(lua.get(), output);
  require(lua.loadScript("scripts/states/game.state.lua"), "Could not load the adaptive gameplay state");
  const auto status = luaL_dostring(lua.get(), R"(
    assert(music.compose {})
    assert(music.compose {style = 'action', scale = 'F# minor', seed = 34, tempo = 120})
    assert(not music.compose {scale = 'C major\nmeter 3/4'})
    assert(not music.compose {style = 'missing'})
    music.stop()

    local ammo = 5
    local styles = {}
    getNumericValue = function(name, key)
      assert(name == 'player' and key == 'ammo')
      return ammo
    end
    music.compose = function(settings)
      styles[#styles + 1] = settings.style
      assert(settings.seed == #styles)
      return true
    end
    onEnter()
    update()
    ammo = 4
    update()
    ammo = 3
    update()
    ammo = 5
    update()
    assert(table.concat(styles, ',') == 'calm,action,calm')
  )");
  if (status != LUA_OK) throw std::runtime_error(lua_tostring(lua.get(), -1));
}
void entitySoundEffects() {
  using namespace Project::Music;
  const auto music = parseScore("| a4/1 |");
  const SoundEffect oneShot{parseScore("tempo 240\nmeter 1/4\n| c5/4 |"), 0.5f};
  const auto effectFrames = static_cast<std::size_t>(oneShot.score.barEnds.front());
  AudioMixer mixer;
  ScorePlayer musicReference;
  ScorePlayer effectReference;
  mixer.musicPlayer().play(music, true);
  musicReference.play(music, true);
  effectReference.play(oneShot.score, false);
  require(mixer.playEffect(oneShot) && mixer.playEffect(oneShot), "Effects could not overlap");
  std::vector<float> actual(effectFrames + 1024), backing(actual.size()), effect(actual.size());
  mixer.render(actual.data(), actual.size());
  musicReference.render(backing.data(), backing.size());
  effectReference.render(effect.data(), effect.size());
  require(actual != backing, "Entity effects produced no mixed signal");
  for (std::size_t frame = 0; frame < actual.size(); ++frame) {
    require(std::abs(actual[frame] - backing[frame] - effect[frame]) < 0.00001f,
            "Overlapping effects changed the backing music or played past their end");
  }

  for (std::size_t slot = 0; slot < MaxSimultaneousEffects; ++slot) {
    require(mixer.playEffect(oneShot), "An effect slot could not be reused");
  }
  require(!mixer.playEffect(oneShot), "The effect voice limit was exceeded");
  mixer.musicPlayer().stop();
  mixer.render(actual.data(), effectFrames);
  require(std::all_of(actual.begin(), actual.begin() + effectFrames, [](float sample) { return std::abs(sample) <= 1.0f; }),
          "Overlapping effects exceeded the audio output range");
  require(mixer.playEffect(oneShot), "A voice did not free at its last frame");

  const std::string path = "cache/runtime-entity-sound.entity.lua";
  std::ofstream(path) << R"(
    components = {
      Sfx = { component = 'soundeffect', effects = {
        click = { score = 'tempo 240\nmeter 1/4\n| c5/4 |', volume = 0.4 }
      } }
    }
  )";
  LogsManager logs;
  Project::Utilities::ConfigReader config(logs);
  ResourcesHandler resources(logs);
  Project::Factories::ComponentsFactory factory(logs, config, resources);
  Project::Platform::SDLPlatform platform(logs);
  Project::Entities::EntitiesManager entities;
  entities.setPlatform(&platform);
  auto actor = std::make_shared<Project::Entities::Entity>(Project::Entities::EntityCategory::ENVIRONMENT, logs, factory);
  require(actor->attachLuaScript(path), "Could not load the effect-bearing entity script");
  const auto id = entities.addEntity(actor, "sound-fixture");
  auto* sound = dynamic_cast<Project::Components::SoundEffectComponent*>(actor->getComponent("Sfx"));
  require(sound && sound->findEffect("click"), "Factory did not attach the authored effect");
  auto* lua = actor->getLuaState();
  require(luaL_dostring(lua, "assert(playSoundEffect('click')); assert(not playSoundEffect('unknown'))") == LUA_OK,
          "The entity could not trigger its own configured effect");
  sound->setActive(false);
  require(luaL_dostring(lua, "assert(not playSoundEffect('click'))") == LUA_OK,
          "A disabled effect component still triggered sounds");
  entities.removeEntity(id);
  actor.reset();
  require(SDL_WasInit(SDL_INIT_AUDIO) != 0, "An effect could not start an idle audio device");
  platform.getMusicOutput()->close();
}
void smoke() {
  for (unsigned i = 0; i < 2; ++i) {
    Project::Core::GameEngine engine;
    engine.init();
    auto exit = std::async(std::launch::async, [] {
      std::this_thread::sleep_for(std::chrono::milliseconds(250));
      SDL_Event event{}; event.type = SDL_QUIT; SDL_PushEvent(&event);
    });
    SDL_Event enter{}; enter.type = SDL_KEYDOWN; enter.key.keysym.sym = SDLK_RETURN;
    enter.key.keysym.scancode = SDL_SCANCODE_RETURN;
    SDL_PushEvent(&enter);
    engine.run(); exit.get();
    require(SDL_WasInit(SDL_INIT_AUDIO) != 0, "Gameplay did not open its synthesized score");
    engine.clean(); engine.clean();
    require(SDL_WasInit(SDL_INIT_AUDIO) == 0, "Engine teardown left its audio subsystem open");
  }
}

void starterSmoke(const std::string& mode) {
  Project::Core::GameEngine engine;
  engine.init();

  auto press = [](SDL_Scancode key) {
    SDL_Event event{};
    event.type = SDL_KEYDOWN;
    event.key.keysym.scancode = key;
    require(SDL_PushEvent(&event) == 1, "Could not queue a starter key");
  };
  if (mode == "--starter-save") {
    press(SDL_SCANCODE_SPACE);
    press(SDL_SCANCODE_S);
  } else if (mode == "--starter-physics") {
    press(SDL_SCANCODE_R);
  } else if (mode == "--starter-animation") {
    press(SDL_SCANCODE_SPACE);
  } else {
    press(SDL_SCANCODE_ESCAPE);
  }

  std::promise<void> finished;
  auto exited = std::async(std::launch::async, [done = finished.get_future(), mode, press] {
    auto delay = std::chrono::milliseconds(250);
    if (mode == "--starter-physics") delay = std::chrono::milliseconds(1800);
    if (mode == "--starter-animation") delay = std::chrono::milliseconds(850);
    if (mode != "--starter-smoke" && done.wait_for(delay) == std::future_status::timeout)
      press(SDL_SCANCODE_ESCAPE);
    if (done.wait_for(std::chrono::seconds(2)) == std::future_status::ready) return true;
    SDL_Event quit{};
    quit.type = SDL_QUIT;
    SDL_PushEvent(&quit);
    return false;
  });
  engine.run();
  finished.set_value();
  require(exited.get(), "The starter did not exit in response to Escape");
  engine.clean();
}

void verifyStarterSprite(Project::States::GameState& state, Project::Factories::EntitiesFactory& entities,
                         SDL_Renderer* renderer) {
  auto robot = entities.createEntityFromLua("scripts/entities/robot.entity.lua");
  require(robot != nullptr, "Could not load the starter sprite entity");
  robot->initialize();
  auto* graphics = robot->getGraphicsComponent();
  require(graphics && graphics->getWidth() == 60 && graphics->getHeight() == 60, "Sprite display size is incorrect");
  state.getEntitiesManager()->addEntity(std::move(robot), "robot");
  auto* lua = state.getLuaState();
  Project::Bindings::LuaBindings::registerAnimation(lua, state);
  Project::Bindings::LuaBindings::registerParticles(lua, state);
  const auto run = [&](const char* code) {
    if (luaL_dostring(lua, code) != LUA_OK) throw std::runtime_error(lua_tostring(lua, -1));
  };
  const auto eyeColorIs = [&](const std::array<Uint8, 4>& expected) {
    SDL_SetRenderDrawColor(renderer, 24, 32, 44, 255);
    SDL_RenderClear(renderer);
    graphics->render();
    SDL_Rect pixel{179, 196, 1, 1};
    std::array<Uint8, 4> actual{};
    require(SDL_RenderReadPixels(renderer, &pixel, SDL_PIXELFORMAT_RGBA32, actual.data(), 4) == 0, SDL_GetError());
    return actual == expected;
  };

  run(R"lua(
    assert(particles.count("robot", "AntennaGlow") == 0)
    assert(particles.burst("robot", "CheerSparks", 3) == 3)
    assert(particles.count("robot", "CheerSparks") == 3)
    assert(particles.setEmitting("robot", "AntennaGlow", false))
    assert(not particles.setEmitting("robot", "missing", true))
    assert(particles.burst("missing", "CheerSparks") == nil)
    assert(animation.state("robot") == "idle")
    assert(not animation.trigger("robot", "unknown"))
    local event = animation.pollEvent("robot")
    assert(event.name == "idle_ready" and event.state == "idle" and event.clip == "idle" and event.frame == 1)
    assert(animation.trigger("robot", "increment"))
    assert(animation.state("robot") == "cheer")
    assert(animation.pollEvent("robot").name == "raise")
    assert(animation.pollEvent("robot") == nil)
  )lua");
  require(eyeColorIs({111, 242, 190, 255}), "First cheer frame did not use the sprite sheet region");
  graphics->update(0.091f);
  require(eyeColorIs({255, 217, 122, 255}), "Second cheer frame did not change the rendered sprite");
  run(R"lua(
    local event = animation.pollEvent("robot")
    assert(event.name == "tick" and event.state == "cheer" and event.clip == "cheer" and event.frame == 2)
    assert(animation.pollEvent("robot") == nil)
  )lua");
  graphics->update(0.8f);
  run(R"lua(
    local state, frame = animation.state("robot")
    assert(state == "idle" and frame == 2)
    assert(animation.pollEvent("robot").name == "lower")
    assert(animation.pollEvent("robot").name == "idle_ready")
    assert(animation.pollEvent("robot") == nil)
  )lua");
  require(eyeColorIs({25, 50, 73, 255}), "Remainder after the transition did not advance the idle clip");
  graphics->update(0.1f);
  run(R"lua(
    assert(select(2, animation.state("robot")) == 1)
    assert(animation.pollEvent("robot").name == "idle_ready")
    assert(animation.pollEvent("robot") == nil)
  )lua");
}

void verifyParticleEmitter(SDL_Renderer* renderer, LogsManager& logs) {
  LuaStateWrapper lua(logs);
  require(lua.loadScriptFromString(R"lua(
    Emitter = {
      rate = 8, emitting = false, max_particles = 2, burst_count = 5,
      lifetime_min = 0.5, lifetime_max = 0.5, speed_min = 64, speed_max = 64,
      direction = 0, spread = 0, start_size = 4, end_size = 4,
      start_color = "#ff0000", end_alpha = 255
    }
  )lua"), "Particle settings fixture could not be loaded");
  Project::Components::ParticleEmitterComponent emitter(renderer, nullptr, nullptr, logs);
  emitter.build(lua, "Emitter");
  emitter.setEntityPosition(16, 24);
  emitter.update(0.25f);
  require(emitter.getParticleCount() == 0, "Paused continuous emitter spawned particles");
  require(emitter.burst() == 2 && emitter.burst(1) == 0, "Burst did not honor the shared particle budget");

  const auto clear = [&] {
    SDL_SetRenderDrawColor(renderer, 0, 0, 0, 255);
    SDL_RenderClear(renderer);
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_ADD);
  };
  const auto redAt = [&](int x) {
    const SDL_Rect point{x, 24, 1, 1};
    std::array<Uint8, 4> pixel{};
    require(SDL_RenderReadPixels(renderer, &point, SDL_PIXELFORMAT_RGBA32, pixel.data(), 4) == 0, SDL_GetError());
    return pixel == std::array<Uint8, 4>{255, 0, 0, 255};
  };
  clear();
  emitter.render();
  require(redAt(16) && !redAt(24), "Burst particles did not render at the emitter origin");
  SDL_BlendMode previous{};
  require(SDL_GetRenderDrawBlendMode(renderer, &previous) == 0 && previous == SDL_BLENDMODE_ADD,
          "Particle rendering changed the renderer's blend mode");
  emitter.update(0.125f);
  clear();
  emitter.render();
  require(!redAt(16) && redAt(24), "Particles did not move using their authored speed and direction");
  emitter.update(0.375f);
  require(emitter.getParticleCount() == 0, "Burst particles outlived their configured lifetime");

  emitter.setEmitting(true);
  emitter.update(0.25f);
  require(emitter.getParticleCount() == 2, "Continuous emission did not meet its configured rate");
  emitter.setEntityPosition(48, 24);
  clear();
  emitter.render();
  require(redAt(16) && redAt(24) && !redAt(48), "Continuous births should be spaced in time and remain in world space");
  emitter.setEmitting(false);
  emitter.update(0.125f);
  require(emitter.getParticleCount() == 2, "Stopping emission removed live particles");
  emitter.update(0.5f);
  require(emitter.getParticleCount() == 0, "Stopped emitter did not drain after its particles expired");
  emitter.setEmitting(true);
  emitter.update(0.0625f);
  require(emitter.getParticleCount() == 0, "Resuming emission should start a fresh interval");
  emitter.update(0.0625f);
  clear();
  emitter.render();
  require(emitter.getParticleCount() == 1 && redAt(48), "Resumed emitter did not spawn at its new position");
}

void verifyStarterUi(Project::States::GameState& state, SDL_Renderer* renderer) {
  using Project::Ui::Anchor;
  const Project::Ui::AnchoredLayout layout{Anchor::BottomRight, -20, -18, 348, 218};
  const auto resized = layout.resolve({0, 0, 800, 450});
  require(resized.x == 432 && resized.y == 214, "Bottom-right anchor did not preserve its margins after resize");

  auto* lua = state.getLuaState();
  Project::Bindings::LuaBindings::registerUi(lua, state);
  const auto run = [&](const char* code) {
    if (luaL_dostring(lua, code) != LUA_OK) throw std::runtime_error(lua_tostring(lua, -1));
  };
  run(R"lua(
    assert(ui.show{
      layout={anchor="bottom_right", x=-20, y=-18, width=348, height=218},
      title="Audio", hint="Arrows / D-pad",
      widgets={
        {id="music", type="slider", label="Music", value=80, suffix="%"},
        {id="effect", type="slider", label="Effects", min=0, max=10, step=3, value=9},
        {id="back", type="button", label="Back"}
      }
    })
    assert(ui.isOpen() and ui.focused()=="music" and ui.value("music")==80)
    local shown, err = ui.show{widgets={{id="same"}, {id="same"}}}
    assert(shown == nil and err:match("unique") and ui.focused()=="music")
  )lua");

  const auto pixelIs = [&](int x, int y, const std::array<Uint8, 4>& expected) {
    const SDL_Rect point{x, y, 1, 1};
    std::array<Uint8, 4> actual{};
    require(SDL_RenderReadPixels(renderer, &point, SDL_PIXELFORMAT_RGBA32, actual.data(), 4) == 0, SDL_GetError());
    return actual == expected;
  };
  state.renderUi();
  require(pixelIs(273, 125, {24, 33, 49, 255}), "Anchored panel did not render at the expected window edge");
  require(pixelIs(288, 172, {130, 210, 255, 255}), "The first UI widget did not render a visible focus outline");
  const SDL_Rect smaller{0, 0, 540, 320};
  require(SDL_RenderSetViewport(renderer, &smaller) == 0, SDL_GetError());
  state.renderUi();
  require(pixelIs(173, 85, {24, 33, 49, 255}), "Anchored panel did not move when the viewport changed");
  SDL_RenderSetViewport(renderer, nullptr);

  const auto key = [&](SDL_Scancode scancode) {
    SDL_Event event{};
    event.type = SDL_KEYDOWN;
    event.key.keysym.scancode = scancode;
    require(state.handleUiInput(event), "The UI did not consume a keyboard navigation event");
  };
  const auto pad = [&](SDL_GameControllerButton button) {
    SDL_Event event{};
    event.type = SDL_CONTROLLERBUTTONDOWN;
    event.cbutton.button = button;
    require(state.handleUiInput(event), "The UI did not consume a gamepad navigation event");
  };
  pad(SDL_CONTROLLER_BUTTON_DPAD_DOWN);
  pad(SDL_CONTROLLER_BUTTON_DPAD_RIGHT);
  key(SDL_SCANCODE_LEFT);
  run(R"lua(
    assert(ui.focused()=="effect" and ui.value("effect")==9)
    local a, b = ui.pollEvent(), ui.pollEvent()
    assert(a.kind=="change" and a.id=="effect" and a.value==10)
    assert(b.kind=="change" and b.id=="effect" and b.value==9)
    assert(ui.setValue("effect", 20)==10 and ui.pollEvent()==nil)
  )lua");
  key(SDL_SCANCODE_UP);
  key(SDL_SCANCODE_UP);
  key(SDL_SCANCODE_RETURN);
  pad(SDL_CONTROLLER_BUTTON_B);
  run(R"lua(
    assert(ui.focused()=="back")
    local event = ui.pollEvent()
    assert(event.kind=="activate" and event.id=="back")
    assert(ui.pollEvent().kind=="cancel")
    ui.hide()
    assert(not ui.isOpen() and ui.focused()==nil and ui.pollEvent()==nil)
  )lua");
}

void starterGraphicsRendering() {
  require(SDL_Init(SDL_INIT_VIDEO) == 0, SDL_GetError());
  require(IMG_Init(IMG_INIT_PNG) & IMG_INIT_PNG, IMG_GetError());
  require(TTF_Init() == 0, TTF_GetError());
  {
    std::unique_ptr<SDL_Surface, decltype(&SDL_FreeSurface)> surface(
      SDL_CreateRGBSurfaceWithFormat(0, 640, 360, 32, SDL_PIXELFORMAT_RGBA32), SDL_FreeSurface);
    require(surface != nullptr, "Tilemap render target creation failed");
    std::unique_ptr<SDL_Renderer, decltype(&SDL_DestroyRenderer)> renderer(
      SDL_CreateSoftwareRenderer(surface.get()), SDL_DestroyRenderer);
    require(renderer != nullptr, "Tilemap software renderer creation failed");
    LogsManager logs;
    ResourcesHandler resources(logs);
    Project::Assets::AssetsManager assets(logs, resources);
    Project::Factories::AssetsFactory assetFactory(renderer.get(), logs, resources, assets);
    assetFactory.loadImportedAssets();
    require(assetFactory.createAssetFromLua("scripts/assets/platforms.asset.lua"), "Starter tilemap could not be loaded");
    const auto* map = assets.getMap("starter.tilemap");
    require(map != nullptr, "Starter tilemap was absent from the asset registry");
    TileHandler tiles(assets);
    ConfigReader config(logs);
    Project::Factories::ComponentsFactory components(logs, config, resources);
    components.setRenderer(renderer.get());
    components.setAssetsManager(&assets);
    Project::States::GameStateManager states(1, logs);
    Project::Factories::EntitiesFactory entities(logs, config, components, states);
    Project::States::GameState state(renderer.get(), logs, resources);
    state.setEntitiesManager(std::make_shared<Project::Entities::EntitiesManager>());
    state.setEntitiesFactory(&entities);
    state.setBackgroundColor(24, 32, 44);
    state.setDimensionMode(Project::States::DimensionMode::BOUNDED);
    state.setMapSize(270, 294);
    state.setMapTiles(tiles.buildMap(*map), {242, 178}, *map);
    state.render();

    const auto pixelIs = [&](int x, int y, const std::array<Uint8, 4>& expected) {
      SDL_Rect pixel{x, y, 1, 1};
      std::array<Uint8, 4> actual{};
      require(SDL_RenderReadPixels(renderer.get(), &pixel, SDL_PIXELFORMAT_RGBA32, actual.data(), 4) == 0, SDL_GetError());
      return actual == expected;
    };
    require(pixelIs(244, 182, {103, 154, 110, 255}), "Decorative grass tile rendered from the wrong atlas region");
    require(pixelIs(246, 290, {143, 158, 181, 255}), "Stone tile rendered from the wrong atlas column");
    require(pixelIs(262, 290, {163, 167, 141, 255}), "Stone tile rendered from the wrong atlas row");
    require(pixelIs(270, 290, {24, 32, 44, 255}) && pixelIs(262, 294, {24, 32, 44, 255}),
            "Rendering exceeded the bounded map edges");
    require(pixelIs(244, 220, {24, 32, 44, 255}), "Empty tile cells should show the background");
    const auto floor = raycast(state, {262, 210}, {262, 310});
    require(floor && floor->layer == 3 && floor->point.y == 290, "Ray did not hit the rendered solid tile");
    require(!raycast(state, {271, 282}, {271, 312}) && !raycast(state, {262, 295}, {262, 310}),
            "Colliders exceeded the bounded map edges");
    verifyStarterSprite(state, entities, renderer.get());
    verifyParticleEmitter(renderer.get(), logs);
    verifyStarterUi(state, renderer.get());
  }
  TTF_Quit();
  IMG_Quit();
  SDL_Quit();
}

void starterInputFixture(const std::string& mode) {
  SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1");
  Project::Core::GameEngine engine;
  engine.init();
  const int device = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
    SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
  require(device >= 0 && SDL_IsGameController(device), "Could not attach a virtual SDL gamepad");
  {
    std::unique_ptr<SDL_Joystick, decltype(&SDL_JoystickClose)> pad(SDL_JoystickOpen(device), SDL_JoystickClose);
    require(pad != nullptr, "Could not open the virtual gamepad");
    auto sendKey = [](SDL_Scancode key, bool down) {
      SDL_Event event{};
      event.type = down ? SDL_KEYDOWN : SDL_KEYUP;
      event.key.keysym.scancode = key;
      require(SDL_PushEvent(&event) == 1, "Could not send a test key");
    };
    auto sendButton = [&](SDL_GameControllerButton button, bool down) {
      require(SDL_JoystickSetVirtualButton(pad.get(), button, down ? 1 : 0) == 0, "Could not send a virtual gamepad button");
    };
    auto interrupt = [] {
      SDL_Event event{};
      event.type = SDL_QUIT;
      SDL_PushEvent(&event);
    };
    std::promise<void> finished;
    auto driver = std::async(std::launch::async, [&, done = finished.get_future()] {
      auto tap = [&done](auto send, auto control) {
        send(control, true);
        if (done.wait_for(std::chrono::milliseconds(100)) == std::future_status::ready) return;
        send(control, false);
        done.wait_for(std::chrono::milliseconds(100));
      };
      try {
        if (mode == "--starter-audio-controls") {
          tap(sendKey, SDL_SCANCODE_M);
          tap(sendKey, SDL_SCANCODE_LEFT);
          tap(sendKey, SDL_SCANCODE_LEFT);
          tap(sendButton, SDL_CONTROLLER_BUTTON_DPAD_DOWN);
          tap(sendButton, SDL_CONTROLLER_BUTTON_DPAD_LEFT);
          tap(sendButton, SDL_CONTROLLER_BUTTON_DPAD_LEFT);
          tap(sendButton, SDL_CONTROLLER_BUTTON_DPAD_LEFT);
          tap(sendButton, SDL_CONTROLLER_BUTTON_DPAD_DOWN);
          tap(sendButton, SDL_CONTROLLER_BUTTON_A);
          tap(sendKey, SDL_SCANCODE_M);
          tap(sendKey, SDL_SCANCODE_DOWN);
          tap(sendKey, SDL_SCANCODE_DOWN);
          tap(sendKey, SDL_SCANCODE_RETURN);
        } else if (mode == "--starter-rebind") {
          tap(sendKey, SDL_SCANCODE_TAB);
          tap(sendKey, SDL_SCANCODE_K);
          tap(sendKey, SDL_SCANCODE_J);
          tap(sendButton, SDL_CONTROLLER_BUTTON_RIGHTSHOULDER);
          tap(sendButton, SDL_CONTROLLER_BUTTON_LEFTSHOULDER);
          tap(sendButton, SDL_CONTROLLER_BUTTON_B); // Back from Controls.
        } else if (mode == "--starter-gamepad") {
          tap(sendButton, SDL_CONTROLLER_BUTTON_A);
          tap(sendButton, SDL_CONTROLLER_BUTTON_X);
        } else if (mode == "--starter-old-controls") {
          tap(sendKey, SDL_SCANCODE_SPACE);
          tap(sendButton, SDL_CONTROLLER_BUTTON_A);
          tap(sendButton, SDL_CONTROLLER_BUTTON_X);
        } else if (mode == "--starter-custom-keyboard") {
          tap(sendKey, SDL_SCANCODE_J);
          tap(sendKey, SDL_SCANCODE_S);
        } else if (mode == "--starter-custom-gamepad") {
          tap(sendButton, SDL_CONTROLLER_BUTTON_LEFTSHOULDER);
          tap(sendButton, SDL_CONTROLLER_BUTTON_X);
        }
        if (mode == "--starter-custom-keyboard") sendKey(SDL_SCANCODE_ESCAPE, true);
        else sendButton(SDL_CONTROLLER_BUTTON_B, true);
        if (done.wait_for(std::chrono::seconds(2)) == std::future_status::ready) return true;
        interrupt();
        return false;
      } catch (...) {
        interrupt();
        throw;
      }
    });
    engine.run();
    finished.set_value();
    require(driver.get(), "The starter did not exit via its keyboard or gamepad action");
  }
  require(SDL_JoystickDetachVirtual(device) == 0, "Could not detach the virtual gamepad");
  engine.clean();
}

void sampledStarterAudio() {
  using namespace Project::Music;
  const auto clip = loadSampleClip("resources/imported/sound-starter.tick.pcm");
  constexpr auto musicPath = "resources/imported/music-starter.theme.pcm";
  PcmReader reference(musicPath);
  StreamedMusic track(musicPath, false);
  AudioMixer mixer;
  mixer.setStream(&track);
  mixer.setVolumes({0.0f, 0.5f});
  require(mixer.playSample(clip), "Could not play the imported sample");
  std::array<float, 512> actual{}, expected{};
  mixer.render(actual.data(), actual.size());
  require(clip->size() > actual.size(), "Sample fixture ended before the volume test");
  for (std::size_t i = 0; i < actual.size(); ++i)
    require(std::abs(actual[i] - (*clip)[i] * 0.5f) < 1e-6f, "Effects volume did not isolate the sample");
  require(std::any_of(actual.begin(), actual.end(), [](float value) { return std::abs(value) > 0.01f; }),
          "Imported sound effect was silent");

  reference.read(expected.data(), expected.size()); // The muted stream has already advanced.
  mixer.setVolumes({0.25f, 0.0f});
  bool heardMusic = false;
  for (int block = 0; block < 80; ++block) { // Cross the ring buffer boundary.
    std::this_thread::sleep_for(std::chrono::milliseconds(4));
    require(reference.read(expected.data(), expected.size()) == expected.size(), "Track fixture is too short");
    mixer.render(actual.data(), actual.size());
    for (std::size_t i = 0; i < actual.size(); ++i) {
      require(std::abs(actual[i] - expected[i] * 0.25f) < 1e-6f, "Stream or music volume did not match the file");
      heardMusic = heardMusic || std::abs(actual[i]) > 0.01f;
    }
  }
  require(heardMusic, "Streamed music was silent");
}
}
int main(int argc, char** argv) {
  SDL_SetMainReady();
  CrashReporter::install();
  CrashReporter::setPhase("runtime regression");
  SDL_setenv("SDL_VIDEODRIVER", "dummy", 1);
  SDL_setenv("SDL_AUDIODRIVER", "dummy", 0);
  if (argc > 1) {
    const std::string mode = argv[1];
    CrashReporter::setPhase("crash fixture");
    if (mode == "--terminate") { std::thread thread([] { throw std::runtime_error("uncaught worker fixture"); }); thread.join(); }
    if (mode == "--abort") std::raise(SIGABRT);
#ifdef _WIN32
    if (mode == "--native" || mode == "--native-after-init") {
      LogsManager logs;
      Project::Platform::SDLPlatform platform(logs);
      if (mode == "--native-after-init") require(platform.init("Crash fixture", 64, 64, false, false, false), "Native fixture SDL initialization failed");
      volatile uintptr_t invalidAddress = 1;
      *reinterpret_cast<volatile int*>(invalidAddress) = 1;
    }
#else
    if (mode == "--native") std::raise(SIGSEGV);
#endif
    if (mode == "--unknown") { try { throw 42; } catch (...) { CrashReporter::reportException(std::current_exception()); } return 1; }
    if (mode == "--engine-smoke") { try { smoke(); return 0; } catch (...) { CrashReporter::reportException(std::current_exception()); return 1; } }
    if (mode == "--starter-smoke" || mode == "--starter-save" || mode == "--starter-physics" || mode == "--starter-animation") {
      try { starterSmoke(mode); return 0; }
      catch (...) { CrashReporter::reportException(std::current_exception()); return 1; }
    }
    if (mode == "--starter-audio-mix") {
      try { sampledStarterAudio(); return 0; }
      catch (...) { CrashReporter::reportException(std::current_exception()); return 1; }
    }
    if (mode == "--starter-rendering") {
      try { starterGraphicsRendering(); return 0; }
      catch (...) { CrashReporter::reportException(std::current_exception()); return 1; }
    }
    if (mode == "--starter-audio-controls" || mode == "--starter-gamepad" || mode == "--starter-rebind" || mode == "--starter-old-controls" ||
        mode == "--starter-custom-keyboard" || mode == "--starter-custom-gamepad") {
      try { starterInputFixture(mode); return 0; }
      catch (...) { CrashReporter::reportException(std::current_exception()); return 1; }
    }
  }
  try {
    queues(); pools(); logs(); leases(); resources(); hotReload(); network(); incompatibleLuaCache(); synthesizedMusic(); adaptiveMusic();
    entitySoundEffects();
    std::cout << "Runtime regression tests passed\n";
    return 0;
  } catch (...) { CrashReporter::reportException(std::current_exception()); return 1; }
}
