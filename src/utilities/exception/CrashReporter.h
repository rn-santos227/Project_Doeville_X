#ifndef CRASH_REPORTER_H
#define CRASH_REPORTER_H
#include <exception>
#include <string>
namespace Project::Utilities {
  // Install once, before constructing any engine subsystem. Reports stay local.
  class CrashReporter {
  public:
    static void install(const std::string& directory = "resources/logs/crashes") noexcept;
    static void finish() noexcept; // Normal exit: close handles and discard unused reservations.
    // phase must point to a string literal (also read by native fault handlers).
    static void setPhase(const char* phase) noexcept;
    static bool hasErrors() noexcept;
    static const char* reportPath() noexcept;
    static void report(const char* category, const char* message) noexcept;
    static void reportException(std::exception_ptr error) noexcept;
  };
}
#endif
