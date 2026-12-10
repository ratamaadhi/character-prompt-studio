// Generates desktop/build/icon.png (1024x1024) from the "Pita Urut" logo on the app's dark background.
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = resolve(root, "desktop", "build", "icon.png");

const size = 1024;
// Artwork bounds from Logo (src/components/logo.tsx): x 22..233 (211), y 39..212 (173).
const scale = 3.1;
const cx = 22 + 211 / 2;
const cy = 39 + 173 / 2;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill-rule="evenodd">
  <rect width="${size}" height="${size}" fill="#101010" />
  <g transform="translate(${size / 2}, ${size / 2}) scale(${scale}) translate(${-cx}, ${-cy})">
    <path fill="#ffb000" d="M43 77H90V212H43Q22 212 22 191V98Q22 77 43 77ZM44 135V153H68V135Z"/>
    <path fill="#9a9a9a" d="M90 58H159V193H90ZM112 99V117H137V99ZM112 135V153H137V135Z"/>
    <path fill="#ededed" d="M159 39H212Q233 39 233 60V153Q233 174 212 174H159ZM182 61V79H208V61ZM182 97V115H208V97ZM182 133V151H208V133Z"/>
  </g>
</svg>`;

await mkdir(dirname(outPath), { recursive: true });
await sharp(Buffer.from(svg)).resize(size, size).png().toFile(outPath);
console.log(`Wrote ${outPath}`);
