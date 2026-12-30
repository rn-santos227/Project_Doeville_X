export function referenceScale(percent: number) {
  return Math.max(0.01, Math.min(3200, Number.isFinite(percent) ? percent : 100));
}

export function referencePlacement(width: number, height: number, imageWidth: number, imageHeight: number, fit: boolean) {
  const ratio = fit ? Math.min(32, width / imageWidth, height / imageHeight) : 1;
  return {
    scale: Math.round(ratio * 10000) / 100,
    x: fit ? Math.round((width - imageWidth * ratio) / 2) : 0,
    y: fit ? Math.round((height - imageHeight * ratio) / 2) : 0
  };
}
