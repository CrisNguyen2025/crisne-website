import fs from "node:fs";
import path from "node:path";

// Load Next.js's bundled `sharp` runtime dynamically so this utility script adds zero extra package.json deps.
const SHARP_PKG = "sharp";
const { default: sharp } = await import(SHARP_PKG);

const ROOT = process.cwd();
const MASTER_PATH = path.join(ROOT, "assets", "brand", "cgent-mark-master.jpg");

const OBSIDIAN_RGB = { r: 7, g: 8, b: 12, alpha: 1 };
const MASTER_BG_FLOOR = [10, 12, 16];
const SPARKLE_PATH =
  "M80 0C80 0 84.2846 41.2925 101.496 58.504C118.707 75.7154 160 80 160 80C160 80 118.707 84.2846 101.496 101.496C84.2846 118.707 80 160 80 160C80 160 75.7154 118.707 58.504 101.496C41.2925 84.2846 0 80 0 80C0 80 41.2925 75.7154 58.504 58.504C75.7154 41.2925 80 0 80 0Z";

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
 * Deterministic subtle monochrome micro-grain overlay that eliminates residual 8-bit display
 * banding on dark radial gradients while keeping PNG output crisp and reproducible.
 */
function createMicroGrainOverlay(width, height, amplitude = 4) {
  const buf = Buffer.alloc(width * height * 4);
  let seed = 133742;
  for (let i = 0; i < width * height; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const shade = ((seed >>> 24) & 255) > 127 ? 255 : 0;
    const alpha = Math.round((((seed >>> 16) & 255) / 255) * amplitude);
    const idx = i * 4;
    buf[idx] = shade;
    buf[idx + 1] = shade;
    buf[idx + 2] = shade;
    buf[idx + 3] = alpha;
  }
  return sharp(buf, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * Spectral Glass Studio backdrop for app icons: deep midnight-indigo obsidian base,
 * top-left cyan key light, lower-right indigo caustic, and soft top specular sheen.
 */
function buildIconStudioBackdropSvg(size, { includeTopSheen = true, includeInnerRing = true } = {}) {
  return Buffer.from(
    `<svg width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">` +
      `<defs>` +
      `<linearGradient id="base" x1="40" y1="0" x2="472" y2="512" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#151D31"/>` +
      `<stop offset="48%" stop-color="#0B0F1B"/>` +
      `<stop offset="100%" stop-color="#06070D"/>` +
      `</linearGradient>` +
      `<radialGradient id="centerLift" cx="256" cy="256" r="210" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#1E293B" stop-opacity="0.34"/>` +
      `<stop offset="100%" stop-color="#07080C" stop-opacity="0"/>` +
      `</radialGradient>` +
      `<radialGradient id="topKey" cx="148" cy="88" r="320" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#38BDF8" stop-opacity="0.22"/>` +
      `<stop offset="45%" stop-color="#6366F1" stop-opacity="0.10"/>` +
      `<stop offset="100%" stop-color="#07080C" stop-opacity="0"/>` +
      `</radialGradient>` +
      `<radialGradient id="botCaustic" cx="400" cy="420" r="280" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#818CF8" stop-opacity="0.18"/>` +
      `<stop offset="48%" stop-color="#0EA5E9" stop-opacity="0.08"/>` +
      `<stop offset="100%" stop-color="#07080C" stop-opacity="0"/>` +
      `</radialGradient>` +
      `<linearGradient id="topSheen" x1="0" y1="0" x2="0" y2="210" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="#E0F2FE" stop-opacity="0.14"/>` +
      `<stop offset="35%" stop-color="#38BDF8" stop-opacity="0.03"/>` +
      `<stop offset="100%" stop-color="#07080C" stop-opacity="0"/>` +
      `</linearGradient>` +
      `</defs>` +
      `<rect width="512" height="512" fill="url(#base)"/>` +
      `<rect width="512" height="512" fill="url(#centerLift)"/>` +
      `<rect width="512" height="512" fill="url(#topKey)"/>` +
      `<rect width="512" height="512" fill="url(#botCaustic)"/>` +
      (includeTopSheen ? `<rect width="512" height="210" fill="url(#topSheen)"/>` : "") +
      (includeInnerRing
        ? `<circle cx="256" cy="256" r="228" fill="none" stroke="#94A3B8" stroke-opacity="0.06" stroke-width="1"/>`
        : "") +
      `</svg>`
  );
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
 * Floor-corrected Screen blend: keeps 100% of the 3B Liquid Glass mark's refraction, speculars,
 * and cyan bloom intact while lifting the flat ~rgb(10,12,16) master void onto the Spectral Glass
 * Studio backdrop without dark halos or clipped highlights.
 */
async function renderStudioSquareFromMaster(
  size,
  zoom = 1.0,
  sharpen = false,
  backdropOptions = {}
) {
  const masterPipe = await renderSquareFromMaster(size, zoom, sharpen);
  const { data: mData } = await masterPipe
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data: bData } = await sharp(buildIconStudioBackdropSvg(size, backdropOptions))
    .resize(size, size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < mData.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const m = mData[i + c];
      const b = bData[i + c];
      const signal = Math.max(0, m - MASTER_BG_FLOOR[c]);
      const blended = b + signal * (1 - b / 255);
      out[i + c] = Math.max(0, Math.min(255, Math.round(blended)));
    }
    out[i + 3] = 255;
  }

  return sharp(out, { raw: { width: size, height: size, channels: 4 } });
}

/**
 * Render a circular RGBA emblem with an anti-aliased clip mask and delicate spectral specular rim
 * so it separates cleanly on both light (#ffffff) and dark (#09090b) surfaces.
 */
async function renderCircularEmblem(
  size,
  zoom = 1.12,
  rimWidth = 1.5,
  sharpen = false,
  useStudioBackdrop = true
) {
  const sourcePipe = useStudioBackdrop
    ? await renderStudioSquareFromMaster(size, zoom, sharpen)
    : await renderSquareFromMaster(size, zoom, sharpen);

  const inner = await sourcePipe.ensureAlpha().png().toBuffer();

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
      `<stop offset="0%" stop-color="#BAE6FD" stop-opacity="0.62"/>` +
      `<stop offset="45%" stop-color="#818CF8" stop-opacity="0.32"/>` +
      `<stop offset="100%" stop-color="#0EA5E9" stop-opacity="0.34"/>` +
      `</linearGradient>` +
      `</defs>` +
      `<circle cx="${half}" cy="${half}" r="${rimRadius}" fill="none" stroke="url(#rim)" stroke-width="${rimWidth}"/>` +
      `</svg>`
  );

  return sharp(clipped)
    .composite([{ input: rimSvg, blend: "over" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Render the static 1200x630 OpenGraph image (Spectral Glass Studio):
 * dual-tone cyan-indigo-violet aurora mesh matching CGent's wordmark, vignette-masked architectural
 * blueprint grid, right-side Liquid Glass refraction arcs, top-specular glass border, and 24-bit
 * truecolor PNG output (zero color banding).
 */
async function renderOgImage() {
  const width = 1200;
  const height = 630;
  const emblemSize = 156;
  const [emblemBuf, grainBuf] = await Promise.all([
    renderCircularEmblem(emblemSize, 1.12, 2.5, false, true),
    createMicroGrainOverlay(width, height, 4),
  ]);

  const bgSvg = Buffer.from(`
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bgBase" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#090D18"/>
          <stop offset="50%" stop-color="#07080C"/>
          <stop offset="100%" stop-color="#080712"/>
        </linearGradient>

        <!-- Dual-tone spectral aurora mesh matching CGent wordmark -->
        <radialGradient id="cyanAurora" cx="960" cy="110" r="540" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0.28"/>
          <stop offset="42%" stop-color="#38BDF8" stop-opacity="0.10"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="violetAurora" cx="840" cy="520" r="460" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.20"/>
          <stop offset="48%" stop-color="#6366F1" stop-opacity="0.08"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="emblemHalo" cx="176" cy="264" r="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.22"/>
          <stop offset="52%" stop-color="#818CF8" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </radialGradient>

        <!-- Vignette-masked architectural blueprint grid -->
        <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
          <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#94A3B8" stroke-opacity="0.14" stroke-width="1"/>
          <circle cx="0" cy="0" r="1.2" fill="#CBD5E1" fill-opacity="0.22"/>
        </pattern>
        <radialGradient id="gridFade" cx="860" cy="240" r="680" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
          <stop offset="58%" stop-color="#ffffff" stop-opacity="0.30"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.04"/>
        </radialGradient>
        <mask id="gridMask">
          <rect width="${width}" height="${height}" fill="url(#gridFade)"/>
        </mask>

        <!-- Translucent obsidian glass card frame & top-left specular bevel -->
        <linearGradient id="cardSurface" x1="36" y1="36" x2="1164" y2="594" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#0F172A" stop-opacity="0.36"/>
          <stop offset="55%" stop-color="#0B0F1A" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#111024" stop-opacity="0.28"/>
        </linearGradient>
        <linearGradient id="cardBorder" x1="36" y1="36" x2="1164" y2="594" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#7DD3FC" stop-opacity="0.42"/>
          <stop offset="28%" stop-color="#818CF8" stop-opacity="0.22"/>
          <stop offset="68%" stop-color="#334155" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="#A855F7" stop-opacity="0.24"/>
        </linearGradient>
        <linearGradient id="topRimHighlight" x1="90" y1="36" x2="860" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0"/>
          <stop offset="32%" stop-color="#BAE6FD" stop-opacity="0.65"/>
          <stop offset="68%" stop-color="#C084FC" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#C084FC" stop-opacity="0"/>
        </linearGradient>

        <!-- Right-side sculptural Liquid Glass concentric arcs -->
        <linearGradient id="arcStroke1" x1="820" y1="80" x2="1150" y2="520" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#7DD3FC" stop-opacity="0.34"/>
          <stop offset="50%" stop-color="#818CF8" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#C084FC" stop-opacity="0.02"/>
        </linearGradient>
        <linearGradient id="arcStroke2" x1="880" y1="130" x2="1160" y2="480" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#E0F2FE" stop-opacity="0.22"/>
          <stop offset="55%" stop-color="#38BDF8" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#818CF8" stop-opacity="0.02"/>
        </linearGradient>
        <linearGradient id="arcFill" x1="860" y1="90" x2="1160" y2="500" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.09"/>
          <stop offset="55%" stop-color="#6366F1" stop-opacity="0.05"/>
          <stop offset="100%" stop-color="#07080C" stop-opacity="0"/>
        </linearGradient>

        <clipPath id="cardClip">
          <rect x="36" y="36" width="1128" height="558" rx="28"/>
        </clipPath>

        <linearGradient id="wordmark" x1="292" y1="220" x2="570" y2="290" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#F0F9FF"/>
          <stop offset="32%" stop-color="#38BDF8"/>
          <stop offset="68%" stop-color="#818CF8"/>
          <stop offset="100%" stop-color="#C084FC"/>
        </linearGradient>
        <linearGradient id="dividerGrad" x1="96" y1="472" x2="1104" y2="472" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.32"/>
          <stop offset="45%" stop-color="#334155" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#6366F1" stop-opacity="0.18"/>
        </linearGradient>
      </defs>

      <!-- Studio obsidian canvas -->
      <rect width="${width}" height="${height}" fill="url(#bgBase)"/>
      <rect width="${width}" height="${height}" fill="url(#cyanAurora)"/>
      <rect width="${width}" height="${height}" fill="url(#violetAurora)"/>
      <rect width="${width}" height="${height}" fill="url(#emblemHalo)"/>
      <rect width="${width}" height="${height}" fill="url(#grid)" mask="url(#gridMask)"/>

      <!-- Glass inner container & clipped right-side refraction motif -->
      <rect x="36" y="36" width="1128" height="558" rx="28" fill="url(#cardSurface)"/>
      <g clip-path="url(#cardClip)">
        <circle cx="1075" cy="272" r="265" fill="url(#arcFill)" stroke="url(#arcStroke1)" stroke-width="1.5"/>
        <circle cx="1075" cy="272" r="196" fill="none" stroke="url(#arcStroke2)" stroke-width="1.25"/>
        <circle cx="1075" cy="272" r="128" fill="none" stroke="#38BDF8" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="6 8"/>
        <circle cx="1145" cy="360" r="180" fill="none" stroke="#818CF8" stroke-opacity="0.16" stroke-width="1.2"/>
        <path d="M 740 36 L 860 36 L 620 594 L 500 594 Z" fill="#E0F2FE" fill-opacity="0.018"/>
      </g>

      <!-- Outer architectural glass card border + top specular hairline -->
      <rect x="36" y="36" width="1128" height="558" rx="28" fill="none" stroke="url(#cardBorder)" stroke-width="1.5"/>
      <line x1="90" y1="36.75" x2="860" y2="36.75" stroke="url(#topRimHighlight)" stroke-width="1.5"/>

      <!-- Eyebrow pill -->
      <rect x="294" y="138" width="272" height="32" rx="16" fill="#0F172A" fill-opacity="0.72" stroke="#38BDF8" stroke-opacity="0.30" stroke-width="1"/>
      <circle cx="314" cy="154" r="4" fill="#38BDF8"/>
      <text x="328" y="159" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="14" font-weight="600" letter-spacing="1.4" fill="#BAE6FD">KNOWLEDGE WORKSPACE</text>

      <!-- Wordmark & Magic UI-inspired AI Agent micro-sparkles -->
      <text x="292" y="266" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif" font-size="94" font-weight="700" letter-spacing="-2.6" fill="url(#wordmark)">CGent</text>
      <g transform="translate(556 184) scale(0.19)"><path d="${SPARKLE_PATH}" fill="#38BDF8"/></g>
      <g transform="translate(582 216) scale(0.11)"><path d="${SPARKLE_PATH}" fill="#C084FC"/></g>
      <g transform="translate(288 186) scale(0.10)"><path d="${SPARKLE_PATH}" fill="#818CF8"/></g>

      <!-- Editorial subtitle -->
      <text x="294" y="324" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="27" font-weight="400" fill="#CBD5E1">Topics, Lessons &amp; Technical News — distilled with AI.</text>
      <text x="294" y="362" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="21" font-weight="400" fill="#64748B">Structured roadmaps, curated feeds, and personal knowledge retrieval.</text>

      <!-- Divider -->
      <line x1="96" y1="472" x2="1104" y2="472" stroke="url(#dividerGrad)" stroke-width="1.5"/>

      <!-- Footer pills -->
      <g font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', system-ui, sans-serif" font-size="18" font-weight="500">
        <rect x="96" y="502" width="102" height="36" rx="18" fill="#0F172A" fill-opacity="0.7" stroke="#334155" stroke-width="1"/>
        <circle cx="115" cy="520" r="4" fill="#38BDF8"/>
        <text x="128" y="526" fill="#E2E8F0">Topics</text>

        <rect x="210" y="502" width="114" height="36" rx="18" fill="#0F172A" fill-opacity="0.7" stroke="#334155" stroke-width="1"/>
        <circle cx="229" cy="520" r="4" fill="#818CF8"/>
        <text x="242" y="526" fill="#E2E8F0">Lessons</text>

        <rect x="336" y="502" width="90" height="36" rx="18" fill="#0F172A" fill-opacity="0.7" stroke="#334155" stroke-width="1"/>
        <circle cx="355" cy="520" r="4" fill="#C084FC"/>
        <text x="368" y="526" fill="#E2E8F0">Cbot</text>

        <rect x="438" y="502" width="94" height="36" rx="18" fill="#0F172A" fill-opacity="0.7" stroke="#334155" stroke-width="1"/>
        <circle cx="457" cy="520" r="4" fill="#38BDF8"/>
        <text x="470" y="526" fill="#E2E8F0">News</text>
      </g>

      <text x="1104" y="528" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" font-weight="500" fill="#94A3B8">crisne.blog</text>
    </svg>
  `);

  return sharp(bgSvg)
    .composite([
      { input: emblemBuf, left: 96, top: 184 },
      { input: grainBuf, blend: "overlay" },
    ])
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function main() {
  if (!fs.existsSync(MASTER_PATH)) {
    throw new Error(`Missing brand master image at ${MASTER_PATH}`);
  }

  // 1. Circular PWA icons (any) + app/icon.png with Spectral Glass Studio depth
  const icon512 = await renderCircularEmblem(512, 1.12, 3, false, true);
  const icon192 = await renderCircularEmblem(192, 1.12, 1.5, true, true);

  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-512.png"), icon512);
  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-192.png"), icon192);
  fs.writeFileSync(path.join(ROOT, "app", "icon.png"), icon192);

  // 2. Full-bleed Maskable Android icon (512x512 RGB, keeps full ~20% safe zone; seamless studio backdrop)
  const maskable512 = await (
    await renderStudioSquareFromMaster(512, 1.0, false, {
      includeTopSheen: true,
      includeInnerRing: false,
    })
  )
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(path.join(ROOT, "public", "pwa-icon-maskable-512.png"), maskable512);

  // 3. Full-bleed Apple Touch Icon (180x180 RGB, slight optical fill for iOS squircle + studio depth)
  const apple180 = await (
    await renderStudioSquareFromMaster(180, 1.06, true, {
      includeTopSheen: true,
      includeInnerRing: false,
    })
  )
    .flatten({ background: OBSIDIAN_RGB })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(path.join(ROOT, "public", "apple-icon.png"), apple180);

  // 4. Multi-resolution Favicon ICO (16, 32, 48) — keeps deep high-contrast obsidian at tiny sizes
  const icoEntries = [];
  for (const size of [16, 32, 48]) {
    const png = await renderCircularEmblem(size, 1.18, size >= 32 ? 1 : 0, true, size >= 32);
    icoEntries.push({ size, png });
  }
  const icoBuf = buildIcoBuffer(icoEntries);
  fs.writeFileSync(path.join(ROOT, "app", "favicon.ico"), icoBuf);

  // 5. Static OpenGraph image (1200x630 truecolor RGB — zero banding)
  const ogBuf = await renderOgImage();
  fs.writeFileSync(path.join(ROOT, "public", "og-image.png"), ogBuf);

  console.log("Generated CGent Spectral Glass Studio brand assets from assets/brand/cgent-mark-master.jpg:");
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
