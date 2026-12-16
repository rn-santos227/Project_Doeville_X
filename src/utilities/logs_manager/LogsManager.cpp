#include "LogsManager.h"

#include <cstdlib>

#include "libraries/constants/Constants.h"
#include "libraries/keys/Keys.h"

namespace Project::Utilities {
  namespace Constants = Project::Libraries::Constants;
  namespace Keys = Project::Libraries::Keys;

  LogsManager::LogsManager() {
    logFilePath = Constants::DEFAULT_LOG_FILE_PATH;
    luaLogFilePath = Constants::DEFAULT_LUA_LOG_FILE_PATH;
    std::error_code directoryError;
    std::filesystem::create_directories(Constants::DEFAULT_LOGS_DIRECTORY, directoryError);
    logFile.open(logFilePath, std::ios_base::app);
    luaLogFile.open(luaLogFilePath, std::ios_base::app);

    if (!logFile.is_open()) {
      logFile.open(logFilePath, std::ios_base::out);
      if (!logFile.is_open()) {
        std::cerr << "Failed to create log file: " << logFilePath << std::endl;
      }
    }

    if (!luaLogFile.is_open()) {
      luaLogFile.open(luaLogFilePath, std::ios_base::out);
      if (!luaLogFile.is_open()) {
        std::cerr << "Failed to create lua log file: " << luaLogFilePath << std::endl;
      }
    }

  }

  LogsManager::~LogsManager() { flushLogs(); }

  void LogsManager::enqueueLog(const std::string& message, std::ostream* stream, std::ofstream* file) {
    std::lock_guard<std::mutex> lock(outputMutex);
    if (stream) (*stream) << message;
    if (file && file->is_open()) (*file) << message;
  }

  bool LogsManager::checkAndLogError(bool condition, const std::string& errorMsg) {
    if (condition) {
      logError(errorMsg);
    }
    return condition;
  }

  void LogsManager::logError(const std::string& message) {
    std::string timestamp = getCurrentTimestamp();
    std::string sanitizedMessage = sanitizePath(message);
    std::string logMessage = Constants::LOG_ERROR + timestamp + " - " + sanitizedMessage + "\n";
    enqueueLog(logMessage, &std::cout, &logFile);
    flushLogs();
  }

  void LogsManager::logLuaMessage(const std::string& message) {
    std::string timestamp = getCurrentTimestamp();
    std::string sanitizedMessage = sanitizePath(message);
    std::string logMessage = Constants::LOG_LUA + timestamp + " - " + sanitizedMessage + "\n";
    enqueueLog(logMessage, &std::cout, &luaLogFile);
  }

  void LogsManager::logMessage(const std::string& message) {
    std::string timestamp = getCurrentTimestamp();
    std::string sanitizedMessage = sanitizePath(message);
    std::string logMessage = Constants::LOG_INFO + timestamp + " - " + sanitizedMessage + "\n";
    enqueueLog(logMessage, &std::cout, &logFile);
  }

  void LogsManager::logWarning(const std::string& message) {
    std::string timestamp = getCurrentTimestamp();
    std::string sanitizedMessage = sanitizePath(message);
    std::string logMessage = Constants::LOG_WARNING + timestamp + " - " + sanitizedMessage + "\n";
    enqueueLog(logMessage, &std::cout, &logFile);

  }

  const std::string& LogsManager::getLogFilePath() const {
    return logFilePath;
  }

  const std::string& LogsManager::getLuaLogFilePath() const {
    return luaLogFilePath;
  }

  void LogsManager::showErrorPopup(const std::string& message) {
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, Constants::ERROR_POPUP_TITLE, message.c_str(), nullptr);
  }

  void LogsManager::showWarningPopup(const std::string& message) {
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_WARNING, Constants::WARNING_POPUP_TITLE, message.c_str(), nullptr);
  }

  void LogsManager::printConsoleOnly(const std::string& message) {
    std::string timestamp = getCurrentTimestamp();
    std::string sanitizedMessage = sanitizePath(message);
    std::string logMessage = Constants::LOG_CONSOLE + timestamp + " - " + sanitizedMessage + "\n";
    std::cout << logMessage << std::endl;
  }

  void LogsManager::flushLogs() {
    std::lock_guard<std::mutex> lock(outputMutex);
    if (logFile.is_open()) logFile.flush();
    if (luaLogFile.is_open()) luaLogFile.flush();
  }

  std::string LogsManager::getCurrentTimestamp() {
    std::time_t now = std::time(nullptr);
    std::tm timeStorage{};
#ifdef _WIN32
    localtime_s(&timeStorage, &now);
#else
    localtime_r(&now, &timeStorage);
#endif
    const std::tm* localTime = &timeStorage;

    std::ostringstream timestampStream;
    timestampStream << (localTime->tm_year + Constants::TIME_YEAR_OFFSET) << "-"
                    << (localTime->tm_mon + Constants::TIME_MONTH_OFFSET) << "-"
                    << localTime->tm_mday << " "
                    << localTime->tm_hour << ":"
                    << localTime->tm_min << ":"
                    << localTime->tm_sec;

    return timestampStream.str();
  }

  std::string LogsManager::sanitizePath(const std::string& path) {
    std::string sanitized = path;
    std::replace(sanitized.begin(), sanitized.end(), '\\', '/');
    return sanitized;
  }
}
