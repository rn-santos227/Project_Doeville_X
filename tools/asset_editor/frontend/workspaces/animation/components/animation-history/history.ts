// Serialized snapshots isolate mutable keys, curves and layer arrays.
export class AnimationHistory {
  private entries: string[] = [];
  private cursor = -1;
  private group?: string;

  get canUndo() { return this.cursor > 0; }
  get canRedo() { return this.cursor + 1 < this.entries.length; }

  reset(initial?: string) {
    this.entries = initial === undefined ? [] : [initial];
    this.cursor = this.entries.length - 1;
    this.finishGroup();
  }

  finishGroup() { this.group = undefined; }

  // Scrubbing changes the selection restored with an edit, not the redo branch.
  navigate(text: string) {
    this.finishGroup();
    if (this.cursor >= 0) this.entries[this.cursor] = text;
  }

  record(text: string, group?: string) {
    if (text === this.entries[this.cursor]) return;
    if (group && group === this.group) {
      this.entries[this.cursor] = text;
    } else {
      this.entries.splice(this.cursor + 1, Infinity, text);
      this.cursor++;
    }
    this.group = group;
    let bytes = this.entries.reduce((sum, item) => sum + item.length * 2, 0);
    while (this.cursor > 1 && (this.cursor > 40 || bytes > 32 * 1024 * 1024)) {
      bytes -= this.entries.shift()!.length * 2;
      this.cursor--;
    }
  }

  step(direction: -1 | 1) {
    this.finishGroup();
    if (direction < 0 ? !this.canUndo : !this.canRedo) return;
    this.cursor += direction;
    return this.entries[this.cursor];
  }
}
