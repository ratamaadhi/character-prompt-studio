import type { Analysis } from "../reverse.ts";

/** A food poster: an object leads, and its lettering, badge and garnish depend on it. */
export const posterAnalysis: Analysis = {
  kind: "poster", lead: "object", format: "vertical 4:5", medium: "cut-out photography over flat graphics",
  signature: ["giant repeated cream capitals behind the main element", "saturated orange ground"],
  style: { composition: "main element right of centre", camera: "", lighting: "bright studio light", color: "vivid orange", texture: "smooth flat vectors", mood: "energetic" },
  fields: [
    { key: "dish", label: "Produk utama", kind: "object", original: "seafood fried rice in a dark bowl", treatment: "a large cut-out of {X}, right of centre" },
    { key: "headline", label: "Judul", kind: "text", original: "NASI\nGORENG", treatment: 'a stacked headline reading "{X}" in the upper left' },
    { key: "price", label: "Harga", kind: "text", original: "25K", treatment: 'a price reading "{X}" in a speech bubble' },
  ],
  details: [
    { kind: "prop", original: "fried egg and shrimp", treatment: "{X} on top of the main element", belongsTo: "dish" },
    { kind: "text", original: "ORDER NOW", treatment: 'a pill button reading "{X}"', belongsTo: "" },
    { kind: "brand", original: "Warung Jaya", treatment: 'a small badge reading "{X}"', belongsTo: "" },
  ],
  avoid: ["muted background colors"], warnings: [], refusal: null,
};
