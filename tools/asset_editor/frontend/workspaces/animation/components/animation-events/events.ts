import type { Frame } from "../../clip.js";

export interface FrameEvent { name: string; value?: string }
export const maxEvents = 16;
export const namePattern = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;

export function validEvents(events?: FrameEvent[]) {
  return events === undefined || (Array.isArray(events) && events.length <= maxEvents &&
    events.every(e => e && typeof e.name === "string" && namePattern.test(e.name) &&
      (e.value === undefined || (typeof e.value === "string" && e.value.length <= 256 && !/[\r\n]/.test(e.value)))));
}

export function describe(events: FrameEvent[]) {
  return events.map(e => e.value ? e.name + " (" + e.value + ")" : e.name).join(" · ");
}

// Include the starting frame and any markers crossed between preview ticks.
export function eventPlayer(frames: Frame[], first: number, emit: (index: number, events: FrameEvent[]) => void) {
  let duration = 0;
  const markers = frames.flatMap(({ events, duration: ms }, index) => {
    const time = duration;
    duration += ms;
    return events?.length ? [{ index, time, events }] : [];
  });
  let previous = frames.slice(0, first).reduce((sum, f) => sum + f.duration, 0) - 1;
  return (elapsed: number, loop: boolean) => {
    if (!duration || elapsed <= previous) return;
    const last = loop ? Math.floor(elapsed / duration) : 0;
    // Avoid replaying a backlog after the tab has been suspended.
    for (let cycle = Math.max(last - 1, Math.floor(Math.max(previous, 0) / duration)); cycle <= last; cycle++) {
      for (const marker of markers) {
        const time = marker.time + cycle * duration;
        if (time > previous && time <= elapsed) emit(marker.index, marker.events);
      }
    }
    previous = elapsed;
  };
}
