#include "CrashReporter.h"
#include "EngineException.h"
#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <mutex>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <dbghelp.h>
#else
#include <fcntl.h>
#include <unistd.h>
#include <execinfo.h>
#endif

namespace Project::Utilities {
namespace {
  std::once_flag installed;
  std::mutex reportMutex;
  std::atomic<const char*> phase{"startup"};
  static_assert(std::atomic<const char*>::is_always_lock_free);
  char path[2048]{};
  std::atomic<bool> recorded{false};
  std::atomic_flag fatalActive = ATOMIC_FLAG_INIT;
#ifdef _WIN32
  HANDLE reportFile = INVALID_HANDLE_VALUE;
  HANDLE dumpFile = INVALID_HANDLE_VALUE;
#ifdef __MINGW32__
  LPTOP_LEVEL_EXCEPTION_FILTER previousFilter = nullptr;
#endif
#else
  int reportFile = -1;
#endif
  void writeBytes(const char* data, size_t size) noexcept {
#ifdef _WIN32
    DWORD written;
    if (reportFile != INVALID_HANDLE_VALUE) WriteFile(reportFile, data, static_cast<DWORD>(size), &written, nullptr);
    WriteFile(GetStdHandle(STD_ERROR_HANDLE), data, static_cast<DWORD>(size), &written, nullptr);
#else
    // Only write(2) is used from POSIX signal handlers.
    if (reportFile >= 0) { auto ignored = ::write(reportFile, data, size); (void)ignored; }
    auto ignored = ::write(STDERR_FILENO, data, size); (void)ignored;
#endif
  }
  void writeText(const char* text) noexcept {
    if (!text) text = "(unknown)";
    size_t length = 0;
    while (text[length] && length < 16384) ++length;
    writeBytes(text, length);
  }
  void writeNumber(unsigned long long number, unsigned base = 16) noexcept {
    char buffer[32];
    char* end = buffer + sizeof(buffer);
    char* current = end;
    do { *--current = "0123456789abcdef"[number % base]; number /= base; } while (number);
    writeBytes(current, static_cast<size_t>(end - current));
  }
  void fatalHeader(const char* kind) noexcept {
    recorded.store(true, std::memory_order_relaxed);
    writeText("\nFATAL: "); writeText(kind);
    writeText("\nphase: "); writeText(phase.load(std::memory_order_relaxed));
  }
  void signalHandler(int signal) noexcept {
    if (fatalActive.test_and_set()) std::_Exit(128 + signal);
    fatalHeader("signal");
    writeText("\nsignal: "); writeNumber(static_cast<unsigned>(signal), 10);
    writeText("\n");
    std::_Exit(128 + signal);
  }
#ifdef _WIN32
  LONG WINAPI nativeFault(EXCEPTION_POINTERS* info) noexcept {
#ifdef __MINGW32__
    // MinGW's runtime filter lets GCC resume unwinding and call std::terminate
    // with the original exception. Keep native faults on our minidump path.
    constexpr DWORD gccException = 0x20474343;
    if (info->ExceptionRecord->ExceptionCode == gccException && previousFilter) {
      const LONG result = previousFilter(info);
      if (result != EXCEPTION_CONTINUE_SEARCH) return result;
    }
#endif
    if (fatalActive.test_and_set()) return EXCEPTION_EXECUTE_HANDLER;
    fatalHeader("Windows exception");
    writeText("\ncode: 0x"); writeNumber(info->ExceptionRecord->ExceptionCode);
    writeText("\naddress: 0x"); writeNumber(reinterpret_cast<uintptr_t>(info->ExceptionRecord->ExceptionAddress));
    writeText("\n");
    // Best effort in-process minidump. No heap-backed logger or engine locks.
    MINIDUMP_EXCEPTION_INFORMATION exceptionInfo{GetCurrentThreadId(), info, FALSE};
    if (dumpFile != INVALID_HANDLE_VALUE) {
      const BOOL saved = MiniDumpWriteDump(GetCurrentProcess(), GetCurrentProcessId(), dumpFile,
        MiniDumpNormal, &exceptionInfo, nullptr, nullptr);
      writeText(saved ? "minidump: saved\n" : "minidump: failed\n");
      FlushFileBuffers(dumpFile);
    }
    if (reportFile != INVALID_HANDLE_VALUE) FlushFileBuffers(reportFile);
    return EXCEPTION_EXECUTE_HANDLER;
  }
#endif
  void terminateHandler() noexcept {
    if (fatalActive.test_and_set()) std::_Exit(EXIT_FAILURE);
    CrashReporter::reportException(std::current_exception());
    std::_Exit(EXIT_FAILURE);
  }
  const char* categoryName(ErrorCategory category) noexcept {
    switch (category) {
      case ErrorCategory::SDL: return "SDL";
      case ErrorCategory::CONFIG: return "configuration";
      case ErrorCategory::RESOURCE: return "resource";
      case ErrorCategory::GAME_STATE: return "game state";
      case ErrorCategory::SCRIPTING: return "scripting";
      case ErrorCategory::RUNTIME: return "runtime";
      case ErrorCategory::INPUT: return "input";
      default: return "unknown";
    }
  }
}
void CrashReporter::install(const std::string& directory) noexcept {
  try {
    std::call_once(installed, [&] {
      std::error_code error;
      auto folder = std::filesystem::absolute(directory, error);
      if (!error) std::filesystem::create_directories(folder, error);
      if (error) {
        error.clear();
        folder = std::filesystem::temp_directory_path(error) / "project_doeville_x-crashes";
        if (!error) std::filesystem::create_directories(folder, error);
      }
#ifdef _WIN32
      const auto pid = GetCurrentProcessId();
#else
      const auto pid = getpid();
#endif
      const auto timestamp = std::chrono::duration_cast<std::chrono::microseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
      const auto filename = "crash-" + std::to_string(timestamp) + "-" + std::to_string(pid);
      const auto fullPath = (folder / (filename + ".txt")).string();
      if (!error && fullPath.size() < sizeof(path)) {
        std::memcpy(path, fullPath.c_str(), fullPath.size() + 1);
#ifdef _WIN32
        reportFile = CreateFileW((folder / (filename + ".txt")).c_str(), GENERIC_WRITE,
          FILE_SHARE_READ, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (reportFile != INVALID_HANDLE_VALUE) dumpFile = CreateFileW((folder / (filename + ".dmp")).c_str(), GENERIC_WRITE,
          FILE_SHARE_READ, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
#else
        reportFile = ::open(path, O_WRONLY | O_CREAT | O_EXCL | O_APPEND, 0600);
#endif
      }
#ifdef _WIN32
      if (reportFile == INVALID_HANDLE_VALUE) path[0] = '\0';
#else
      if (reportFile < 0) path[0] = '\0';
#endif
      std::atexit(CrashReporter::finish);
      writeText("Project Doeville X diagnostic session\nformat: 1\nbuild: " __DATE__ " " __TIME__ "\n");
#ifdef _WIN32
      writeText("platform: Windows\nmodule_base: 0x");
      writeNumber(reinterpret_cast<uintptr_t>(GetModuleHandleW(nullptr)));
      writeText("\n");
#ifdef __MINGW32__
      previousFilter = SetUnhandledExceptionFilter(nativeFault);
#else
      SetUnhandledExceptionFilter(nativeFault);
#endif
      // Suppress the OS crash dialog; diagnostics are written before termination.
      SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
#endif
      writeText("compiler: " __VERSION__ "\nengine_log: resources/logs/logs.txt\nlua_log: resources/logs/lua_logs.txt\n");
      std::set_terminate(terminateHandler);
#ifdef _WIN32
      std::signal(SIGABRT, signalHandler); // Native faults go through SEH for a fault-context dump.
#else
      for (int signal : {SIGABRT, SIGFPE, SIGILL, SIGSEGV}) std::signal(signal, signalHandler);
#endif
#ifdef SIGBUS
      std::signal(SIGBUS, signalHandler);
#endif
    });
  } catch (...) {
    writeText("Crash reporter initialization failed; stderr remains available.\n");
    std::set_terminate(terminateHandler);
  }
}
void CrashReporter::finish() noexcept {
  try {
    bool ownsReport = false;
#ifdef _WIN32
    ownsReport = reportFile != INVALID_HANDLE_VALUE;
    if (ownsReport) { CloseHandle(reportFile); reportFile = INVALID_HANDLE_VALUE; }
    if (dumpFile != INVALID_HANDLE_VALUE) {
      LARGE_INTEGER size{};
      const bool empty = GetFileSizeEx(dumpFile, &size) && size.QuadPart == 0;
      CloseHandle(dumpFile); dumpFile = INVALID_HANDLE_VALUE;
      if (empty) { std::error_code error; std::filesystem::remove(std::filesystem::path(path).replace_extension(".dmp"), error); }
    }
#else
    ownsReport = reportFile >= 0;
    if (ownsReport) { close(reportFile); reportFile = -1; }
#endif
    if (ownsReport && !recorded.load()) { std::error_code error; std::filesystem::remove(path, error); }
  } catch (...) { }
}
void CrashReporter::setPhase(const char* value) noexcept { phase.store(value, std::memory_order_relaxed); }
bool CrashReporter::hasErrors() noexcept { return recorded.load(std::memory_order_relaxed); }
const char* CrashReporter::reportPath() noexcept { return path; }
void CrashReporter::report(const char* category, const char* message) noexcept {
  try {
    std::unique_lock<std::mutex> lock(reportMutex, std::try_to_lock);
    if (!lock.owns_lock()) { writeText("Concurrent exception report: "); writeText(message); writeText("\n"); return; }
    recorded.store(true, std::memory_order_relaxed);
    writeText("\nERROR\nphase: "); writeText(phase.load(std::memory_order_relaxed));
    writeText("\ncategory: "); writeText(category);
    writeText("\nmessage: "); writeText(message);
    writeText("\nreport_stack (handler location):\n");
    void* frames[48]{};
#ifdef _WIN32
    const auto count = CaptureStackBackTrace(0, 48, frames, nullptr);
#else
    const auto count = backtrace(frames, 48);
#endif
    for (unsigned i = 0; i < static_cast<unsigned>(count); ++i) {
      writeText("0x"); writeNumber(reinterpret_cast<uintptr_t>(frames[i])); writeText("\n");
    }
#ifdef _WIN32
    if (reportFile != INVALID_HANDLE_VALUE) FlushFileBuffers(reportFile);
#else
    if (reportFile >= 0) fsync(reportFile);
#endif
  } catch (...) { writeText("Failed to finish crash report.\n"); }
}
void CrashReporter::reportException(std::exception_ptr error) noexcept {
  try {
    if (error) std::rethrow_exception(error);
    report("terminate", "std::terminate called without an active exception");
  } catch (const EngineException& exception) {
    report(categoryName(exception.getCategory()), exception.what());
  } catch (const std::exception& exception) {
    report("C++ exception", exception.what());
  } catch (...) {
    report("C++ exception", "non-standard exception");
  }
}
}
