# Engine reliability review

Review date: 2026-12-15. Scope: process startup, engine lifecycle, frame scheduling,
threading, logging, resource loading, texture ownership, pools, animation, and
network task/callback lifetimes. No Git commands or repository metadata access were
used.

## Confirmed defects and changes

| Risk | Finding | Change |
| --- | --- | --- |
| Crash / double destruction | Engine shutdown destroyed SDL's renderer before components, cursor textures, fonts, and resource caches. Failed initialization skipped explicit cleanup. | Cleanup is idempotent and releases dependants before SDL, including partial initialization. Quit events stop the loop before teardown. |
| Hidden execution failure | Construction happened outside the entry-point catch; initialization/runtime exceptions were swallowed and the process returned success. | Construct inside the guarded entry point, report standard and nonstandard exceptions, and return failure. Lua validation failures propagate as scripting errors. |
| Concurrent use after free | The queue reclaimed nodes while other producers/consumers could still access them. Work could be visible before its pending count was published. | Replace unsafe reclamation with a mutex-backed compatibility queue. ThreadPool publishes/dequeues work and tracks active jobs under one mutex. |
| Dangling logger / lost failures | The singleton pool retained an engine-owned logger, and worker exceptions were only logged. | No retained logger pointer. wait() drains jobs and rethrows the first failure to its caller. Partially created worker sets are joined on constructor failure. |
| Logging races | A shared logging worker accessed instance-owned files after destruction; flush could race an entry already removed from the queue. Destroying one logger stopped logging for others. | Each logger serializes buffered writes and flushes to its own streams. No global worker or borrowed file pointers. Timestamp conversion uses thread-safe platform APIs. Routine logging does not open modal dialogs. |
| Shared texture double destruction | Resource cache entries, assets, graphics components, fallback entries, and atlas ownership overlapped. | Atlas and fallback stores own textures. Cache entries, texture/tile assets, animation frames, and graphics components borrow them. Text rendering instead returns independently owned textures, including fallbacks. |
| SDL threading violations | Texture creation, atlas copying, hot reload, and render-component updates could run on background threads. | Decode on bounded workers; resolve texture futures and upload through processPendingLoads() on the engine thread. Run ordered systems on that thread. Hot reload only queues upload requests. |
| Dangling render commands | Removing a component left its pointer in a previous frame's command buffer. | Remove it from both command buffers. |
| Loader lifecycle | A stopped loader could accept work that never completed; raw asynchronous mesh deleters referenced the destroyed loader/pool. | Reject work after stopping, join image workers, resolve pending requests, propagate decoding exceptions, and give mesh/audio results independent shared ownership and accounting leases. |
| Resource leaks | Mip generation leaked its original surface. Replacing a font leaked the previous font. OpenGL contexts were not deleted. Some surface-created cursors/textures were untracked, while SDL's default cursor was freed as though owned. | Consume/free surfaces during mip generation, close replaced fonts, delete GL contexts, and track only owned cursor resources. |
| Pool memory safety | Over-aligned objects used ordinary allocation. Throwing constructors could strand slots. Pool sizing could overflow; duplicate/foreign buffer releases were accepted. | Use matching aligned allocation/deallocation, restore slots on construction failure, check dimensions, and validate releases. |
| Network lifetime / reentrancy | Detached tasks accessed a destroyed service; callbacks captured destroyed components. Callbacks ran under a service mutex and on a background watcher. Payload construction took iterators from two distinct temporary strings. | Use one joined service worker, remove component subscriptions, guard copied callbacks with lifetime tokens, dispatch on the owner thread outside locks, and materialize the payload string once. |
| Animation indexing | A single-frame ping-pong animation could decrement index zero; reverse playback selected an invalid index before frames were added. | Guard empty/single-frame cases and normalize the index before access. |
| Unbounded frame catch-up | A long stall could trigger an excessive fixed-update loop. Clearing was tied to simulation updates, so renders without an update retained old pixels. | Clamp accumulated elapsed time, cap catch-up at eight updates, retain only the fractional remainder, and clear once per rendered frame. |

## Optimizations

- The resource pool still permits 32 buffers of 4 MiB, but allocates backing buffers
  only when acquired. This removes the former eager 128 MiB buffer allocation per
  ResourcesHandler. This is a capacity/allocation change, not a measured FPS claim.
- Image decoding uses at most four workers and ThreadPool uses at most eight.
- The supplied system dependency chain is serial; execute it directly instead of
  enqueueing and waiting at every dependency stage. Remove empty per-frame GPU
  profiling jobs.
- Logging buffers normal file output and explicitly flushes errors and lifecycle
  boundaries, instead of flushing each message from a shared worker.
