import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { checkTexture, type AnimationDocument } from "../../document.js";
import { describe } from "../animation-events/events.js";
import { paintPose } from "../animation-stage/paint-pose.js";
import { baseLayer, composite } from "../animation-timeline/model.js";
import { createPlayer, shortcuts } from "./player.js";

export function mountStatePreview(trigger: HTMLButtonElement) {
  const modal = createModal({ id: "animation-states", title: "State preview",
    description: "Saved clips only. Press a shortcut or use ← → to switch. Space pauses playback. Esc closes.",
    content: document.querySelector<HTMLTemplateElement>("#anim-states-template")! });
  const dialog = modal.element;
  const canvas = dialog.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const name = dialog.querySelector<HTMLElement>("[data-name]")!;
  const counter = dialog.querySelector<HTMLElement>("[data-frame]")!;
  const events = dialog.querySelector<HTMLElement>("[data-events]")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  const list = dialog.querySelector<HTMLElement>(".state-list")!;
  const button = (action: string) => dialog.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!;
  const play = button("play"), hold = button("hold"), sync = button("sync");
  for (const b of dialog.querySelectorAll<HTMLButtonElement>("button[data-action][data-icon]")) {
    b.prepend(createIcon(b.dataset.icon!));
  }
  let cleanup = () => {};
  dialog.addEventListener("close", () => cleanup());

  function open(clips: AnimationDocument[], selected: string, image: HTMLImageElement, asset: string) {
    for (const clip of clips) checkTexture(clip, asset, image.naturalWidth, image.naturalHeight);
    const layers = clips.map(c => c.layers ?? [baseLayer(c.frames)]);
    const player = createPlayer(clips, Math.max(0, clips.findIndex(c => c.name === selected)));
    let lastClip = -1, lastFrame = -1, lastPlaying: boolean | undefined;
    let raf = 0, last = performance.now();
    const match = () => sync.ariaPressed === "true";
    const buttons = clips.map((clip, i) => {
      const control = createButton({ size: "small" });
      if (shortcuts[i]) {
        const key = document.createElement("kbd");
        key.textContent = shortcuts[i]!;
        control.append(key);
        control.setAttribute("aria-keyshortcuts", key.textContent);
      }
      control.append(clip.name);
      control.onclick = () => choose(i);
      return control;
    });
    list.replaceChildren(...buttons);
    function render() {
      const index = player.index, frame = player.frame;
      const clip = clips[index]!;
      if (lastPlaying !== player.playing) {
        lastPlaying = player.playing;
        play.replaceChildren(createIcon(player.playing ? "pause" : "play"), player.playing ? "Pause" : "Play");
      }
      if (index === lastClip && frame === lastFrame) return;
      if (index !== lastClip) {
        status.textContent = lastClip < 0 ? "Starting clip · " + clip.name : clips[lastClip]!.name + " → " + clip.name;
        name.textContent = clip.name;
        buttons.forEach((b, i) => b.ariaPressed = String(index === i));
        if (list.scrollHeight > list.clientHeight) buttons[index]!.scrollIntoView({ block: "nearest" });
        lastClip = index;
      }
      lastFrame = frame;
      counter.textContent = (frame + 1) + " / " + clip.frames.length + (clip.loop ? " · Loop" : " · Once");
      events.textContent = describe(clip.frames[frame]!.events ?? []);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const pose of composite(layers[index]!, frame)) {
        paintPose(ctx, image, pose, 0, 0, canvas.width, canvas.height);
      }
    }
    function tick(now: number) {
      if (!dialog.open) return;
      if (player.playing) {
        player.tick(Math.max(0, now - last));
        render();
      }
      last = now;
      raf = requestAnimationFrame(tick);
    }
    function choose(index: number) {
      player.choose((index + clips.length) % clips.length, match());
      render();
    }
    button("previous").onclick = () => choose(player.index - 1);
    button("next").onclick = () => choose(player.index + 1);
    button("restart").onclick = () => { player.restart(); render(); };
    play.onclick = () => { player.toggle(); render(); };
    hold.onclick = () => {
      player.releaseAll(match());
      hold.ariaPressed = String(hold.ariaPressed !== "true");
      render();
      status.textContent = hold.ariaPressed === "true" ? "Release shortcut keys to return to " + clips[player.index]!.name : "Tap a shortcut to stay on a clip.";
    };
    sync.onclick = () => { sync.ariaPressed = String(!match()); };
    function keyIndex(e: KeyboardEvent) {
      if (/^Digit[0-9]$/.test(e.code)) return shortcuts.indexOf(e.code.slice(-1));
      return e.key.length === 1 ? shortcuts.indexOf(e.key.toUpperCase()) : -1;
    }
    dialog.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const i = keyIndex(e);
      if (!buttons[i] && !["ArrowLeft", "ArrowRight", " "].includes(e.key)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.key === " ") play.click();
      else if (e.key === "ArrowLeft") choose(player.index - 1);
      else if (e.key === "ArrowRight") choose(player.index + 1);
      else if (hold.ariaPressed === "true") { player.press(i, match()); render(); }
      else choose(i);
    };
    dialog.onkeyup = e => { player.release(keyIndex(e), match()); render(); };
    function blur() { player.releaseAll(match()); render(); }
    window.addEventListener("blur", blur);
    cleanup = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("blur", blur);
      dialog.onkeydown = dialog.onkeyup = null;
      for (const control of dialog.querySelectorAll<HTMLButtonElement>("[data-action]")) control.onclick = null;
      list.replaceChildren();
      cleanup = () => {};
    };
    list.scrollTop = 0;
    modal.open(trigger);
    render();
    raf = requestAnimationFrame(tick);
  }
  return { open, close: modal.close };
}
