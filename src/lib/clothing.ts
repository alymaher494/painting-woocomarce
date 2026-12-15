// ---------------------------------------------------------------------------
// Clothing / variable-product helpers.
//
// WooCommerce already stores the clothing options as product attributes and
// variations (colour, size, finishing). The storefront only needs to render
// those options and resolve the selected combination to the matching
// variation so the correct WooCommerce price and variation_id reach the cart.
// Nothing here is hardcoded to one product: hoodies, sweatshirts and T-shirts
// all use the same attributes.
// ---------------------------------------------------------------------------

export interface WooAttribute {
  name: string;
  label: string;
  options: string[];
}

export interface WooVariationAttribute {
  name: string;
  value: string;
}

export interface WooVariation {
  databaseId: number;
  /** Gross unit price parsed from the WooCommerce price string. */
  price: number;
  regularPrice?: number;
  stockStatus: string;
  image?: string;
  attributes: WooVariationAttribute[];
}

/** Neutral shirt silhouette shown while the client has not uploaded a photo. */
export const PRODUCT_IMAGE_FALLBACK =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
      '<rect width="400" height="400" fill="#f3f4f5"/>' +
      '<path d="M155 98h90l60 32-24 66-18-8v134H137V188l-18 8-24-66 60-32z" fill="#dfe1e3"/>' +
      '<path d="M155 98c0 24 20 40 45 40s45-16 45-40" fill="none" stroke="#f3f4f5" stroke-width="7"/>' +
      "</svg>"
  );

// Swatch colours for the clothing colours used in WooCommerce. A colour can
// also carry its own code in the attribute term, e.g. "Black (#111111)", which
// always wins over this map. Unknown names get a neutral swatch.
const COLOR_SWATCHES: Record<string, string> = {
  "warm taupe sand": "#b49b82",
  egret: "#f2eee4",
  drizzle: "#8a8f86",
  asphalt: "#4a4b4d",
  "navy blazer": "#2b3a55",
  "light grey melange": "#c9c9c6",
  black: "#1a1a1a",
  "white grey melange": "#e4e2dd",
  white: "#ffffff",
  schwarz: "#1a1a1a",
  "weiß": "#ffffff",
  weiss: "#ffffff",
  grau: "#9ca3af",
  dunkelgrau: "#4b5563",
  hellgrau: "#d1d5db",
  blau: "#2563eb",
  navy: "#1e293b",
  rot: "#dc2626",
  "grün": "#16a34a",
  gruen: "#16a34a",
  gelb: "#eab308",
  beige: "#e5d5c3",
  sand: "#d8c3a5",
  braun: "#8b5e3c",
  rosa: "#f9a8d4",
  pink: "#ec4899",
  lila: "#a855f7",
  orange: "#f97316",
};

const normalizeColorName = (value: string): string =>
  value.toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

const isLightColor = (hex: string): boolean => {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.82;
};

/** Resolves the swatch colour for a WooCommerce colour option. */
export function resolveSwatchColor(option: string): { hex: string; needsBorder: boolean } {
  const explicit = option.match(/#([0-9a-f]{3,8})\b/i);
  const hex = explicit ? `#${explicit[1]}` : COLOR_SWATCHES[normalizeColorName(option)] || "#d7d9db";
  return { hex, needsBorder: isLightColor(hex) };
}

/** "Black (#111111)" -> "Black" for the visible label. */
export function swatchLabel(option: string): string {
  return option.replace(/\s*\(#([0-9a-f]{3,8})\)\s*$/i, "").trim();
}

/**
 * Parses a WooCommerce price string ("$28.00", "28,00 €", "1.234,56 €") into a
 * number. WooCommerce prices are gross prices in this shop, so the value is
 * used as the gross unit price.
 */
export function parseWooPrice(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value !== "string") return 0;
  let text = value.replace(/[^\d.,-]/g, "").trim();
  if (!text) return 0;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    text = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma > -1) {
    text = text.replace(",", ".");
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Finds the variation that matches every selected attribute. Returns undefined
 * while the selection is incomplete or the combination does not exist.
 */
export function findVariation(
  variations: WooVariation[],
  selection: Record<string, string>
): WooVariation | undefined {
  const entries = Object.entries(selection).filter(([, value]) => !!value);
  if (!entries.length) return undefined;
  return variations.find(
    (variation) =>
      variation.attributes.length === entries.length &&
      entries.every(([name, value]) =>
        variation.attributes.some((attribute) => attribute.name === name && attribute.value === value)
      )
  );
}

/** Cheapest gross unit price among the variations that contain an option. */
export function getOptionUnitPrice(
  variations: WooVariation[],
  attributeName: string,
  option: string
): number | undefined {
  const prices = variations
    .filter((variation) =>
      variation.attributes.some((attribute) => attribute.name === attributeName && attribute.value === option)
    )
    .map((variation) => variation.price)
    .filter((price) => price > 0);
  return prices.length ? Math.min(...prices) : undefined;
}

export const formatEuro = (value: number): string =>
  `${value.toFixed(2).replace(".", ",")} €`;
