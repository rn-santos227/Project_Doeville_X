import type { PlaytestAction, PlaytestStatus } from "../../shared/contracts.js";
import { getPlaytestStatus, runPlaytestAction } from "../services/studio-api.js";

interface PlaytestEvents {
  onStatus(status: PlaytestStatus): void;
  onError(error: unknown): void;
  onPendingChange(): void;
}

export function isActivePlaytest(status: PlaytestStatus) {
  return ["building", "starting", "running", "stopping"].includes(status.phase);
}

export function usePlaytest({ onStatus, onError, onPendingChange }: PlaytestEvents) {
  let status: PlaytestStatus | undefined;
  let pending = false;
  let timer: number | undefined;
  let generation = 0;

  function suspend() {
    window.clearTimeout(timer);
    return ++generation;
  }

  function publish(next: PlaytestStatus) {
    status = next;
    onStatus(next);
    window.clearTimeout(timer);
    if (isActivePlaytest(next)) timer = window.setTimeout(() => void refresh(), 700);
  }

  async function refresh() {
    const current = generation;
    try {
      const next = await getPlaytestStatus();
      if (current === generation) publish(next);
    } catch (error) {
      if (current !== generation) return;
      onError(error);
      if (status && isActivePlaytest(status)) timer = window.setTimeout(() => void refresh(), 1500);
    }
  }

  async function run(action: PlaytestAction, projectRevision: number) {
    if (pending) return;
    pending = true;
    const current = suspend();
    onPendingChange();
    try {
      const next = await runPlaytestAction(action, projectRevision);
      if (current === generation) publish(next);
    } catch (error) {
      if (current === generation) {
        onError(error);
        await refresh();
      }
    } finally {
      pending = false;
      onPendingChange();
    }
  }

  return { get status() { return status; }, get pending() { return pending; }, run, refresh, suspend };
}
