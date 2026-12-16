#include "NetworkWatcher.h"
namespace Project::Watchers {
  NetworkWatcher::NetworkWatcher(Project::Services::NetworkService& service, Project::Utilities::LogsManager& logs)
    : logsManager(logs), networkService(service) {}
  NetworkWatcher::~NetworkWatcher() = default;
  void NetworkWatcher::subscribe() { ++subscriberCount; }
  void NetworkWatcher::unsubscribe() { if (subscriberCount > 0) --subscriberCount; }
  void NetworkWatcher::poll() { if (subscriberCount > 0) networkService.poll(); }
}
