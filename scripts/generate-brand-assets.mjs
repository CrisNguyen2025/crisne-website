import fs from "node:fs";
import path from "node:path";

// Load Next.js's bundled `sharp` runtime dynamically so this utility script adds zero extra package.json deps.
const SHARP_PKG = "sharp";
const { default: sharp } = await import(SHARP_PKG);

const ROOT = process.cwd();
const MASTER_PATH = path.join(ROOT, "assets", "brand", "cgent-mark-master.jpg");

const OBSIDIAN_HEX = "#07080C";
const OBSIDIAN_RGB = { r: 7, g: 8, b: 12, alpha: 1 };

/**
 * Pack an array of PNG buffers (with their square sizes) into a valid multi-size Windows ICO container.
 * Modern browsers and OS shells decode embedded PNG entries natively inside `.ico` files.
 */
function buildIcoBuffer(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirSize = entries.length * 16;
  let offset = 6 + dirSize;
  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 means 256)
    dir.writeUInt8(size >= 256 ? 0 : size, 1); // height
    dir.writeUInt8(0, 2); // color palette
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

/**
 * Center-crop the 1024x1024 master by a gentle optical scale factor (>1 zooms in slightly)
 * and resize to `size x size`.
 */
async function renderSquareFromMaster(size, zoom = 1.0, sharpen = false) {
  const meta = await sharp(MASTER_PATH).metadata();
  const base = Math.min(meta.width ?? 1024, meta.height ?? 1024);
  const crop = Math.round(base / zoom);
  const offset = Math.floor((base - crop) / 2);

  let pipeline = sharp(MASTER_PATH)
    .extract({ left: offset, top: offset, width: crop, height: crop })
    .resize(size, size, { kernel: sharp.kernel.lanczos3 });

  if (sharpen) {
    pipeline = pipeline.sharpen({ sigma: 0.65, m1: 0.8, m2: 0.4 });
  }
  return pipeline;
}

/**
 * Render a circular RGBA emblem with an anti-aliased clip mask and delicate specular rim
 * so it separates cleanly on both light (#ffffff) and dark (#09090b) surfaces.
 */
async function renderCircularEmblem(size, zoom = 1.12, rimWidth = 1.5, sharpen = false) {
  const inner = await (await renderSquareFromMaster(size, zoom, sharpen))
    .ensureAlpha()
    .toBuffer();

  const half = size / 2;
  const maskSvg = Buffer.from(
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<circle cx="${half}" cy="${half}" r="${half}" fill="#ffffff"/>` +
      `</svg>`
  );

  const clipped = await sharp(inner)
    .composite([{ input: maskSvg, blend: "dest-in" }])
    .png()
    .toBuffer();

  if (rimWidth <= 0) {
    return clipped;
  }

  const rimRadius = half - rimWidth / 2;
  const rimSvg = Buffer.from(
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<defs>` +
      `<linearGradient id="rim" x1="0" y1="0" x2="${size}" y2="${size}" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#7DD3FC" stop-opacity="0.46"/>` +
      `<stop offset="48%" stop-color="#334155" stop-opacity="0.34"/>` +
      `<stop offset="100%" stop-color="#0EA5E9" stop-opacity="0.28"/>` +
      `</linearGradient>` +
      `</defs>` +
      `<circle cx="${half}" cy="${half}" r="${rimRadius}" fill="none" stroke="url(#rim)" stroke-width="${rimWidth}"/>` +
      `</svg>`
  );

  return sharp(clipped)
    .composite([{ input: rimSvg, blend: "over" }])
    .png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 })
    .toBuffer();
}

/**
 * Render the static 1200x630 OpenGraph image compositing the real 3B Liquid Glass emblem
 * over CGent's obsidian architectural grid and clean typography.
 */
