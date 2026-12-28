import { frameAt, type Frame } from "../../clip.js";

export const shortcuts = "1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ";

interface Clip { frames: Frame[]; loop: boolean }

export function createPlayer(clips: Clip[], initial: number) {
  const durations = clips.map(c => c.frames.reduce((sum, f) => sum + f.duration, 0));
  if (!clips[initial] || durations.some(d => !d)) throw new Error("Choose saved clips with frames.");
  let current = initial, elapsed = 0, playing = true;
  let base = initial;
  const held: number[] = [];

  function switchTo(index: number, match: boolean) {
    if (index === current || !clips[index]) return;
    const sync = match && clips[current]!.loop && clips[index]!.loop;
    elapsed = sync ? elapsed / durations[current]! * durations[index]! : 0;
    current = index;
    playing = true;
  }
  function choose(index: number, match: boolean) {
    held.length = 0;
    switchTo(index, match);
    base = current;
  }
  return {
    get index() { return current; },
    get playing() { return playing; },
    get frame() {
      const clip = clips[current]!;
      const i = frameAt(clip.frames, elapsed, clip.loop);
      return i < 0 ? clip.frames.length - 1 : i;
    },
    tick(ms: number) {
      if (!playing) return;
      elapsed += ms;
      const duration = durations[current]!;
      if (clips[current]!.loop) elapsed %= duration;
      else if (elapsed >= duration) { elapsed = duration; playing = false; }
    },
    toggle() {
      if (elapsed >= durations[current]!) elapsed = 0;
      playing = !playing;
    },
    restart() { elapsed = 0; playing = true; },
    choose,
    press(index: number, match: boolean) {
      if (!clips[index] || held.includes(index)) return;
      held.push(index);
      switchTo(index, match);
    },
    release(index: number, match: boolean) {
      const pos = held.indexOf(index);
      if (pos < 0) return;
      held.splice(pos, 1);
      switchTo(held.at(-1) ?? base, match);
    },
    releaseAll(match: boolean) { choose(base, match); }
  };
}
