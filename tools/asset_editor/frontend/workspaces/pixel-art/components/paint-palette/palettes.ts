export interface Palette { name: string; colors: string[] }
export interface PaletteLibrary { version: 1; palettes: Palette[] }
export interface PaletteResponse { library: PaletteLibrary; token: string }
export const maxColors = 256;

export function validatePalette(p: Palette): Palette {
  if (!p || typeof p.name !== "string" || !p.name.trim() || p.name.length > 64 || /[\x00-\x1f]/.test(p.name))
    throw new Error("Enter a palette name of up to 64 characters.");
  if (!Array.isArray(p.colors) || !p.colors.length || p.colors.length > maxColors ||
      !p.colors.every(c => typeof c === "string" && /^#[a-f\d]{6}$/i.test(c)))
    throw new Error("Use 1–256 colors in #RRGGBB format.");
  return { name: p.name.trim(), colors: p.colors.map(c => c.toLowerCase()) };
}

export function validateLibrary(data: PaletteLibrary): PaletteLibrary {
  if (data?.version !== 1 || !Array.isArray(data.palettes) || data.palettes.length > 128)
    throw new Error("Invalid palette library or more than 128 palettes.");
  const palettes = data.palettes.map(validatePalette);
  if (new Set(palettes.map(p => p.name.toLowerCase())).size !== palettes.length)
    throw new Error("Choose a unique palette name.");
  return { version: 1, palettes };
}
