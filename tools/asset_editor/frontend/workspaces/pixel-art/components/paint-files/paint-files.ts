import { checkSize, currentLayer, newArtwork } from "../../paint-model.js";
import type { Artwork, Box } from "../../paint-model.js";
export function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
export async function artworkFromPNG(blob: Blob, name: string): Promise<Artwork> {
    if (blob.size > 32 * 1024 * 1024) throw new Error("Choose a PNG smaller than 32 MiB.");
    const header = new DataView(await blob.slice(0, 24).arrayBuffer());
    if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a || header.getUint32(12) !== 0x49484452) throw new Error("Choose a valid PNG image or a .dxpaint artwork file.");
    checkSize(header.getUint32(16), header.getUint32(20));
    const image = await createImageBitmap(blob);
    try {
      checkSize(image.width, image.height);
      const next = newArtwork(image.width, image.height, name.slice(0, 100));
      const source = document.createElement("canvas"); source.width = image.width; source.height = image.height;
      const sourceContext = source.getContext("2d")!;
      sourceContext.drawImage(image, 0, 0);
      currentLayer(next).pixels.set(sourceContext.getImageData(0, 0, image.width, image.height).data);
      return next;
    } finally { image.close(); }
  }

export function downloadCanvasPNG(canvas: HTMLCanvasElement, area: Box, name: string, onError: (error: unknown) => void) {
  const output = document.createElement("canvas"); output.width = area.width; output.height = area.height;
  output.getContext("2d")!.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height);
  output.toBlob(blob => { if (blob) download(blob, name); else onError(new Error("PNG export failed.")); }, "image/png");
}
export function canvasPNG(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed.")), "image/png"));
}
