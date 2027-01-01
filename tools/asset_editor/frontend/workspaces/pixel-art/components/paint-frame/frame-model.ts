import { cloneArtwork, cropArtwork, type Artwork, type Box } from "../../paint-model.js";

function checkBounds(sheet: Artwork, box: Box) {
  const { x, y, width, height } = box;
  if (![x, y, width, height].every(Number.isSafeInteger) || x < 0 || y < 0 || width < 1 || height < 1 ||
      x + width > sheet.width || y + height > sheet.height) throw new Error("Frame outside the source sheet.");
}

export function extractFrame(sheet: Artwork, box: Box) {
  checkBounds(sheet, box);
  const frame = cropArtwork(sheet, box);
  delete frame.origin;
  return frame;
}

export function mergeFrame(sheet: Artwork, frame: Artwork, box: Box) {
  const result = cloneArtwork(sheet);
  writeFrame(result, frame, box);
  return result;
}

export function writeFrame(sheet: Artwork, frame: Artwork, box: Box) {
  checkBounds(sheet, box);
  if (frame.width !== box.width || frame.height !== box.height || frame.layers.length !== sheet.layers.length) {
    throw new Error("Keep the original dimensions and layers when editing a frame.");
  }
  for (const layer of sheet.layers) {
    const edited = frame.layers.find(item => item.id === layer.id);
    if (!edited) throw new Error("The sheet layers changed. Reopen the frame.");
    if (layer.locked || layer.group?.locked || layer.group?.hidden) continue;
    const stride = frame.width * 4;
    for (let row = 0; row < frame.height; row++) {
      const offset = ((box.y + row) * sheet.width + box.x) * 4;
      layer.pixels.set(edited.pixels.subarray(row * stride, (row + 1) * stride), offset);
    }
  }
}
