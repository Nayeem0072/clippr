// Renders the source images @capacitor/assets needs (assets/*.png) from the
// web favicon, so the app icon and splash match the site. Run with
// `npm run icons` (which calls this first), then commit android/app/src/main/res.
import sharp from "sharp";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const favicon = readFileSync(`${root}../frontend/public/favicon.svg`, "utf8");
mkdirSync(`${root}assets`, { recursive: true });

// The favicon's paper glyph, without the rounded gradient tile.
const glyph = favicon
  .replace(/<rect[^>]*\/>/, "")
  .replace(/<defs>[\s\S]*<\/defs>/, "");
const gradient = `<defs><linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0%" stop-color="#00C4FF"/><stop offset="100%" stop-color="#0080FF"/></linearGradient></defs>`;

const png = (svg, file, size) =>
  sharp(Buffer.from(svg)).resize(size, size).png().toFile(`${root}assets/${file}`);

// Legacy (non-adaptive) icon: the favicon as-is.
await png(favicon, "icon-only.png", 1024);
// Adaptive icon: gradient background + glyph scaled into the 66% safe zone.
await png(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">${gradient}<rect width="1" height="1" fill="url(#grad)"/></svg>`,
  "icon-background.png",
  1024,
);
await png(
  glyph.replace('viewBox="0 0 32 32"', 'viewBox="-8 -8 48 48"'),
  "icon-foreground.png",
  1024,
);
// Splash: small favicon on the dark app background.
const splash = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2732 2732">
  <rect width="2732" height="2732" fill="${bg}"/>
  <g transform="translate(1166 1166) scale(12.5)">${favicon.replace(/<\?xml[^>]*>/, "").replace(/<svg[^>]*>/, "").replace("</svg>", "")}</g></svg>`;
await sharp(Buffer.from(splash("#0d1117"))).png().toFile(`${root}assets/splash.png`);
await sharp(Buffer.from(splash("#0d1117"))).png().toFile(`${root}assets/splash-dark.png`);
console.log("Wrote assets/*.png");
