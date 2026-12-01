// Renders the Android 12+ splash screen images (also used by the compat library on older
// versions) into android/app/src/main/res: the favicon tile as the centre icon and a
// "Clippr" wordmark as the branding image. Run with `npm run icons`.
import sharp from "sharp";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const res = `${root}android/app/src/main/res`;
const favicon = readFileSync(`${root}../frontend/public/favicon.svg`, "utf8");
const inner = favicon.replace(/<svg[^>]*>/, "").replace("</svg>", "");
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

// Icon: 288dp canvas, of which the centre 192dp circle is shown. A 128dp tile fits inside it.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 288 288">
  <g transform="translate(80 80) scale(4)">${inner}</g></svg>`;
// Branding: 200x80dp, shown near the bottom of the screen.
const brand = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80">
  <text x="100" y="50" text-anchor="middle" font-family="Inter, sans-serif" font-weight="700"
    font-size="30" letter-spacing="-0.5" fill="#E8E8EE">Clippr</text></svg>`;

for (const [name, scale] of Object.entries(densities)) {
  const dir = `${res}/drawable-${name}`;
  mkdirSync(dir, { recursive: true });
  await sharp(Buffer.from(icon), { density: 72 * scale }).resize(288 * scale, 288 * scale).png().toFile(`${dir}/splash_icon.png`);
  await sharp(Buffer.from(brand), { density: 72 * scale }).resize(200 * scale, 80 * scale).png().toFile(`${dir}/splash_branding.png`);
}
console.log("Wrote splash_icon.png and splash_branding.png");
