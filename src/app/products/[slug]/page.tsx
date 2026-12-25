"use client";

import React, { use, useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Upload, HelpCircle, FileText, ShoppingCart, ShieldAlert, Shirt } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { getWooProductBySlug, getProductGalleryImages, getProductVariations } from "@/lib/api";
import { toPlainText } from "@/lib/text";
import {
  PRODUCT_IMAGE_FALLBACK,
  findVariation,
  formatEuro,
  getOptionUnitPrice,
  parseWooPrice,
  resolveSwatchColor,
  swatchLabel,
  type WooAttribute,
  type WooVariation,
} from "@/lib/clothing";

type SectionKey = "dimensions" | "materials" | "quantity" | "services" | "shipping" | "upload";
type SectionVisibility = "auto" | "show" | "hide";

interface ProductInfo {
  name: string;
  description?: string;
  category: string;
  image: string;
  thumbnails: string[];
  databaseId?: number;
  /** WooCommerce product type, e.g. SIMPLE or VARIABLE. */
  productType?: string;
  /** Variation attributes (colour, size, finishing) of a variable product. */
  attributes?: WooAttribute[];
  baseCm2Price: number; // Price per square cm
  materials: { name: string; desc: string; extraFactor: number }[];
  baseSetupFee: number;
  isPresetOnly?: boolean;
  isFixedDesign?: boolean;
  presets?: { label: string; desc: string; w: number; h: number; price: number; tierPrices?: Record<number, number> }[];
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  minNetPrice?: number;
  hasGrommetsOption?: boolean;
  isRestrictedQuantities?: boolean;
  allowedQuantities?: number[];
  hideStaffelpreise?: boolean; // Type 1 and Type 2 choice
  minQuantity?: number;
  maxQuantity?: number;
  specifications?: string[];
  serviceBadges?: { title: string; desc: string }[];
  priceTiers?: { min: number; max: number; discount: number }[];
  sectionVisibility?: Partial<Record<SectionKey, SectionVisibility>>;
}

// ---------------------------------------------------------------------------
// Quantity tiers (Staffelpreise), materials and size presets parsing.
// All accept either JSON or a plain one-line-per-row format, so the client can
// edit them in ACF without touching JSON:
//   priceTiers:    "10-19 | 5"   (from-to | percent discount)
//   materials:     "Vinyl Matt | Matte finish | 1.15"   (name | desc | factor)
//   presets:       "A8 (5,2 x 7,4 cm) | Mini | 5.2 | 7.4 | 10 | 10:10, 50:15"
//                  (name | desc | width | height | price | qty:total prices)
// When any of them is empty the hardcoded fallback in PRODUCT_DATA is used, so
// nothing changes on products the client has not configured yet.
// ---------------------------------------------------------------------------
type PriceTier = { min: number; max: number; discount: number };

const LEGACY_TIER_DISCOUNT = (qty: number): number => {
  if (qty >= 500) return 0.45;
  if (qty >= 250) return 0.62;
  if (qty >= 100) return 0.85;
  if (qty >= 50) return 0.95;
  return 1.0;
};

const splitRows = (value: unknown): any[] => {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // not JSON, fall through to the line format
    }
  }
  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split("|").map((part) => part.trim()));
};

const parsePriceTiers = (value: unknown): PriceTier[] | undefined => {
  const tiers = splitRows(value)
    .map((row) => {
      if (Array.isArray(row)) {
        const nums = String(row[0] || "").match(/\d+/g) || [];
        return {
          min: parseInt(nums[0] || "0", 10),
          max: nums[1] ? parseInt(nums[1], 10) : 999999,
          discount: parseFloat(String(row[1] || "0").replace(",", ".").replace(/[^\d.]/g, "")) || 0,
        };
      }
      const min = Number(row.min ?? row.from ?? 0);
      const max = Number(row.max ?? row.to ?? 0) || 999999;
      const discount = Number(row.discount ?? row.percent ?? row.rabatt ?? 0);
      return { min, max, discount };
    })
    .filter((t) => Number.isFinite(t.min) && t.min > 0)
    .sort((a, b) => a.min - b.min);
  return tiers.length ? tiers : undefined;
};

const tierDiscountFactor = (qty: number, tiers?: PriceTier[]): number => {
  if (!tiers || !tiers.length) return LEGACY_TIER_DISCOUNT(qty);
  if (qty < tiers[0].min) return 1.0; // below the first tier: no discount
  let chosen = tiers[0];
  for (const tier of tiers) if (qty >= tier.min) chosen = tier;
  const percent = Math.max(0, Math.min(100, chosen.discount));
  return 1 - percent / 100;
};

const tierRowQuantities = (tiers?: PriceTier[], minQuantity?: number): number[] => {
  if (!tiers || !tiers.length) return [50, 100, 250, 500];
  const rows = tiers.map((tier) => tier.min);
  const lowest = minQuantity && minQuantity > 0 ? minQuantity : 1;
  if (lowest < rows[0]) rows.unshift(lowest);
  return rows;
};

const parseMaterials = (value: unknown): ProductInfo["materials"] | undefined => {
  const materials = splitRows(value)
    .map((row) => {
      if (Array.isArray(row)) {
        return {
          name: String(row[0] || "").trim(),
          desc: String(row[1] || "").trim(),
          extraFactor: parseFloat(String(row[2] || "1").replace(",", ".")) || 1,
        };
      }
      return {
        name: String(row.name ?? row.label ?? "").trim(),
        desc: String(row.desc ?? row.description ?? "").trim(),
        extraFactor: Number(row.extraFactor ?? row.factor ?? 1) || 1,
      };
    })
    .filter((material) => material.name);
  return materials.length ? materials : undefined;
};

type ProductPreset = NonNullable<ProductInfo["presets"]>[number];

const parsePresetTierPrices = (value: unknown): Record<number, number> | undefined => {
  if (value === null || value === undefined || value === "") return undefined;

  if (typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([qty, price]) => [
        parseInt(qty, 10),
        Number(String(price).replace(",", ".")),
      ] as const)
      .filter(([qty, price]) => qty > 0 && Number.isFinite(price) && price >= 0);
    return entries.length
      ? entries.reduce<Record<number, number>>((acc, [qty, price]) => {
          acc[qty] = price;
          return acc;
        }, {})
      : undefined;
  }

  // "10:10, 50:15" or "10=10; 50=15". A comma is only treated as a separator
  // when it is followed by another "quantity:price" pair, so German decimals
  // such as "10:10,50, 50=15,00" still parse correctly.
  const text = String(value).trim();
  if (!text) return undefined;
  const parts = text.includes(";")
    ? text.split(";")
    : text.split(/,(?=\s*\d+\s*[:=])/);

  const entries = parts
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [qtyRaw, priceRaw] = pair.split(/[:=]/);
      return [
        parseInt(String(qtyRaw).replace(/[^\d]/g, ""), 10),
        parseFloat(String(priceRaw ?? "").replace(",", ".").replace(/[^\d.]/g, "")),
      ] as const;
    })
    .filter(([qty, price]) => qty > 0 && Number.isFinite(price) && price >= 0);

  return entries.length
    ? entries.reduce<Record<number, number>>((acc, [qty, price]) => {
        acc[qty] = price;
        return acc;
      }, {})
    : undefined;
};

const parsePresets = (value: unknown): ProductInfo["presets"] | undefined => {
  const toNumber = (raw: unknown): number =>
    parseFloat(String(raw ?? "").replace(",", ".").replace(/[^\d.]/g, ""));

  const presets: ProductPreset[] = splitRows(value)
    .map((row) => {
      if (Array.isArray(row)) {
        // name | description | width | height | price | tier prices
        const price = toNumber(row[4]);
        return {
          label: String(row[0] || "").trim(),
          desc: String(row[1] || "").trim(),
          w: toNumber(row[2]),
          h: toNumber(row[3]),
          price: Number.isFinite(price) ? price : 0,
          tierPrices: parsePresetTierPrices(row[5]),
        };
      }
      return {
        label: String(row.label ?? row.name ?? "").trim(),
        desc: String(row.desc ?? row.description ?? "").trim(),
        w: Number(row.w ?? row.width ?? 0),
        h: Number(row.h ?? row.height ?? 0),
        price: Number(row.price ?? 0) || 0,
        tierPrices: parsePresetTierPrices(row.tierPrices ?? row.tiers ?? row.tier),
      };
    })
    .filter((preset) => preset.label && preset.w > 0 && preset.h > 0);

  return presets.length ? presets : undefined;
};

// German defaults for the three service badges under the configurator. The
// client can override them per product with the serviceBadges ACF field.
const DEFAULT_SERVICE_BADGES: { title: string; desc: string }[] = [
  {
    title: "Kostenlose Datenprüfung",
    desc: "Unsere Experten prüfen jede Datei manuell auf perfekte Druckergebnisse vor der Produktion.",
  },
  {
    title: "Umweltfreundlich",
    desc: "Lösungsmittelfreie Farben und nachhaltig beschaffte Folien für alle Produkte.",
  },
  {
    title: "CNC-Präzision",
    desc: "Modernste Laserschnitt-Technik für filigrane Formen und scharfe Kanten.",
  },
];

const parseServiceBadges = (value: unknown): ProductInfo["serviceBadges"] | undefined => {
  const badges = splitRows(value)
    .map((row) => {
      if (Array.isArray(row)) {
        return { title: String(row[0] || "").trim(), desc: String(row[1] || "").trim() };
      }
      return {
        title: String(row.title ?? row.label ?? row.name ?? "").trim(),
        desc: String(row.desc ?? row.description ?? row.text ?? "").trim(),
      };
    })
    .filter((badge) => badge.title);
  return badges.length ? badges : undefined;
};