async function renderOgImage() {
  const width = 1200;
  const height = 630;
  const emblemSize = 168;
  const emblemBuf = await renderCircularEmblem(emblemSize, 1.12, 2, false);

  const bgSvg = Buffer.from(`
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#94A3B8" stroke-opacity="0.06" stroke-width="1"/>
        </pattern>
        <radialGradient id="topGlow" cx="900" cy="110" r="460" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0.24"/>
          <stop offset="52%" stop-color="#38BDF8" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="markGlow" cx="182" cy="248" r="190" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="wordmark" x1="296" y1="210" x2="555" y2="275" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#E0F2FE"/>
          <stop offset="34%" stop-color="#38BDF8"/>
          <stop offset="68%" stop-color="#818CF8"/>
          <stop offset="100%" stop-color="#C084FC"/>
        </linearGradient>
      </defs>

      <rect width="${width}" height="${height}" fill="${OBSIDIAN_HEX}"/>
      <rect width="${width}" height="${height}" fill="url(#grid)"/>
      <rect width="${width}" height="${height}" fill="url(#topGlow)"/>
      <rect width="${width}" height="${height}" fill="url(#markGlow)"/>

      <!-- Outer architectural card border -->
      <rect x="36" y="36" width="1128" height="558" rx="28" fill="none" stroke="#1E293B" stroke-width="1.5"/>

      <!-- Wordmark & Magic UI-inspired AI Agent micro-sparkles -->
      <text x="296" y="254" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif" font-size="88" font-weight="700" letter-spacing="-2.4" fill="url(#wordmark)">CGent</text>
      <g transform="translate(544 176) scale(0.18)">
        <path d="M80 0C80 0 84.2846 41.2925 101.496 58.504C118.707 75.7154 160 80 160 80C160 80 118.707 84.2846 101.496 101.496C84.2846 118.707 80 160 80 160C80 160 75.7154 118.707 58.504 101.496C41.2925 84.2846 0 80 0 80C0 80 41.2925 75.7154 58.504 58.504C75.7154 41.2925 80 0 80 0Z" fill="#38BDF8"/>
      </g>
      <g transform="translate(568 206) scale(0.11)">
        <path d="M80 0C80 0 84.2846 41.2925 101.496 58.504C118.707 75.7154 160 80 160 80C160 80 118.707 84.2846 101.496 101.496C84.2846 118.707 80 160 80 160C80 160 75.7154 118.707 58.504 101.496C41.2925 84.2846 0 80 0 80C0 80 41.2925 75.7154 58.504 58.504C75.7154 41.2925 80 0 80 0Z" fill="#C084FC"/>
      </g>
      <g transform="translate(292 178) scale(0.10)">
        <path d="M80 0C80 0 84.2846 41.2925 101.496 58.504C118.707 75.7154 160 80 160 80C160 80 118.707 84.2846 101.496 101.496C84.2846 118.707 80 160 80 160C80 160 75.7154 118.707 58.504 101.496C41.2925 84.2846 0 80 0 80C0 80 41.2925 75.7154 58.504 58.504C75.7154 41.2925 80 0 80 0Z" fill="#818CF8"/>
      </g>
      <text x="298" y="314" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="27" font-weight="400" fill="#94A3B8">Knowledge Workspace · Topics, Lessons &amp; Technical News</text>

      <!-- Divider -->
      <line x1="96" y1="496" x2="1104" y2="496" stroke="#1E293B" stroke-width="1.5"/>

      <!-- Footer -->
      <circle cx="106" cy="542" r="5" fill="#38BDF8"/>
      <text x="124" y="550" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="22" font-weight="600" fill="#E2E8F0">Topics · Lessons · Cbot · News</text>
      <text x="1104" y="550" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" font-weight="500" fill="#64748B">crisne.blog</text>
    </svg>
  `);

  return sharp(bgSvg)
    .composite([{ input: emblemBuf, left: 96, top: 164 }])
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 })
    .toBuffer();
}

async function main() {
  if (!fs.existsSync(MASTER_PATH)) {
    throw new Error(`Missing brand master image at ${MASTER_PATH}`);
  }

  // 1. Circular PWA icons (any) + app/icon.png
  const icon512 = await renderCircularEmblem(512, 1.12, 3, false);
  const icon192 = await renderCircularEmblem(192, 1.12, 1.5, true);

  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-512.png"), icon512);
  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-192.png"), icon192);
  fs.writeFileSync(path.join(ROOT, "app", "icon.png"), icon192);

  // 2. Full-bleed Maskable Android icon (512x512 RGB, keeps full ~20% safe zone)
  const maskable512 = await (await renderSquareFromMaster(512, 1.0, false))
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 })
    .toBuffer();
  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-maskable-512.png"), maskable512);

  // 3. Full-bleed Apple Touch Icon (180x180 RGB, slight optical fill for iOS squircle)
  const apple180 = await (await renderSquareFromMaster(180, 1.06, true))
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9, palette: true, quality: 92, effort: 10 })
    .toBuffer();
  fs.writeFileSync(path.join(ROOT, "public", "apple-icon.png"), apple180);

  // 4. Multi-resolution Favicon ICO (16, 32, 48) — zooms slightly tighter (1.18x) for crispness at 16px
  const icoEntries = [];
  for (const size of [16, 32, 48]) {
    const png = await renderCircularEmblem(size, 1.18, size >= 32 ? 1 : 0, true);
    icoEntries.push({ size, png });
  }
  const icoBuf = buildIcoBuffer(icoEntries);
  fs.writeFileSync(path.join(ROOT, "app", "favicon.ico"), icoBuf);

  // 5. Static OpenGraph image (1200x630 RGB)
  const ogBuf = await renderOgImage();
  fs.writeFileSync(path.join(ROOT, "public", "og-image.png"), ogBuf);

  console.log("Generated CGent brand assets successfully from assets/brand/cgent-mark-master.jpg:");
  for (const rel of [
    "public/pwa-icon-192.png",
    "public/pwa-icon-512.png",
    "public/pwa-icon-maskable-512.png",
    "public/apple-icon.png",
    "public/og-image.png",
    "app/icon.png",
    "app/favicon.ico",
  ]) {
    const stat = fs.statSync(path.join(ROOT, rel));
    console.log(`  - ${rel} (${(stat.size / 1024).toFixed(1)} KB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