- Same-size hot reloads reuse existing atlas regions; watcher registrations are
  deduplicated and shutdown interrupts its polling wait.
- Read and validate max_fps, including caps below 60 FPS, within a safe 1–1000 FPS range. Keep fixed simulation
  updates independent of rendering.

## Crash reporting

CrashReporter installs before engine construction. With the normal bin working
directory, reports are written to bin/resources/logs/crashes/crash-<time>-<pid>.txt.
If creating the report directory fails, it attempts the system temporary directory
under project_doeville_x-crashes. If no file can be opened, diagnostics still go to
standard error.

Reports include the build/compiler, current engine phase, error category/message,
and stack addresses at the reporting boundary. Windows reports include the module
base for address rebasing. A caught C++ exception's reporting stack is explicitly
labelled as the handler location; it is not presented as the original throw site.
Keep the matching executable with its debug symbols for debugging a report.

On Windows, unhandled native exceptions additionally attempt a same-name .dmp
using the exception context. The native handler uses preopened handles and bypasses
engine logging/cleanup locks. SIGABRT and std::terminate also produce diagnostics.
SDL's own signal handlers are disabled during platform initialization so they do
not replace the engine handlers. On POSIX, fatal signals write a minimal numeric
record through write(2) and exit; this path does not attempt unsafe C++ unwinding
or stack symbolization.

Normal exits discard unused report reservations. Observed errors retain their text
reports; native faults can retain their dump. Empty reserved dumps may remain
after abrupt signal termination. Reports remain local; nothing is uploaded.
There is no automatic deletion of retained crash reports.

The entry point returns a nonzero status on startup/runtime failure and shows one
error dialog pointing to the report. Use --no-error-dialog for unattended runs.

Native capture is best effort. Severe stack/heap corruption, forced process
termination, or an unwritable/full destination may prevent a complete report.
In-process Windows dumping is not a substitute for an external crash collector.

## Resource and callback contracts

- Call ResourcesHandler::processPendingLoads() each frame on the creating engine
  thread. GameEngine does this. loadTexture() also pumps pending loads while
  waiting. Texture futures never perform GPU calls on a decoder thread.
- Borrowed cached textures remain valid until resource cleanup. Destroy components
  and assets before cleaning their ResourcesHandler. A standalone renderer must
  likewise outlive its ResourcesHandler.
- Direct legacy BackgroundLoader::streamTexture() and
  StreamingManager::requestTexture() use deferred futures: call get() on the
  requesting render thread. Their raw texture result belongs to the caller.
- MeshData owns its storage. AudioData::storage owns the WAV buffer exposed by
  buffer; do not manually free that borrowed pointer. Shared results and their
  accounting leases can outlive the loader.
- NetworkService::poll() dispatches callbacks on its creating thread.
  NetworkComponent calls it during updates. Standalone NetworkWatcher users must
  call watcher.poll() from the engine thread; it no longer mutates entities from
  a background polling thread.
- ThreadPool::wait() is an external synchronization boundary. Do not call it
  recursively from one of that pool's jobs.

## Validation

Run from the repository root:

```sh
python -B -m unittest discover -s tests -v
make -j4 test-runtime test-physics
```

The native runtime suite covers concurrent producers/consumers, task completion
and exception propagation, throwing/over-aligned pooled objects, buffer release
validation, multiple logger lifetimes, budget reservations, shared asset/atlas and
text-fallback ownership, outstanding image futures at shutdown, mesh results after
loader destruction, single-frame animation, mip generation (including one-pixel-wide/tall images), reentrant hot reload,
network callback reentrancy, and network destruction with outstanding work.

The test runner also runs two headless engine startup/run/shutdown cycles,
intentional uncaught-thread exceptions, abort, native access violations, unknown
C++ exceptions, and a real executable startup failure in isolated child processes.
On Windows it checks the native dump's MDMP signature, including a fault after SDL
initialization. Child output is retained in bin/cache/runtime-tests/.

Validated toolchain: Windows MSYS2 MINGW64 GCC 14.2.0, SDL2 2.26.5, Lua 5.4.6.
The existing Python tooling suite has nine tests; the physics suite has 34.

This toolchain cannot link AddressSanitizer/UndefinedBehaviorSanitizer: its linker
reports missing -lasan and -lubsan. The asan mode includes both sanitizers for a
supporting toolchain, but sanitizer-based leak/undefined-behavior validation was
not performed in the original Windows audit. The cross-platform follow-up ran
all three CTest suites on Windows and Ubuntu under WSL, including POSIX signal
reporting on Linux. The macOS CI jobs cover Apple Silicon and Intel. Native macOS
execution and graphical driver performance remain unverified locally.