const PRODUCT_DATA: Record<string, ProductInfo> = {
  "fertige-aufkleber": {
    name: "Fertige Aufkleber (Pizza Design)",
    category: "Fertige Aufkleber",
    image: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0,
    baseSetupFee: 0,
    isPresetOnly: true,
    isFixedDesign: true, // No file upload required
    minQuantity: 1,
    maxQuantity: 10,
    hideStaffelpreise: true,
    specifications: [
      "Fertig gedruckte Aufkleber auf Premium-Haftpapier",
      "Wetterfest & UV-geschützt (bei Outdoor-Vinyl)",
      "Konturgenau vorgestanzt für einfaches Abziehen",
      "Sofort einsatzbereit für Ihr Business"
    ],
    presets: [
      { label: "Ø 10 cm", desc: "Kleine Ausführung", w: 10, h: 10, price: 5.00 },
      { label: "Ø 20 cm", desc: "Mittlere Ausführung", w: 20, h: 20, price: 10.00 },
      { label: "Ø 30 cm", desc: "Große Ausführung", w: 30, h: 30, price: 18.00 }
    ],
    materials: [
      { name: "Premium Haftpapier Weiß", desc: "Eco-friendly, vibrant prints", extraFactor: 1.0 },
      { name: "Outdoor Vinyl Wetterfest", desc: "UV and rain protected coating", extraFactor: 1.25 }
    ]
  },
  "aufkleber": {
    name: "Outdoor Aufkleber (Freie Größe)",
    category: "Aufkleber",
    image: "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.0035, // Matches 100x100cm (10,000cm2) * 0.0035 = 35.00 € Netto
    baseSetupFee: 0.00, // Removed setup fee to make 100x100 Netto exactly 35.00 €
    minWidth: 10,
    minHeight: 10,
    maxWidth: 150,
    maxHeight: 400,
    minNetPrice: 15.00, // Forces min cost of 15€ Netto
    hideStaffelpreise: true, // Hides bulk quantity table, allows 1, 2, 3...
    minQuantity: 1,
    materials: [
      { name: "PVC Premium Vinyl Weißmatt", desc: "Very durable outdoor quality", extraFactor: 1.0 },
      { name: "PVC Premium Vinyl Hochglanz", desc: "Glossy finish for extra colors", extraFactor: 1.15 }
    ]
  },
  "poster": {
    name: "Premium B2B Werbeposter",
    category: "Poster",
    image: "https://images.unsplash.com/photo-1579783902614-a3fb3927b6a5?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1579783902614-a3fb3927b6a5?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.0025,
    baseSetupFee: 8.00,
    hasGrommetsOption: true, // Allows border grommets
    isPresetOnly: true, // Hides manual size input drawer
    hideStaffelpreise: true, // Hides bulk quantity table, allows 1, 2, 3...
    minQuantity: 1,
    isFixedDesign: true, // No file upload required
    specifications: [
      "Hochwertiger Qualitätsdruck auf robustem Papier",
      "Brillante Farbwiedergabe & UV-Beständigkeit",
      "Gebrauchsfertig geliefert – ideal für Innenräume",
      "Vorgefertigte Abmessungen für schnelles Aufhängen"
    ],
    presets: [
      { label: "25 x 25 cm", desc: "Kompakt", w: 25, h: 25, price: 12.90 },
      { label: "30 x 30 cm", desc: "Standard", w: 30, h: 30, price: 18.90 },
      { label: "50 x 50 cm", desc: "Groß", w: 50, h: 50, price: 29.90 },
    ],
    materials: [
      { name: "Affichenpapier 115g (Blueback)", desc: "Perfect for outdoor bill posting", extraFactor: 1.0 },
      { name: "Premium Fotopapier 250g", desc: "Heavy stock with semigloss finish", extraFactor: 1.45 }
    ]
  },
  "aufkleber-auflagen": {
    name: "Aufkleber mit festen Auflagen",
    category: "Aufkleber",
    image: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.0035,
    baseSetupFee: 0.00,
    isPresetOnly: true,
    isRestrictedQuantities: true,
    minQuantity: 10,
    allowedQuantities: [10, 50, 100, 200, 500, 1000],
    specifications: [
      "Preise inklusive 19% MwSt.",
      "Druckfertiges Motiv pro Bestellung",
      "Für Innen- und Außenbereich geeignet",
      "Kratz- und UV-beständige Haftfolie"
    ],
    presets: [
      {
        label: "A8 (5,2 × 7,4 cm)",
        desc: "Kompakt / Mini-Sticker",
        w: 5.2,
        h: 7.4,
        price: 10.00,
        tierPrices: { 10: 10.00, 50: 15.00, 100: 20.00, 200: 25.00, 500: 35.00, 1000: 45.00 }
      },
      {
        label: "A7 (7,4 × 10,5 cm)",
        desc: "Taschenformat / Flyer",
        w: 7.4,
        h: 10.5,
        price: 12.00,
        tierPrices: { 10: 12.00, 50: 20.00, 100: 27.00, 200: 35.00, 500: 45.00, 1000: 60.00 }
      },
      {
        label: "A6 (10,5 × 14,8 cm)",
        desc: "Postkartenformat",
        w: 10.5,
        h: 14.8,
        price: 15.00,
        tierPrices: { 10: 15.00, 50: 25.00, 100: 35.00, 200: 45.00, 500: 65.00, 1000: 95.00 }
      },
      {
        label: "A5 (14,8 × 21 cm)",
        desc: "Großformat / Bogen",
        w: 14.8,
        h: 21.0,
        price: 20.00,
        tierPrices: { 10: 20.00, 50: 30.00, 100: 45.00, 200: 60.00, 500: 95.00, 1000: 140.00 }
      }
    ],
    materials: [
      { name: "Weiße Haftfolie", desc: "Klassischer weißer Hintergrund, blickdicht & wetterfest", extraFactor: 1.0 },
      { name: "Transparente Haftfolie", desc: "Durchsichtige Folie für rahmenlosen Look & Glasflächen", extraFactor: 1.20 }
    ]
  },
  "acrylglas": {
    name: "Acrylglas Fine-Art",
    category: "Plattendruck & Schilder",
    image: "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.012,
    baseSetupFee: 15.0,
    materials: [
      { name: "Acrylglas XT Hochglanz 4mm", desc: "Premium acrylic glass sheet", extraFactor: 1.0 },
      { name: "Acrylglas XT Matte entspiegelt 4mm", desc: "Non-glare acrylic surface", extraFactor: 1.25 },
    ],
  },
  "alu-dibond": {
    name: "Alu-Dibond Butler Finish",
    category: "Plattendruck & Schilder",
    image: "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.009,
    baseSetupFee: 10.0,
    materials: [
      { name: "Alu-Dibond Weißmatt 3mm", desc: "Sturdy aluminum white core panel", extraFactor: 1.0 },
      { name: "Butler Finish Silber gebürstet 3mm", desc: "Reflective brushed metal look", extraFactor: 1.4 },
    ],
  },
  "hartschaumplatte": {
    name: "Hartschaumplatte PVC",
    category: "Plattendruck & Schilder",
    image: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600&auto=format&fit=crop&q=80",
    thumbnails: [
      "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=150&auto=format&fit=crop&q=80"
    ],
    baseCm2Price: 0.006,
    baseSetupFee: 7.5,
    materials: [
      { name: "Forex Hartschaumplatte Weiß 3mm", desc: "Lightweight and flexible signage", extraFactor: 1.0 },
      { name: "Forex Hartschaumplatte Weiß 5mm", desc: "Sturdy interior exhibition panel", extraFactor: 1.3 },
    ],
  },
};

// Links between the legacy/hardcoded keys and the live WooCommerce slugs.
// This is used in both directions: the live slug reuses the hardcoded fallback,
// and a legacy slug (e.g. /products/fertige-aufkleber) still loads the live
// product + ACF settings instead of silently falling back to PRODUCT_DATA.
const LIVE_SLUG_BY_FALLBACK_KEY: Record<string, string> = {
  "fertige-aufkleber": "fertige-aufkleber-pizza-design",
  "aufkleber": "outdoor-aufkleber-freie-grose",
  "poster": "premium-b2b-werbeposter",
  "aufkleber-auflagen": "aufkleber-mit-festen-auflagen",
  "acrylglas": "acrylglas-fine-art",
  "alu-dibond": "alu-dibond-butler-finish",
};

Object.entries(LIVE_SLUG_BY_FALLBACK_KEY).forEach(([fallbackKey, liveSlug]) => {
  PRODUCT_DATA[liveSlug] = PRODUCT_DATA[fallbackKey];
});

const GENERIC_DEFAULT_PRODUCT: ProductInfo = {
  name: "Druckprodukt",
  category: "Druckprodukte",
  image: "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=600&auto=format&fit=crop&q=80",
  thumbnails: [
    "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=150&auto=format&fit=crop&q=80"
  ],
  baseCm2Price: 0.005,
  baseSetupFee: 5.0,
  minWidth: 10,
  minHeight: 10,
  maxWidth: 200,
  maxHeight: 300,
  minNetPrice: 15.0,
  minQuantity: 1,
  materials: [
    { name: "Standard Premium Qualität", desc: "Hochauflösender CMYK Digitaldruck", extraFactor: 1.0 },
    { name: "Premium Veredelt & Schutzlaminat", desc: "Zusätzlicher UV- und Kratzschutz", extraFactor: 1.25 }
  ],
  specifications: [
    "Individuelle Zentimeter-Konfiguration",
    "Brillante Farbwiedergabe & UV-Schutz",
    "Inklusive automatischer Datenprüfung",
    "Express-Versand auf Anfrage möglich"
  ]
};

interface Params {
  slug: string;
}

