#include "NetworkService.h"
#include "HttpHeader.h"

#include <chrono>
#include <string>
#include <thread>
#include <utility>
#include <stdexcept>
#include "utilities/exception/CrashReporter.h"

#include "libraries/constants/NetworkConstants.h"
#include "libraries/constants/NumericConstants.h"

namespace Project::Services {
  using Project::Utilities::LogsManager;

  namespace Constants = Project::Libraries::Constants;
  NetworkService::NetworkService(LogsManager& logs, const std::string& envPath)
    : logsManager(logs), envLoader(logsManager, envPath) {
    envLoader.loadEnv();
    worker = std::thread(&NetworkService::work, this);
  }

  NetworkService::~NetworkService() {
    { std::lock_guard<std::mutex> lock(jobMutex); stopping = true; }
    jobCv.notify_all();
    if (worker.joinable()) worker.join();
    if (failure) Project::Utilities::CrashReporter::reportException(failure);
  }

  void NetworkService::enqueue(std::function<void()> job) {
    {
      std::lock_guard<std::mutex> lock(jobMutex);
      if (stopping) throw std::runtime_error("Network service is stopping");
      jobs.push(std::move(job));
    }
    jobCv.notify_one();
  }

  void NetworkService::work() {
    while (true) {
      std::function<void()> job;
      {
        std::unique_lock<std::mutex> lock(jobMutex);
        jobCv.wait(lock, [this] { return stopping || !jobs.empty(); });
        if (stopping && jobs.empty()) return;
        job = std::move(jobs.front()); jobs.pop();
      }
      try { job(); }
      catch (...) { std::lock_guard<std::mutex> lock(jobMutex); if (!failure) failure = std::current_exception(); }
    }
  }

  bool NetworkService::connect(const std::string& endpoint, NetworkProtocol protocol, const std::string& tokenKey) {
    logsManager.logMessage("Connecting to " + endpoint);
    if (!tokenKey.empty()) {
      auto token = getToken(tokenKey);
      if (token.empty())
        logsManager.logWarning("Auth token missing for key: " + tokenKey);
      else
        logsManager.logMessage("Auth token loaded for key: " + tokenKey);
    }

    { std::lock_guard<std::mutex> lock(responseMutex); connections.push_back({protocol, endpoint}); }
    switch (protocol) {
      case NetworkProtocol::HTTP:
        logsManager.logMessage("Using HTTP protocol");
        break;
      
      case NetworkProtocol::WebSocket:
        logsManager.logMessage("Performing WebSocket handshake");
        enqueue([this, endpoint]() {
          std::this_thread::sleep_for(std::chrono::milliseconds(Constants::INT_TEN));
          Payload msg(endpoint.begin(), endpoint.end());
          std::lock_guard<std::mutex> lock(responseMutex);
          inbound.push(std::move(msg));
        });
        break;
      
      case NetworkProtocol::P2P:
        logsManager.logMessage("Registered P2P peer: " + endpoint);
        break;
    }
    return true;
  }

  void NetworkService::broadcast(const Payload& data) {
    std::lock_guard<std::mutex> lock(responseMutex);
    for (const auto& conn : connections) {
      (void)conn;
      inbound.push(data);
    }
  }

  void NetworkService::send(const Payload& data) { std::lock_guard<std::mutex> lock(responseMutex); inbound.push(data); }

  std::size_t NetworkService::onPayload(MessageHandler handler) {
    std::lock_guard<std::mutex> lock(responseMutex);
    const auto subscription = nextSubscription++;
    messageHandlers.emplace(subscription, std::move(handler));
    return subscription;
  }

  void NetworkService::removePayloadHandler(std::size_t subscription) {
    std::lock_guard<std::mutex> lock(responseMutex);
    messageHandlers.erase(subscription);
  }

  void NetworkService::asyncGet(const std::string& endpoint, ResponseHandler handler, const std::vector<std::pair<std::string, std::string>>& headers, const std::string& tokenKey) {
    enqueue([this, endpoint, handler = std::move(handler), tokenKey, headers]() {
      logsManager.logMessage(std::string(Constants::GET_METHOD) + " " + endpoint);
      auto header = constructHeader(headers, tokenKey);
      header.build();
      Payload payload(endpoint.begin(), endpoint.end());
      std::lock_guard<std::mutex> lock(responseMutex);
      responses.push({handler, std::move(payload)});
    });
  }

  void NetworkService::asyncPost(const std::string& endpoint, const Payload& payload, ResponseHandler handler, const std::vector<std::pair<std::string, std::string>>& headers, const std::string& tokenKey) {
    enqueue([this, endpoint, payload, handler = std::move(handler), tokenKey, headers]() mutable {
      logsManager.logMessage(std::string(Constants::POST_METHOD) + " " + endpoint);
      auto header = constructHeader(headers, tokenKey);
      header.build();
      Payload reply = payload;
      std::lock_guard<std::mutex> lock(responseMutex);
      responses.push({handler, std::move(reply)});
    });
  }

  HttpHeader NetworkService::constructHeader(const std::vector<std::pair<std::string, std::string>>& headers, const std::string& tokenKey) {
    HttpHeader header;
    for (const auto& kv : headers) header.add(kv.first, kv.second);
    if (!tokenKey.empty()) {
    auto token = getToken(tokenKey);
    if (!token.empty()) {
      header.add(Constants::HEADER_AUTH, std::string(Constants::HEADER_BEARER) + token);
      logsManager.logMessage("Using token for header: " + tokenKey);
    } else {
      logsManager.logWarning("Auth token missing for key: " + tokenKey);
    }
    }
    return header;
  }

  void NetworkService::poll() {
    if (std::this_thread::get_id() != ownerThread) throw std::runtime_error("Network callbacks must be polled on the engine thread");
    std::exception_ptr error;
    { std::lock_guard<std::mutex> lock(jobMutex); error = std::exchange(failure, nullptr); }
    if (error) std::rethrow_exception(error);
    std::queue<Payload> messages;
    std::queue<PendingResponse> replies;
    std::vector<MessageHandler> handlers;
    {
      std::lock_guard<std::mutex> lock(responseMutex);
      messages.swap(inbound); replies.swap(responses);
      for (const auto& item : messageHandlers) handlers.push_back(item.second);
    }
    // Callbacks may reenter the service; no service mutex is held here.
    while (!messages.empty()) {
      auto message = std::move(messages.front()); messages.pop();
      for (auto& handler : handlers) if (handler) handler(message);
    }
    while (!replies.empty()) {
      auto reply = std::move(replies.front()); replies.pop();
      if (reply.handler) reply.handler(reply.payload);
    }
  }

  void NetworkService::cacheToken(const std::string& key, const std::string& token) {
    std::lock_guard<std::mutex> lock(tokenMutex);
    tokenCache[key] = token;
  }

  std::string NetworkService::getToken(const std::string& key) {
    std::lock_guard<std::mutex> lock(tokenMutex);
    auto it = tokenCache.find(key);
    if (it != tokenCache.end()) return it->second;

    auto token = envLoader.getValue(key, Constants::EMPTY_STRING);
    if (!token.empty()) tokenCache[key] = token;
    return token;
  }
}
