#define SDL_MAIN_HANDLED
#include <SDL.h>
#include <SDL_image.h>
#include <algorithm>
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
#include "bindings/LuaMusicBindings.h"
#include "components/sound_effect_component/SoundEffectComponent.h"
#include "handlers/animation/Animation.h"
#include "handlers/font/FontHandler.h"
#include "handlers/resources/ResourcesHandler.h"
#include "helpers/object_pool/ObjectPool.h"
#include "platform/sdl/MusicOutput.h"
#include "services/network/NetworkService.h"
#include "services/music/MusicComposer.h"
#include "utilities/exception/CrashReporter.h"
#include "utilities/exception/EngineException.h"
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

void starterSmoke(bool saveProgress) {
  Project::Core::GameEngine engine;
  engine.init();

  auto press = [](SDL_Scancode key) {
    SDL_Event event{};
    event.type = SDL_KEYDOWN;
    event.key.keysym.scancode = key;
    require(SDL_PushEvent(&event) == 1, "Could not queue a starter key");
  };
  if (saveProgress) {
    press(SDL_SCANCODE_SPACE);
    press(SDL_SCANCODE_S);
  } else {
    press(SDL_SCANCODE_ESCAPE);
  }

  std::promise<void> finished;
  auto exited = std::async(std::launch::async, [done = finished.get_future(), saveProgress, press] {
    if (saveProgress && done.wait_for(std::chrono::milliseconds(250)) == std::future_status::timeout)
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
    if (mode == "--starter-smoke" || mode == "--starter-save") {
      try { starterSmoke(mode == "--starter-save"); return 0; }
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