export default function ProductDetailPage({ params }: { params: Promise<Params> }) {
  const resolvedParams = use(params);
  const { slug } = resolvedParams;
  const router = useRouter();
  const { addToCart } = useCart();

  const [dynamicProduct, setDynamicProduct] = useState<Partial<ProductInfo> | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Only exact keys are used. A fuzzy match would send
  // "/products/indoor-aufkleber-freie-grose" to the *outdoor* product because
  // its slug also contains "aufkleber".
  const matchedKey = PRODUCT_DATA[slug] ? slug : undefined;
  const fallbackProduct = matchedKey ? PRODUCT_DATA[matchedKey] : GENERIC_DEFAULT_PRODUCT;
  // Resolve legacy/hardcoded slugs to the real WooCommerce slug so live ACF
  // settings are used even when the URL uses a short alias.
  const liveSlug =
    LIVE_SLUG_BY_FALLBACK_KEY[slug] ??
    (matchedKey ? LIVE_SLUG_BY_FALLBACK_KEY[matchedKey] : undefined) ??
    slug;
  // Memoize the merge. Without this a new object is created on every render,
  // which makes the pricing useEffect below re-run forever (React bails with
  // "Maximum update depth exceeded").
  const product: ProductInfo = useMemo(
    () => (dynamicProduct ? ({ ...fallbackProduct, ...dynamicProduct } as ProductInfo) : fallbackProduct),
    [fallbackProduct, dynamicProduct]
  );

  const serviceBadges =
    product.serviceBadges && product.serviceBadges.length > 0
      ? product.serviceBadges
      : DEFAULT_SERVICE_BADGES;

  const isClothingProduct =
    product.productType === "VARIABLE" ||
    (Array.isArray(product.attributes) && product.attributes.length > 0);

  // Section visibility: an explicit ACF choice wins; "auto" reproduces the
  // historical behaviour so products do not change on deploy until the editor
  // sets a section to "Immer anzeigen" or "Ausblenden".
  const sections = useMemo(() => {
    const autoVisible: Record<SectionKey, boolean> = {
      // Clothing products use colour/size/finishing options instead of the
      // print calculator's dimensions and materials.
      dimensions: !isClothingProduct,
      materials: !isClothingProduct && !product.isFixedDesign,
      quantity: true,
      services: !product.isFixedDesign,
      shipping: !product.isFixedDesign,
      upload: !product.isFixedDesign,
    };

    const isVisible = (key: SectionKey): boolean => {
      const choice = product.sectionVisibility?.[key];
      if (choice === "show") return true;
      if (choice === "hide") return false;
      return autoVisible[key];
    };

    const order: SectionKey[] = [
      "dimensions",
      "materials",
      "quantity",
      "services",
      "shipping",
      "upload",
    ];
    const numbers = new Map<SectionKey, number>();
    order.filter(isVisible).forEach((key, index) => numbers.set(key, index + 1));

    return { isVisible, numbers };
  }, [product, isClothingProduct]);

  // Configurator States
  const [width, setWidth] = useState<number>(product.presets ? product.presets[0].w : (product.minWidth || 10));
  const [height, setHeight] = useState<number>(product.presets ? product.presets[0].h : (product.minHeight || 10));
  const [widthInput, setWidthInput] = useState<string>(String(product.presets ? product.presets[0].w : (product.minWidth || 10)));
  const [heightInput, setHeightInput] = useState<string>(String(product.presets ? product.presets[0].h : (product.minHeight || 10)));
  const [quantity, setQuantity] = useState<number>(product.minQuantity || 1);
  const [selectedMaterial, setSelectedMaterial] = useState<string>(product.materials[0].name);
  const [qualityCheck, setQualityCheck] = useState<boolean>(true);
  const [postInvoice, setPostInvoice] = useState<boolean>(false);
  const [delivery, setDelivery] = useState<"standard" | "priority" | "48h" | "24h">("standard");
  const [hasGrommets, setHasGrommets] = useState<boolean>(false); // Type 3 option

  // File Upload States
  const [file, setFile] = useState<{ name: string; size: string; url: string } | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [backFile, setBackFile] = useState<{ name: string; size: string; url: string } | null>(null);
  const [isUploadingBack, setIsUploadingBack] = useState<boolean>(false);
  const [backUploadProgress, setBackUploadProgress] = useState<number>(0);
  const [backFileError, setBackFileError] = useState<string | null>(null);

  // Clothing (variable product) states
  const [variations, setVariations] = useState<WooVariation[]>([]);
  const [selectedAttributes, setSelectedAttributes] = useState<Record<string, string>>({});
  // Multi-size matrix (clothing): quantity per size in one screen, one shared upload/order action.
  const [sizeQuantities, setSizeQuantities] = useState<Record<string, number>>({});

  // Active picture preview state
  const [activeImage, setActiveImage] = useState<string>(product.image);

  // Price Calculations
  const [pricing, setPricing] = useState({ net: 0, vat: 0, gross: 0 });

  const sizeAttribute = useMemo(
    () => (product.attributes || []).find((a) => /grö(ss|ß)e|size|groesse/i.test(a.name + " " + a.label)),
    [product.attributes]
  );
  const isSizeMatrix = isClothingProduct && !!sizeAttribute;
  const nonSizeAttributes = useMemo(
    () => (product.attributes || []).filter((a) => !sizeAttribute || a.name !== sizeAttribute.name),
    [product.attributes, sizeAttribute]
  );

  const wantsBackSide = /vorder.*r(ü|u)ck|beid/i.test(
    String(selectedAttributes["druckseite"] || selectedAttributes["Druckseite"] || selectedAttributes["seite"] || selectedAttributes["Seite"] || "")
  );

  const clothingLines = useMemo(() => {
    if (!isSizeMatrix || !sizeAttribute) return [] as { size: string; qty: number; variation?: WooVariation }[];
    return sizeAttribute.options
      .map((size) => {
        const qty = Math.max(0, Math.floor(Number(sizeQuantities[size] || 0)));
        const selection = { ...selectedAttributes, [sizeAttribute.name]: size };
        const variation = findVariation(variations, selection);
        return { size, qty, variation };
      })
      .filter((line) => line.qty > 0);
  }, [isSizeMatrix, sizeAttribute, sizeQuantities, selectedAttributes, variations]);

  const clothingMatrixTotalQty = useMemo(() => clothingLines.reduce((s, l) => s + l.qty, 0), [clothingLines]);
  const clothingMatrixTotalNet = useMemo(
    () => clothingLines.reduce((s, l) => s + (l.variation?.price ?? 0) * l.qty, 0),
    [clothingLines]
  );

  const selectedVariation = useMemo(
    () => (isClothingProduct && !isSizeMatrix ? findVariation(variations, selectedAttributes) : undefined),
    [isClothingProduct, isSizeMatrix, variations, selectedAttributes]
  );
  const clothingUnitNet = isSizeMatrix
    ? (clothingLines[0]?.variation?.price ?? 0)
    : (selectedVariation?.price ?? 0);
  const clothingTotalNet = isSizeMatrix ? clothingMatrixTotalNet : clothingUnitNet * quantity;

  const selectedVariationOutOfStock = !isSizeMatrix && selectedVariation?.stockStatus === "OUT_OF_STOCK";
  const clothingSelectionComplete = !!(
    isClothingProduct &&
    (isSizeMatrix
      ? nonSizeAttributes.every((attribute) => selectedAttributes[attribute.name]) && clothingMatrixTotalQty > 0
      : (product.attributes?.length && product.attributes.every((attribute) => selectedAttributes[attribute.name])))
  );
  const canAddClothingToCart = isSizeMatrix
    ? (nonSizeAttributes.every((attribute) => selectedAttributes[attribute.name]) && clothingLines.length > 0 && clothingLines.every((l) => !!l.variation && l.variation.stockStatus !== "OUT_OF_STOCK"))
    : (clothingSelectionComplete && !!selectedVariation && selectedVariation.stockStatus !== "OUT_OF_STOCK" && quantity >= 1);

  // 1. Fetch Dynamic WordPress/WooCommerce product properties
  useEffect(() => {
    async function loadProduct() {
      setIsLoading(true);
      try {
        const wpProduct = await getWooProductBySlug(liveSlug);

        if (!wpProduct) {
          if (process.env.NODE_ENV !== "production") {
            console.warn(
              `[product-configurator] No live WooCommerce product found for "${liveSlug}". ` +
                `Falling back to hardcoded PRODUCT_DATA${matchedKey ? ` entry "${matchedKey}"` : " (GENERIC_DEFAULT_PRODUCT)"}. ` +
                "ACF changes in WordPress will NOT be reflected on this page."
            );
          }
          return;
        }

        // Variable products (T-shirts / hoodies / sweatshirts) carry their
        // selectable options as variations. Fetch them in a second call so the
        // existing calculator query stays untouched.
        if (
          wpProduct.type === "VARIABLE" ||
          (Array.isArray(wpProduct.attributes?.nodes) && wpProduct.attributes.nodes.length > 0)
        ) {
          const rawVariations = await getProductVariations(liveSlug);
          const parsedVariations: WooVariation[] = rawVariations
            .map((variation: any) => ({
              databaseId: Number(variation.databaseId),
              price: parseWooPrice(variation.price ?? variation.regularPrice),
              regularPrice: parseWooPrice(variation.regularPrice) || undefined,
              stockStatus: String(variation.stockStatus || "IN_STOCK"),
              image: variation.image?.sourceUrl || undefined,
              attributes: Array.isArray(variation.attributes?.nodes)
                ? variation.attributes.nodes.map((attribute: any) => ({
                    name: String(attribute.name),
                    value: String(attribute.value),
                  }))
                : [],
            }))
            .filter((variation: WooVariation) => variation.databaseId > 0 && variation.attributes.length > 0);
          setVariations(parsedVariations);
          const defaultAttributes: Record<string, string> = {};
          for (const node of wpProduct.attributes?.nodes || []) {
            if (Array.isArray(node.options) && node.options[0]) {
              defaultAttributes[node.name] = String(node.options[0]);
            }
          }
          setSelectedAttributes(defaultAttributes);
        } else {
          setVariations([]);
          setSelectedAttributes({});
        }

        // Fetch product gallery images safely (won't break if field missing in WPGraphQL)
        const galleryImages = await getProductGalleryImages(liveSlug);

        const metaMap: Record<string, unknown> = {};
        wpProduct.metaData?.forEach((meta: { key: string; value: unknown }) => {
          metaMap[meta.key] = meta.value;
        });

        // WPGraphQL for ACF exposes the "Product Calculator Settings" group as a
        // typed nested object. It is authoritative because it distinguishes
        // false from unset, unlike raw metaData where empty booleans are null.
        const calculatorSettings = (
          wpProduct as { productCalculatorSettings?: Record<string, unknown> }
        ).productCalculatorSettings;
        const acf: Record<string, unknown> = calculatorSettings ?? {};

        if (process.env.NODE_ENV !== "production" && !calculatorSettings) {
          console.warn(
            `[product-configurator] "productCalculatorSettings" missing for "${liveSlug}"; ` +
              "using raw metaData. Check the WPGraphQL for ACF field group."
          );
        }

        const asNumber = (value: unknown): number | undefined => {
          if (value === null || value === undefined || value === "") return undefined;
          const parsed = Number(value);
          return Number.isFinite(parsed) ? parsed : undefined;
        };

        const asBoolean = (value: unknown): boolean | undefined => {
          if (value === true || value === 1 || value === "1" || value === "true") return true;
          if (value === false || value === 0 || value === "0" || value === "false") return false;
          return undefined;
        };

        // Prefer a value explicitly stored in post meta; otherwise use the
        // typed ACF value. For booleans this keeps a hardcoded default when the
        // field was never saved in WordPress (ACF reports it as false either way).
        const pickNumber = (key: string): number | undefined =>
          asNumber(acf[key]) ?? asNumber(metaMap[key]);

        const pickBoolean = (key: string): boolean | undefined => {
          // The ACF field group is authoritative when present: typed booleans
          // distinguish an explicit false from an unset value. Raw metaData is
          // only a fallback for installations without the ACF group.
          if (calculatorSettings) {
            const fromAcf = asBoolean(acf[key]);
            if (fromAcf !== undefined) return fromAcf;
          }
          return asBoolean(metaMap[key]);
        };

        const pickRaw = (key: string): unknown => {
          const value = acf[key];
          if (value !== null && value !== undefined && value !== "") return value;
          const metaValue = metaMap[key];
          if (metaValue !== null && metaValue !== undefined && metaValue !== "") return metaValue;
          return undefined;
        };

        const parseSpecifications = (value: unknown): string[] | undefined => {
          if (value === null || value === undefined || value === "") return undefined;
          if (Array.isArray(value)) {
            return value.map((s) => String(s).trim()).filter(Boolean);
          }
          if (typeof value === "string") {
            const trimmed = value.trim();
            if (trimmed.startsWith("[")) {
              try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                  return parsed.map((s) => String(s).trim()).filter(Boolean);
                }
              } catch {
                // Not JSON, fall through to newline splitting.
              }
            }
            return value.split("\n").map((s) => s.trim()).filter(Boolean);
          }
          return undefined;
        };

        const parseAllowedQuantities = (value: unknown): number[] | undefined => {
          if (value === null || value === undefined || value === "") return undefined;
          const list = Array.isArray(value) ? value : String(value).split(",");
          const parsed = list
            .map((entry) => parseInt(String(entry).trim(), 10))
            .filter((entry) => !isNaN(entry));
          return parsed.length > 0 ? parsed : undefined;
        };

        // ACF select stores the value ("auto"/"show"/"hide"). Labels are
        // accepted too in case return_format is set to "label"; the imported
        // group uses bilingual labels such as "Immer anzeigen / Always show".
        const parseVisibility = (value: unknown): SectionVisibility | undefined => {
          if (typeof value !== "string") return undefined;
          const label = value.trim().toLowerCase();
          if (label.startsWith("show") || label.includes("immer anzeigen") || label.includes("always show")) {
            return "show";
          }
          if (label.startsWith("hide") || label.includes("ausblenden")) {
            return "hide";
          }
          if (label.startsWith("auto") || label.includes("automatisch") || label.includes("automatic")) {
            return "auto";
          }
          return undefined;
        };

        const mappedProduct: Partial<ProductInfo> = {
          name: wpProduct.name || undefined,
          // The main product description is shown first; the short description
          // is used as a fallback so text entered in either WP field reaches
          // the storefront.
          description:
            toPlainText(wpProduct.description) || toPlainText(wpProduct.shortDescription),
          category: wpProduct.productCategories?.nodes?.[0]?.name || undefined,
          image: wpProduct.image?.sourceUrl || undefined,
          // A variable product without photos must not inherit the stock photo
          // of the generic fallback product.
          ...(wpProduct.image?.sourceUrl
            ? {}
            : {
                image: PRODUCT_IMAGE_FALLBACK,
              }),
          thumbnails:
            galleryImages.length > 0
              ? galleryImages
              : wpProduct.image?.sourceUrl
                ? []
                : [PRODUCT_IMAGE_FALLBACK],
          databaseId: wpProduct.databaseId ?? undefined,
          productType: wpProduct.type || undefined,
          attributes: Array.isArray(wpProduct.attributes?.nodes)
            ? wpProduct.attributes.nodes
                .filter((attribute: any) => Array.isArray(attribute.options) && attribute.options.length > 0)
                .map((attribute: any) => ({
                  name: String(attribute.name),
                  label: String(attribute.label || attribute.name),
                  options: attribute.options.map(String),
                }))
            : undefined,
          baseCm2Price: pickNumber("baseCm2Price"),
          baseSetupFee: pickNumber("baseSetupFee"),
          isPresetOnly: pickBoolean("isPresetOnly"),
          isFixedDesign: pickBoolean("isFixedDesign"),
          hideStaffelpreise: pickBoolean("hideStaffelpreise"),
          minWidth: pickNumber("minWidth"),
          minHeight: pickNumber("minHeight"),
          maxWidth: pickNumber("maxWidth"),
          maxHeight: pickNumber("maxHeight"),
          minNetPrice: pickNumber("minNetPrice"),
          minQuantity: pickNumber("minQuantity"),
          maxQuantity: pickNumber("maxQuantity"),
          hasGrommetsOption: pickBoolean("hasGrommetsOption"),
          isRestrictedQuantities: pickBoolean("isRestrictedQuantities"),
          allowedQuantities: parseAllowedQuantities(pickRaw("allowedQuantities")),
          presets: parsePresets(pickRaw("presets")),
          materials: parseMaterials(pickRaw("materials")),
          priceTiers: parsePriceTiers(pickRaw("priceTiers")),
          specifications: parseSpecifications(pickRaw("specifications")),
          serviceBadges: parseServiceBadges(pickRaw("serviceBadges")),
          sectionVisibility: {
            dimensions: parseVisibility(pickRaw("sectionDimensions")),
            materials: parseVisibility(pickRaw("sectionMaterials")),
            quantity: parseVisibility(pickRaw("sectionQuantity")),
            services: parseVisibility(pickRaw("sectionServices")),
            shipping: parseVisibility(pickRaw("sectionShipping")),
            upload: parseVisibility(pickRaw("sectionUpload")),
          },
        };

        Object.keys(mappedProduct).forEach((key) => {
          if ((mappedProduct as any)[key] === undefined) {
            delete (mappedProduct as any)[key];
          }
        });

        setDynamicProduct(mappedProduct);
      } catch (err) {
        console.error("Error loading dynamic WordPress product details:", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadProduct();
  }, [liveSlug, matchedKey]);

  // 2. Synchronize calculator input states when product configurations change
  useEffect(() => {
    if (product) {
      const nextW = product.presets && product.presets.length > 0 ? product.presets[0].w : (product.minWidth || 10);
      const nextH = product.presets && product.presets.length > 0 ? product.presets[0].h : (product.minHeight || 10);
      setWidth(nextW);
      setHeight(nextH);
      setWidthInput(String(nextW));
      setHeightInput(String(nextH));
      if (product.materials && product.materials.length > 0) {
        setSelectedMaterial(product.materials[0].name);
      }
      setHasGrommets(false);
      setFile(null);
      setBackFile(null);
      setFileError(null);
      setBackFileError(null);
      setActiveImage(product.image);
      setSizeQuantities({});

      if (product.isRestrictedQuantities && product.allowedQuantities && product.allowedQuantities.length > 0) {
        setQuantity(product.allowedQuantities[0]);
      } else {
        setQuantity(product.minQuantity || 1);
      }
    }
  }, [slug, dynamicProduct]);

  useEffect(() => {
    // Clothing / variable products: variation price is treated as NET (zzgl. MwSt.).
    // Front/back is a WooCommerce attribute, so its price and stock are controlled from the dashboard.
    if (isClothingProduct) {
      const baseNet = isSizeMatrix
        ? clothingLines.reduce((sum, line) => sum + (line.variation?.price ?? 0) * line.qty, 0)
        : (selectedVariation?.price ?? 0) * quantity;
      const deliveryFee =
        delivery === "priority" ? 15.0 : delivery === "48h" ? 25.0 : delivery === "24h" ? 45.0 : 0;
      const extraServices =
        (qualityCheck ? 2.5 : 0) + (postInvoice ? 1.5 : 0) + deliveryFee;
      const totalNet = baseNet + extraServices;
      const vatTotal = totalNet * 0.19;
      const totalGross = totalNet + vatTotal;
      setPricing({
        net: parseFloat(totalNet.toFixed(2)),
        vat: parseFloat(vatTotal.toFixed(2)),
        gross: parseFloat(totalGross.toFixed(2)),
      });
      return;
    }

    let rawPrintCost = 0;
    const materialFactor = product.materials.find((m: any) => m.name === selectedMaterial)?.extraFactor || 1.0;

    // Check if current preset has an exact gross price tier matrix defined
    const activePreset = product.presets?.find((p: any) => p.w === width && p.h === height) || product.presets?.[0];
    
    // Additional delivery & service fees
    let deliveryFee = 0;
    if (delivery === "priority") deliveryFee = 15.0;
    else if (delivery === "48h") deliveryFee = 25.0;
    else if (delivery === "24h") deliveryFee = 45.0;

    const checkFee = qualityCheck ? 2.50 : 0;
    const invoiceFee = postInvoice ? 1.50 : 0;
    const grommetsFee = (product.hasGrommetsOption && hasGrommets) ? 5.00 : 0;
    const extraServices = checkFee + invoiceFee + deliveryFee + grommetsFee;

    if (product.isPresetOnly && activePreset?.tierPrices && activePreset.tierPrices[quantity] !== undefined) {
      // Direct tier matrix (values treated as NET, zzgl. MwSt.)
      const baseNetTier = activePreset.tierPrices[quantity] * materialFactor;
      const totalNet = baseNetTier + extraServices;
      const totalVat = totalNet * 0.19;
      const totalGross = totalNet + totalVat;

      setPricing({
        net: parseFloat(totalNet.toFixed(2)),
        vat: parseFloat(totalVat.toFixed(2)),
        gross: parseFloat(totalGross.toFixed(2)),
      });
    } else {
      if (product.isPresetOnly && product.presets) {
        rawPrintCost = (activePreset?.price || 0) * materialFactor;
      } else {
        const area = width * height;
        rawPrintCost = area * product.baseCm2Price * materialFactor;
      }

      let baseSetup = product.baseSetupFee;

      // Bulk discount tiers based on quantity
      let bulkDiscountFactor = 1.0;
      if (product.priceTiers && product.priceTiers.length) {
        // Client-defined tiers from ACF (priceTiers) always win.
        bulkDiscountFactor = tierDiscountFactor(quantity, product.priceTiers);
      } else if (product.isFixedDesign || (product.maxQuantity && product.maxQuantity <= 20)) {
        // 10% discount for each unit increase above 1 (e.g. 1 unit = 0% off, 2 units = 10% off, 3 units = 20% off... up to 50% max)
        const discountStep = 0.10;
        const totalDiscount = Math.min(0.50, (quantity - 1) * discountStep);
        bulkDiscountFactor = 1.0 - totalDiscount;
      } else {
        if (quantity >= 500) bulkDiscountFactor = 0.45;
        else if (quantity >= 250) bulkDiscountFactor = 0.62;
        else if (quantity >= 100) bulkDiscountFactor = 0.85;
        else if (quantity >= 50) bulkDiscountFactor = 0.95;
      }

      const netSingle = (rawPrintCost * bulkDiscountFactor) + baseSetup;
      let netTotal = (netSingle * quantity) + extraServices;

      if (product.minNetPrice && netTotal < product.minNetPrice) {
        netTotal = product.minNetPrice;
      }

      const vatTotal = netTotal * 0.19;
      const grossTotal = netTotal + vatTotal;

      setPricing({
        net: parseFloat(netTotal.toFixed(2)),
        vat: parseFloat(vatTotal.toFixed(2)),
        gross: parseFloat(grossTotal.toFixed(2)),
      });
    }
  }, [width, height, quantity, selectedMaterial, qualityCheck, postInvoice, delivery, hasGrommets, product, isClothingProduct, isSizeMatrix, clothingLines, selectedVariation]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFile = e.target.files?.[0];
    if (!uploadedFile) return;

    setFileError(null);
    const validExtensions = ["pdf", "jpg", "png", "jpeg"];
    const ext = uploadedFile.name.split(".").pop()?.toLowerCase();

    if (!ext || !validExtensions.includes(ext)) {
      setFileError("Ungültiges Dateiformat. Bitte laden Sie eine PDF, PNG oder JPG Datei hoch.");
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);

    const interval = setInterval(() => {
      setUploadProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          setIsUploading(false);
          setFile({
            name: uploadedFile.name,
            size: (uploadedFile.size / (1024 * 1024)).toFixed(1) + " MB",
            url: `https://shop.headless-commerce.de/uploads/secure/${encodeURIComponent(uploadedFile.name)}`,
          });
          return 100;
        }
        return prev + 20;
      });
    }, 150);
  };

  const handleBackFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFile = e.target.files?.[0];
    if (!uploadedFile) return;

    setBackFileError(null);
    const validExtensions = ["pdf", "jpg", "png", "jpeg"];
    const ext = uploadedFile.name.split(".").pop()?.toLowerCase();

    if (!ext || !validExtensions.includes(ext)) {
      setBackFileError("Ungültiges Dateiformat. Bitte laden Sie eine PDF, PNG oder JPG Datei hoch.");
      return;
    }

    setIsUploadingBack(true);
    setBackUploadProgress(0);

    const interval = setInterval(() => {
      setBackUploadProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          setIsUploadingBack(false);
          setBackFile({
            name: uploadedFile.name,
            size: (uploadedFile.size / (1024 * 1024)).toFixed(1) + " MB",
            url: `https://shop.headless-commerce.de/uploads/secure/${encodeURIComponent(uploadedFile.name)}`,
          });
          return 100;
        }
        return prev + 20;
      });
    }, 150);
  };

  const handleAddToCart = () => {
    // Clothing / variable products: the variation defines the real price.
    if (isClothingProduct) {
      const missingNonSize = (isSizeMatrix ? nonSizeAttributes : (product.attributes || [])).find(
        (attribute) => !selectedAttributes[attribute.name]
      );
      if (missingNonSize) {
        alert(`Bitte wählen Sie eine Option für "${missingNonSize.label}".`);
        return;
      }
      if (sections.isVisible("upload") && !file) {
        setFileError("Bitte laden Sie vor dem Hinzufügen zum Warenkorb eine Druckdatei hoch.");
        document.getElementById("uploader-section")?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      const wantsBack = /vorder.*r(ü|u)ck|beid/i.test(
        String(selectedAttributes["druckseite"] || selectedAttributes["Druckseite"] || selectedAttributes["seite"] || selectedAttributes["Seite"] || "")
      );
      if (wantsBack && !backFile) {
        setBackFileError("Bitte laden Sie die Rückseiten-Datei hoch oder wählen Sie nur Vorderseite.");
        document.getElementById("back-uploader-section")?.scrollIntoView({ behavior: "smooth" });
        return;
      }

      // Multi-size matrix: one shared upload, one cart line per selected size.
      if (isSizeMatrix && sizeAttribute) {
        if (clothingLines.length === 0) {
          alert("Bitte geben Sie mindestens bei einer Größe eine Stückzahl ein.");
          return;
        }
        const invalidLine = clothingLines.find((l) => !l.variation);
        if (invalidLine) {
          alert(`Die Kombination für Größe ${invalidLine.size} ist nicht verfügbar. Bitte prüfen Sie Ihre Auswahl.`);
          return;
        }
        const oosLine = clothingLines.find((l) => l.variation?.stockStatus === "OUT_OF_STOCK");
        if (oosLine) {
          alert(`Die Größe ${oosLine.size} ist derzeit nicht auf Lager. Bitte passen Sie die Mengen an.`);
          return;
        }

        clothingLines.forEach((line) => {
          const variation = line.variation!;
          const lineNet = variation.price * line.qty;
          const lineVat = lineNet * 0.19;
          const lineGross = lineNet + lineVat;
          const attrs = { ...selectedAttributes, [sizeAttribute.name]: line.size };
          addToCart({
            databaseId: product.databaseId,
            productSlug: slug,
            productName: product.name,
            productImage: variation.image || product.image || PRODUCT_IMAGE_FALLBACK,
            config: {
              width: 0,
              height: 0,
              quantity: line.qty,
              material: (product.attributes || [])
                .map((attribute) => `${attribute.label}: ${attrs[attribute.name] || ""}`)
                .filter((entry) => !entry.endsWith(": "))
                .join(", "),
              qualityCheck,
              postInvoice,
              delivery,
              fileName: file?.name || "Kein Upload",
              fileSize: file?.size || "0 MB",
              fileUrl: file?.url || "",
              variationId: variation.databaseId,
              attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })),
              sides: wantsBack ? "both" : "front",
              backFileName: wantsBack ? backFile?.name : undefined,
              backFileSize: wantsBack ? backFile?.size : undefined,
              backFileUrl: wantsBack ? backFile?.url : undefined,
            },
            pricing: {
              net: parseFloat(lineNet.toFixed(2)),
              vat: parseFloat(lineVat.toFixed(2)),
              gross: parseFloat(lineGross.toFixed(2)),
            },
          });
        });
        router.push("/cart");
        return;
      }

      if (!selectedVariation) {
        alert("Diese Kombination ist leider nicht verfügbar. Bitte wählen Sie eine andere Variante.");
        return;
      }
      if (selectedVariation.stockStatus === "OUT_OF_STOCK") {
        alert("Diese Variante ist derzeit nicht auf Lager. Bitte wählen Sie eine andere Kombination.");
        return;
      }

      addToCart({
        databaseId: product.databaseId,
        productSlug: slug,
        productName: product.name,
        productImage: selectedVariation.image || product.image || PRODUCT_IMAGE_FALLBACK,
        config: {
          width: 0,
          height: 0,
          quantity,
          material: (product.attributes || [])
            .map((attribute) => `${attribute.label}: ${selectedAttributes[attribute.name] || ""}`)
            .filter((entry) => !entry.endsWith(": "))
            .join(", "),
          qualityCheck,
          postInvoice,
          delivery,
          fileName: file?.name || "Kein Upload",
          fileSize: file?.size || "0 MB",
          fileUrl: file?.url || "",
          variationId: selectedVariation.databaseId,
          attributes: Object.entries(selectedAttributes).map(([name, value]) => ({ name, value })),
          sides: wantsBack ? "both" : "front",
          backFileName: wantsBack ? backFile?.name : undefined,
          backFileSize: wantsBack ? backFile?.size : undefined,
          backFileUrl: wantsBack ? backFile?.url : undefined,
        },
        pricing,
      });
      router.push("/cart");
      return;
    }

    // 1. Validation for Custom Sizing Limits (Type 2: min/max limits)
    if (!product.isPresetOnly) {
      const minW = product.minWidth || 2;
      const maxW = product.maxWidth || 300;
      const minH = product.minHeight || 2;
      const maxH = product.maxHeight || 300;
      const w = Number(widthInput);
      const h = Number(heightInput);
      const validW = Number.isFinite(w) ? Math.min(maxW, Math.max(minW, w)) : NaN;
      const validH = Number.isFinite(h) ? Math.min(maxH, Math.max(minH, h)) : NaN;

      if (!Number.isFinite(validW) || !Number.isFinite(validH) || widthInput === "" || heightInput === "") {
        alert(`Geben Sie gültige Maße ein:\nBreite: zwischen ${minW} und ${maxW} cm\nHöhe: zwischen ${minH} und ${maxH} cm`);
        return;
      }
      if (validW !== width) { setWidth(validW); setWidthInput(String(validW)); }
      if (validH !== height) { setHeight(validH); setHeightInput(String(validH)); }
    }

    // 2. Validation for Design Upload (only when the upload section is shown)
    if (sections.isVisible("upload") && !file) {
      setFileError("Bitte laden Sie vor dem Hinzufügen zum Warenkorb eine Druckdatei hoch.");
      document.getElementById("uploader-section")?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    const cartPayload = {
      databaseId: product.databaseId,
      productSlug: slug,
      productName: product.name,
      productImage: product.image,
      config: {
        width,
        height,
        quantity,
        material: selectedMaterial,
        qualityCheck,
        postInvoice,
        delivery,
        hasGrommets: product.hasGrommetsOption ? hasGrommets : false,
        fileName: file?.name || "Standard-Design",
        fileSize: file?.size || "0 MB",
        fileUrl: file?.url || "",
      },
      pricing,
    };

    addToCart(cartPayload);
    router.push("/cart");
  };

  // Estimated pricing table for mockup visualization
  const getTierPrice = (tierQty: number) => {
    const materialFactor = product.materials.find((m: any) => m.name === selectedMaterial)?.extraFactor || 1.0;
    const activePreset = product.presets?.find((p: any) => p.w === width && p.h === height) || product.presets?.[0];

    // If product has fixed price tiers per preset (e.g. Aufkleber-Auflagen)
    if (product.isPresetOnly && activePreset?.tierPrices && activePreset.tierPrices[tierQty] !== undefined) {
      const totalGross = activePreset.tierPrices[tierQty] * materialFactor;
      const unitGross = totalGross / tierQty;
      return {
        unit: unitGross.toFixed(2),
        total: totalGross.toFixed(2),
      };
    }

    let rawPrintCost = 0;
    if (product.isPresetOnly && product.presets) {
      rawPrintCost = (activePreset?.price || 0) * materialFactor;
    } else {
      const area = width * height;
      rawPrintCost = area * product.baseCm2Price * materialFactor;
    }
    
    const discount = tierDiscountFactor(tierQty, product.priceTiers);

    const baseSetup = product.baseSetupFee;
    const netSingle = (rawPrintCost * discount) + baseSetup;
    const grossSingle = netSingle * 1.19;

    return {
      unit: grossSingle.toFixed(2),
      total: (grossSingle * tierQty).toFixed(2),
    };
  };

  return (
    <div className="flex flex-col gap-8 text-[#191c1d] bg-[#f8f9fa]">
      <div className="max-w-[1400px] mx-auto w-full px-4 md:px-8 pt-8 flex flex-col gap-6">
        {/* Navigation Breadcrumbs */}
      <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
        <Link href="/" className="hover:text-primary">Home</Link>
        <span>/</span>
        <Link href="/products" className="hover:text-primary">Produkte</Link>
        <span>/</span>
        <span className="text-foreground">{product.name}</span>
      </div>

      {/* Main Two-Column Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        
        {/* Left Column: Gallery Sidebar */}
        <div className="lg:sticky lg:top-[120px] h-max flex flex-col gap-6">
          <div className="border border-[#e7e8e9] rounded-2xl p-2 bg-white shadow-sm">
            <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-[#f3f4f5]">
              <img
                src={activeImage}
                alt={product.name}
                className="w-full h-full object-cover transition-all"
              />
              <span className="absolute top-4 left-4 bg-primary text-white text-[10px] font-extrabold uppercase tracking-widest px-2.5 py-1 rounded-md">
                Made in Germany
              </span>
            </div>
            {/* Gallery Thumbnails */}
            <div className="grid grid-cols-3 gap-2 mt-2">
              {product.thumbnails.map((thumb, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveImage(thumb)}
                  className={`aspect-square rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                    activeImage === thumb ? "border-primary" : "border-transparent"
                  }`}
                >
                  <img src={thumb} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#e7e8e9] p-6 rounded-2xl flex flex-col gap-4 shadow-sm">
            {product.specifications ? (
              <>
                <h4 className="text-foreground font-black text-xs uppercase tracking-wider text-secondary">Produkt-Spezifikationen</h4>
                <ul className="text-xs text-slate-500 flex flex-col gap-2.5 font-medium">
                  {product.specifications.map((spec, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-primary-light flex-shrink-0" /> {spec}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <h4 className="text-foreground font-black text-xs uppercase tracking-wider text-secondary">Druck-Checkliste</h4>
                <ul className="text-xs text-slate-500 flex flex-col gap-2.5 font-medium">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-primary-light" /> 300 DPI optimale Auflösung
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-primary-light" /> CMYK Farbraum (Coated FOGRA39)
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-primary-light" /> 2mm umlaufender Beschnitt (Bleed)
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-primary-light" /> Schriften in Pfade konvertiert
                  </li>
                </ul>
              </>
            )}
          </div>
        </div>

        {/* Right Column: Main Configurator Panel */}
        <div className="bg-white border border-[#e7e8e9] p-8 md:p-12 rounded-3xl flex flex-col gap-8 shadow-sm">
          {/* Header Info */}
          <div className="pb-6 border-b border-[#e7e8e9]">
            <span className="text-slate-500 text-xs font-bold uppercase tracking-wider">{product.category}</span>
            <h1 className="text-3xl md:text-4xl font-black text-foreground mt-1">{product.name}</h1>
            <p className="text-xs text-slate-500 mt-2 max-w-2xl leading-relaxed">
              {product.description
                ? product.description.length > 240
                  ? `${product.description.slice(0, 240).trimEnd()}…`
                  : product.description
                : "Precision-cut, weather-resistant vinyl prints for brands that demand the best quality. Perfect for professional presentation."}
            </p>
          </div>

          {/* Clothing options (variable products: colour / size / finishing / sides) */}
          {isClothingProduct && (product.attributes?.length ?? 0) > 0 && (
            <div className="flex flex-col gap-6">
              {(isSizeMatrix ? nonSizeAttributes : (product.attributes || [])).map((attribute) => {
                const isColor = /farbe|color|colour/i.test(attribute.name + " " + attribute.label);
                const selected = selectedAttributes[attribute.name] || "";
                return (
                  <div key={attribute.name} className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-foreground font-bold text-sm">{attribute.label}</h3>
                      {selected && (
                        <span className="text-[11px] text-slate-500 font-semibold">
                          Ausgewählt: <span className="text-foreground">{swatchLabel(selected)}</span>
                        </span>
                      )}
                    </div>

                    {isColor ? (
                      <div className="flex flex-wrap gap-3">
                        {attribute.options.map((option) => {
                          const swatch = resolveSwatchColor(option);
                          const active = selected === option;
                          const optionPrice = getOptionUnitPrice(variations, attribute.name, option);
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setSelectedAttributes((prev) => ({ ...prev, [attribute.name]: option }))}
                              className={`group flex flex-col items-center gap-2 rounded-xl border p-2 transition-all cursor-pointer ${
                                active ? "border-primary bg-primary/5 shadow-sm" : "border-[#e7e8e9] hover:border-primary"
                              }`}
                              title={swatchLabel(option)}
                            >
                              <span
                                className="h-9 w-9 rounded-full shadow-inner"
                                style={{
                                  backgroundColor: swatch.hex,
                                  border: swatch.needsBorder ? "1px solid #d1d5db" : "1px solid transparent",
                                  outline: active ? "2px solid #b40065" : "none",
                                  outlineOffset: "2px",
                                }}
                              />
                              <span className="text-[10px] font-bold text-foreground text-center leading-tight max-w-[72px]">
                                {swatchLabel(option)}
                              </span>
                              {optionPrice !== undefined && (
                                <span className="text-[9px] text-slate-400 font-semibold">{formatEuro(optionPrice)}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {attribute.options.map((option) => {
                          const active = selected === option;
                          const optionPrice = getOptionUnitPrice(variations, attribute.name, option);
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setSelectedAttributes((prev) => ({ ...prev, [attribute.name]: option }))}
                              className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                active ? "bg-primary text-white border-primary shadow-sm" : "bg-white text-foreground border-[#e7e8e9] hover:border-primary"
                              }`}
                            >
                              <span>{option}</span>
                              {optionPrice !== undefined && (
                                <span className={`ml-2 text-[10px] ${active ? "text-white/80" : "text-slate-400"}`}>
                                  {formatEuro(optionPrice)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Multi-size quantity matrix: choose qty per size in one screen */}
              {isSizeMatrix && sizeAttribute && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-foreground font-bold text-sm">{sizeAttribute.label} &amp; Stückzahl</h3>
                    <span className="text-[11px] text-slate-500 font-semibold">
                      Gesamt: <span className="text-foreground">{clothingMatrixTotalQty} Stück</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">Menge pro Größe eingeben – ein Logo-Upload gilt für die gesamte Bestellung.</p>
                  <div className="border border-[#e7e8e9] rounded-xl overflow-hidden">
                    <div className="grid grid-cols-[1fr_120px_120px] gap-2 bg-[#f8f9fa] px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <span>Größe</span><span className="text-right">Preis/Stk (netto)</span><span className="text-right">Menge</span>
                    </div>
                    <div className="divide-y divide-[#e7e8e9]">
                      {sizeAttribute.options.map((size) => {
                        const selection = { ...selectedAttributes, [sizeAttribute.name]: size };
                        const variation = findVariation(variations, selection);
                        const qty = sizeQuantities[size] ?? 0;
                        const oos = variation?.stockStatus === "OUT_OF_STOCK";
                        const missingColor = nonSizeAttributes.some((a) => !selectedAttributes[a.name]);
                        return (
                          <div key={size} className={`grid grid-cols-[1fr_120px_120px] gap-2 items-center px-4 py-2.5 ${qty > 0 ? "bg-primary/5" : "bg-white"}`}>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-foreground">{size}</span>
                              {oos && <span className="text-[9px] font-bold text-red-500">Nicht verfügbar</span>}
                            </div>
                            <div className="text-right text-xs text-slate-500 font-semibold">
                              {variation ? formatEuro(variation.price) : (missingColor ? "–" : "n/a")}
                            </div>
                            <div className="flex justify-end">
                              <input
                                type="number"
                                min={0}
                                max={999}
                                disabled={oos}
                                value={qty === 0 ? "" : qty}
                                placeholder="0"
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const n = raw === "" ? 0 : Math.max(0, Math.floor(Number(raw)));
                                  setSizeQuantities((prev) => ({ ...prev, [size]: n }));
                                }}
                                className="precision-input w-20 text-center py-1.5 disabled:opacity-40"
                                title={!variation ? "Bitte zuerst Farbe/Veredelung/Druckseite wählen" : undefined}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {clothingLines.length > 0 && (
                    <div className="rounded-xl border border-[#e7e8e9] bg-[#f8f9fa] p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 font-semibold">
                        {clothingLines.map((l) => `${l.qty}× ${l.size}`).join(", ")}
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-black text-foreground">{formatEuro(clothingMatrixTotalNet)}</span>
                        <span className="text-[10px] text-slate-400 block font-semibold">Summe netto zzgl. MwSt. ({clothingMatrixTotalQty} Stück)</span>
                      </div>
                    </div>
                  )}
                  {clothingLines.some((l) => !l.variation) && (
                    <p className="text-xs font-semibold text-amber-700">Bitte wählen Sie zuerst Farbe/Veredelung/Druckseite, damit die Größenpreise verfügbar sind.</p>
                  )}
                </div>
              )}

              {/* Selected variant summary (single-variant clothing only) */}
              {!isSizeMatrix && (
              <div className={`rounded-xl border p-4 ${selectedVariation ? "bg-[#f8f9fa] border-[#e7e8e9]" : "bg-amber-50 border-amber-200"}`}>
                {selectedVariation ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ausgewählte Variante</span>
                      <span className="text-xs font-semibold text-foreground">
                        {Object.entries(selectedAttributes).map(([name, value]) => `${name}: ${swatchLabel(value)}`).join(" · ")}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-lg font-black text-foreground">{formatEuro(clothingUnitNet)}</span>
                      <span className="text-[10px] text-slate-400 block font-semibold">pro Stück, netto zzgl. MwSt.</span>
                    </div>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-amber-700">
                    Bitte wählen Sie eine verfügbare Kombination aus Farbe, Größe, Veredelung und Druckseite.
                  </span>
                )}
                {selectedVariationOutOfStock && (
                  <p className="text-xs font-semibold text-red-600 mt-3">Diese Variante ist derzeit nicht auf Lager. Bitte wählen Sie eine andere Kombination.</p>
                )}
              </div>
              )}
            </div>
          )}

          {/* 1. Choose Size Preset / Custom */}
          {sections.isVisible("dimensions") && (
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="text-foreground font-bold text-sm">{sections.numbers.get("dimensions")}. Maße wählen</h3>
            </div>
            {product.presets && (
              <div className="grid grid-cols-3 gap-4">
                {product.presets.map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setWidth(preset.w);
                      setHeight(preset.h);
                      setWidthInput(String(preset.w));
                      setHeightInput(String(preset.h));
                    }}
                    className={`p-4 rounded-xl text-center border transition-all cursor-pointer ${
                      width === preset.w && height === preset.h
                        ? "bg-primary/5 border-primary shadow-sm"
                        : "border-[#e7e8e9] hover:border-primary"
                    }`}
                  >
                    <span className="text-xs font-extrabold text-foreground block">{preset.label}</span>
                    <span className="text-[10px] text-slate-400 block mt-1 font-semibold">{preset.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Custom dimensions drawer (only show for standard custom print calculators) */}
            {!product.isPresetOnly && (
              <div className="grid grid-cols-2 gap-4 mt-2 p-4 bg-[#f8f9fa] rounded-xl border border-[#e7e8e9]">
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between items-baseline">
                    <div className="flex flex-col">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Custom Breite (cm)</label>
                    </div>
                    <span className="text-[9px] text-slate-400 font-semibold">
                      ({product.minWidth || 2} - {product.maxWidth || 300} cm)
                    </span>
                  </div>
                  <input
                    type="number"
                    min={product.minWidth || 2}
                    max={product.maxWidth || 300}
                    value={widthInput}
                    onChange={(e) => {
                      const v = e.target.value;
                      setWidthInput(v);
                      if (v === "") return;
                      const n = Number(v);
                      if (Number.isFinite(n)) setWidth(n);
                    }}
                    onBlur={() => {
                      const minW = product.minWidth || 2;
                      const maxW = product.maxWidth || 300;
                      const n = Number(widthInput);
                      const clamped = !Number.isFinite(n) || widthInput === "" ? minW : Math.min(maxW, Math.max(minW, n));
                      setWidth(clamped);
                      setWidthInput(String(clamped));
                    }}
                    className="precision-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between items-baseline">
                    <div className="flex flex-col">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Custom Höhe (cm)</label>
                    </div>
                    <span className="text-[9px] text-slate-400 font-semibold">
                      ({product.minHeight || 2} - {product.maxHeight || 300} cm)
                    </span>
                  </div>
                  <input
                    type="number"
                    min={product.minHeight || 2}
                    max={product.maxHeight || 300}
                    value={heightInput}
                    onChange={(e) => {
                      const v = e.target.value;
                      setHeightInput(v);
                      if (v === "") return;
                      const n = Number(v);
                      if (Number.isFinite(n)) setHeight(n);
                    }}
                    onBlur={() => {
                      const minH = product.minHeight || 2;
                      const maxH = product.maxHeight || 300;
                      const n = Number(heightInput);
                      const clamped = !Number.isFinite(n) || heightInput === "" ? minH : Math.min(maxH, Math.max(minH, n));
                      setHeight(clamped);
                      setHeightInput(String(clamped));
                    }}
                    className="precision-input"
                  />
                </div>
              </div>
            )}
          </div>
          )}

          {/* 2. Select Material (only meaningful when there is a choice) */}
          {sections.isVisible("materials") && (
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-foreground font-bold text-sm">{sections.numbers.get("materials")}. Material & Ausführung</h3>
              </div>
                <div className="flex flex-col gap-3">
                  {product.materials.map((m) => (
                    <label
                      key={m.name}
                      onClick={() => setSelectedMaterial(m.name)}
                      className={`p-4 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        selectedMaterial === m.name
                          ? "bg-primary/5 border-primary"
                          : "border-[#e7e8e9] hover:border-primary bg-white"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="material"
                          checked={selectedMaterial === m.name}
                          onChange={() => setSelectedMaterial(m.name)}
                          className="accent-primary"
                        />
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-foreground">{m.name}</span>
                          <span className="text-[10px] text-slate-400 font-semibold">{m.desc}</span>
                        </div>
                      </div>
                      {m.extraFactor > 1.0 && (
                        <span className="text-[10px] bg-secondary/10 text-secondary font-bold px-2 py-0.5 rounded-full">
                          +{Math.round((m.extraFactor - 1) * 100)}%
                        </span>
                      )}
                    </label>
                ))}
              </div>
            </div>
          )}

          {/* 3. Quantity & Pricing Table (mode driven by hideStaffelpreise) */}
          {sections.isVisible("quantity") && (
          <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-foreground font-bold text-sm">
                    {sections.numbers.get("quantity")}. {isClothingProduct ? "Stückzahl" : "Bestellmenge & Staffelpreise"}
                  </h3>
                  {isClothingProduct && !isSizeMatrix && selectedVariation && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      {formatEuro(clothingUnitNet)} pro Stück (netto) × {quantity} = <span className="font-semibold text-foreground">{formatEuro(clothingTotalNet)} netto</span>
                    </p>
                  )}
                  {isClothingProduct && isSizeMatrix && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Größenmatrix oben nutzen – Gesamtmenge: <span className="font-semibold text-foreground">{clothingMatrixTotalQty} Stück</span>
                    </p>
                  )}
                </div>

                {isClothingProduct && isSizeMatrix ? (
                  <div className="text-xs text-slate-500 font-semibold bg-[#f8f9fa] border border-[#e7e8e9] rounded-xl p-3">
                    Die Mengen pro Größe wählen Sie direkt in der Matrix oben. Ein Logo-Upload gilt für die gesamte Bestellung.
                  </div>
                ) : (product.hideStaffelpreise || isClothingProduct) ? (
                  /* Simple direct input for small individual quantities (Type 1 and Type 2) */
                  <div className="flex items-center gap-3 mt-1">
                    <div className="flex flex-col">
                      <span className="text-xs text-slate-500 font-bold">Menge (Stück):</span>
                    </div>
                    <input
                      type="number"
                      min={product.minQuantity || 1}
                      max={product.maxQuantity || undefined}
                      value={quantity}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || (product.minQuantity || 1);
                        const min = product.minQuantity || 1;
                        const max = product.maxQuantity || 999999;
                        setQuantity(Math.min(max, Math.max(min, val)));
                      }}
                      className="precision-input w-24 text-center py-1.5"
                    />
                    <span className="text-[10px] text-slate-400 font-semibold">
                      Stück (Min. {product.minQuantity || 1}{product.maxQuantity ? `, Max. ${product.maxQuantity}` : ""})
                    </span>
                  </div>
                ) : (
                  /* Standard Bulk Tiers table (Type 3 and Type 4) */
                  <>
                    <div className="border border-[#e7e8e9] rounded-xl overflow-hidden text-xs">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#f8f9fa] border-b border-[#e7e8e9] font-bold text-slate-500">
                            <th className="p-3">
                              <span>Stückzahl</span>
                            </th>
                            <th className="p-3">
                              <span>Stückpreis (Brutto)</span>
                            </th>
                            <th className="p-3 text-right">
                              <span>Gesamtpreis</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e7e8e9]">
                          {(product.isRestrictedQuantities && product.allowedQuantities
                            ? product.allowedQuantities
                            : tierRowQuantities(product.priceTiers, product.minQuantity || 1)
                          ).map((tierQty) => {
                            const prices = getTierPrice(tierQty);
                            return (
                              <tr
                                key={tierQty}
                                onClick={() => setQuantity(tierQty)}
                                className={`hover:bg-primary/5 cursor-pointer transition-colors ${
                                  quantity === tierQty ? "bg-primary/5 font-bold" : ""
                                }`}
                              >
                                <td className="p-3 flex items-center gap-2">
                                  <input
                                    type="radio"
                                    name="qty-tier"
                                    checked={quantity === tierQty}
                                    onChange={() => setQuantity(tierQty)}
                                    className="accent-primary"
                                  />
                                  <span>{tierQty} Stück</span>
                                </td>
                                <td className="p-3">{prices.unit} €</td>
                                <td className="p-3 text-right text-primary">{prices.total} €</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Custom Quantity Input (hidden for restricted quantities like Type 4) */}
                    {!product.isRestrictedQuantities && (
                      <div className="flex items-center gap-3 mt-2">
                        <div className="flex flex-col">
                          <span className="text-xs text-slate-500 font-bold">Individuelle Menge:</span>
                        </div>
                        <input
                          type="number"
                          min={product.minQuantity || 1}
                          max={product.maxQuantity || undefined}
                          value={quantity}
                          onChange={(e) => {
                            const val = parseInt(e.target.value) || (product.minQuantity || 1);
                            const min = product.minQuantity || 1;
                            const max = product.maxQuantity || 999999;
                            setQuantity(Math.min(max, Math.max(min, val)));
                          }}
                          className="precision-input w-24 text-center py-1.5"
                        />
                        <span className="text-[10px] text-slate-400 font-semibold">
                          Stück (Min. {product.minQuantity || 1}{product.maxQuantity ? `, Max. ${product.maxQuantity}` : ""})
                        </span>
                      </div>
                    )}
                  </>
                )}
          </div>
          )}

          {(sections.isVisible("services") || sections.isVisible("shipping")) && (
            <>
              <hr className="border-[#e7e8e9]" />

              {/* Extra Services & Delivery */}
              <div
                className={`grid grid-cols-1 gap-8 ${
                  sections.isVisible("services") && sections.isVisible("shipping") ? "md:grid-cols-2" : ""
                }`}
              >
                {sections.isVisible("services") && (
                <div className="flex flex-col gap-4">
                  <div>
                    <h3 className="text-foreground font-bold text-sm">{sections.numbers.get("services")}. Zusatzleistungen</h3>
                  </div>
                <div className="flex flex-col gap-3">
                  <label className="flex items-center gap-3 text-slate-600 hover:text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={qualityCheck}
                      onChange={(e) => setQualityCheck(e.target.checked)}
                      className="w-4 h-4 rounded border-[#e7e8e9] accent-primary"
                    />
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold">Profi-Druckdatenprüfung (+2,50 €)</span>
                    </div>
                  </label>
                  <label className="flex items-center gap-3 text-slate-600 hover:text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={postInvoice}
                      onChange={(e) => setPostInvoice(e.target.checked)}
                      className="w-4 h-4 rounded border-[#e7e8e9] accent-primary"
                    />
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold">Rechnung per Post erhalten (+1,50 €)</span>
                    </div>
                  </label>
                  {product.hasGrommetsOption && (
                    <label className="flex items-center gap-3 text-slate-600 hover:text-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hasGrommets}
                        onChange={(e) => setHasGrommets(e.target.checked)}
                        className="w-4 h-4 rounded border-[#e7e8e9] accent-primary"
                      />
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold">Umlaufende Metallösen zur Befestigung (+5,00 €)</span>
                      </div>
                    </label>
                  )}
                </div>
              </div>
                )}

                {sections.isVisible("shipping") && (
                <div className="flex flex-col gap-4">
                  <div>
                    <h3 className="text-foreground font-bold text-sm">{sections.numbers.get("shipping")}. Versandoptionen</h3>
                  </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "standard", label: "Standard", desc: "4-5 Tage", price: "0,00 €" },
                    { id: "priority", label: "Express", desc: "2-3 Tage", price: "+15,00 €" },
                  ].map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setDelivery(tier.id as any)}
                      className={`p-3 rounded-xl border text-left flex flex-col justify-between min-h-[75px] cursor-pointer transition-all ${
                        delivery === tier.id
                          ? "bg-primary/5 border-primary"
                          : "border-[#e7e8e9] hover:border-primary"
                      }`}
                    >
                       <span className="text-[10px] font-bold text-foreground block">{tier.label}</span>
                       <div>
                         <span className="text-[10px] text-slate-400 block font-semibold">{tier.desc}</span>
                         <span className="text-[10px] font-bold text-primary">{tier.price}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
                )}
              </div>
            </>
          )}

          {sections.isVisible("upload") && (
            <>
              <hr className="border-[#e7e8e9]" />

              {/* File Upload */}
              <div id="uploader-section" className="flex flex-col gap-4">
                <div>
                  <h3 className="text-foreground font-bold text-sm">
                    {sections.numbers.get("upload")}. {isClothingProduct ? "Logo / Druckdatei hochladen" : "Druckdatei hochladen"}
                  </h3>
                  {isClothingProduct && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Ein Logo-Upload gilt für die gesamte Bestellung (alle ausgewählten Größen). Wenn Sie „Vorder- &amp; Rückseite“ gewählt haben, können Sie unten eine zweite Datei für die Rückseite hinzufügen.
                    </p>
                  )}
                </div>

                {isClothingProduct && (
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Shirt className="w-3.5 h-3.5" />
                    <span>Vorderseite</span>
                  </div>
                )}
                
                {!file ? (
                  <div className="border-2 border-dashed border-[#e7e8e9] rounded-2xl p-8 text-center bg-[#f8f9fa] hover:border-primary hover:bg-[#f3f4f5] transition-colors relative">
                    <input
                      type="file"
                      onChange={handleFileUpload}
                      accept=".pdf,.png,.jpg,.jpeg"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      disabled={isUploading}
                    />
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                        <Upload className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-foreground block">Datei auswählen oder reinziehen</span>
                        <span className="text-[10px] text-slate-400 mt-1 block">PDF, PNG, JPG (max. 100MB)</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-4 rounded-xl bg-primary/5 border border-primary/20">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded bg-primary/10 flex items-center justify-center text-primary">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-foreground block truncate max-w-[250px] md:max-w-[400px]">
                          {file.name}
                        </span>
                        <span className="text-[10px] text-slate-400">{file.size} | Druckdaten bereit</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFile(null)}
                      className="text-xs text-red-500 hover:text-red-600 hover:underline font-bold cursor-pointer"
                    >
                      Entfernen
                    </button>
                  </div>
                )}

                {isUploading && (
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between text-[10px] text-slate-500 font-bold">
                      <div className="flex flex-col">
                        <span>Druckdaten-Check läuft...</span>
                      </div>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="w-full bg-[#f3f4f5] h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-primary h-full transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {fileError && <p className="text-xs text-red-500 font-semibold">{fileError}</p>}

                {isClothingProduct && wantsBackSide && (
                  <div id="back-uploader-section" className="flex flex-col gap-4 pt-2">
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <Shirt className="w-3.5 h-3.5" />
                      <span>Rückseite</span>
                    </div>

                    {!backFile ? (
                      <div className="border-2 border-dashed border-[#e7e8e9] rounded-2xl p-8 text-center bg-[#f8f9fa] hover:border-primary hover:bg-[#f3f4f5] transition-colors relative">
                        <input
                          type="file"
                          onChange={handleBackFileUpload}
                          accept=".pdf,.png,.jpg,.jpeg"
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          disabled={isUploadingBack}
                        />
                        <div className="flex flex-col items-center gap-3">
                          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-foreground block">Rückseiten-Datei hochladen</span>
                            <span className="text-[10px] text-slate-400 mt-1 block">PDF, PNG, JPG (max. 100MB)</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between p-4 rounded-xl bg-primary/5 border border-primary/20">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded bg-primary/10 flex items-center justify-center text-primary">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-foreground block truncate max-w-[250px] md:max-w-[400px]">
                              {backFile.name}
                            </span>
                            <span className="text-[10px] text-slate-400">{backFile.size} | Druckdaten bereit</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBackFile(null)}
                          className="text-xs text-red-500 hover:text-red-600 hover:underline font-bold cursor-pointer"
                        >
                          Entfernen
                        </button>
                      </div>
                    )}

                    {isUploadingBack && (
                      <div className="flex flex-col gap-2">
                        <div className="flex justify-between text-[10px] text-slate-500 font-bold">
                          <span>Druckdaten-Check läuft...</span>
                          <span>{backUploadProgress}%</span>
                        </div>
                        <div className="w-full bg-[#f3f4f5] h-2 rounded-full overflow-hidden">
                          <div className="bg-primary h-full transition-all duration-150" style={{ width: `${backUploadProgress}%` }} />
                        </div>
                      </div>
                    )}

                    {backFileError && <p className="text-xs text-red-500 font-semibold">{backFileError}</p>}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Pricing Engine Summary Box */}
          <div id="pricing-summary" className="p-6 rounded-2xl bg-[#f8f9fa] border border-[#e7e8e9] flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Preis (netto, zzgl. MwSt.)</span>
              <div className="flex items-baseline gap-2">
                <span className="text-xl md:text-2xl font-black text-foreground">{pricing.net.toFixed(2)} €</span>
                <span className="text-xs text-slate-400 font-semibold">Netto</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 font-semibold">
                zzgl. 19% MwSt.: {pricing.vat.toFixed(2)} €
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">Gesamtpreis (inkl. MwSt.)</span>
                <span className="text-base font-extrabold text-foreground">{pricing.gross.toFixed(2)} €</span>
              </div>
            </div>

            <div className="flex flex-col md:flex-row items-center gap-4 w-full md:w-auto">
              <button
                onClick={handleAddToCart}
                type="button"
                disabled={isClothingProduct && (!canAddClothingToCart || selectedVariationOutOfStock)}
                className="w-full md:w-auto flex items-center justify-center gap-3 px-8 py-4 rounded-full bg-[#b40065] hover:bg-[#db1f7f] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-sm hover:shadow-lg transition-all transform active:scale-95 cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4" />
                IN DEN WARENKORB
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Service Badges */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
        {serviceBadges.map((badge, index) => (
          <div
            key={`${badge.title}-${index}`}
            className="bg-white border border-[#e7e8e9] p-6 rounded-2xl flex flex-col gap-2 shadow-sm text-center md:text-left"
          >
            <span className="text-primary text-xs font-bold uppercase tracking-wider block">{badge.title}</span>
            <p className="text-[11px] text-slate-500 leading-relaxed font-semibold">{badge.desc}</p>
          </div>
        ))}
      </div>

      {/* Sticky price bar so price stays visible while configuring */}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#e7e8e9] bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85 shadow-[0_-8px_24px_rgba(0,0,0,0.06)]">
        <div className="max-w-[1400px] mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => document.getElementById("pricing-summary")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className="text-left min-w-0"
            title="Zur Preisübersicht springen"
          >
            <div className="flex items-baseline gap-2">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Preis (netto)</span>
              <span className="text-sm font-extrabold text-foreground">{pricing.net.toFixed(2)} €</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Gesamtpreis (inkl. MwSt.)</span>
              <span className="text-lg md:text-xl font-black text-foreground leading-tight">{pricing.gross.toFixed(2)} €</span>
            </div>
            <div className="text-[10px] text-slate-500 font-semibold truncate">zzgl. 19% MwSt.: {pricing.vat.toFixed(2)} €</div>
          </button>
          <button
            onClick={handleAddToCart}
            type="button"
            disabled={isClothingProduct && (!canAddClothingToCart || selectedVariationOutOfStock)}
            className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#b40065] hover:bg-[#db1f7f] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-sm shadow-sm"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>IN DEN WARENKORB</span>
          </button>
        </div>
      </div>
      <div className="h-24" aria-hidden="true" />

    </div>
    </div>
  );
}
