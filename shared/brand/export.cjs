#!/usr/bin/env node
/* Exports every MeetingPlz icon from the "Plz Eyes" logo sources in shared/brand/ (picked by Dai 2026-12-07, concept 10).
 * The mark is never redrawn here: files are only resized, flattened or re-framed for each platform.
 *   shared/art/icon.svg, icon-1024/512/192/32.png, icon-180.png (apple-touch, full-bleed), favicon.ico/.svg, og.png (rendered separately)
 *   shared/art/brand/wordmark*.svg   header/footer logo (background rect removed, transparent)
 *   desktop/src-tauri/icons/          app-1024.png (macOS grid: 824 px squircle on 1024 canvas), tray-color.png, tray-template.png
 *   extension/src/icons/icon16/32/48/128.png
 *   ios/.../AppIcon.appiconset/icon-1024.png (full-bleed square, no alpha; iOS applies its own mask)
 * Usage: node shared/brand/export.cjs   (needs `sharp`, auto-found in ~/.aside/cn-tools or node_modules)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const src = (f) => path.join(__dirname, f);
const out = (...p) => path.join(repo, ...p);

function findSharp() {
  for (const c of ['sharp', path.join(process.env.HOME || '', '.aside/cn-tools/node_modules/sharp')]) { try { return require(c); } catch (e) {} }
  throw new Error('sharp not found');
}
const sharp = findSharp();

const appSvg = fs.readFileSync(src('app-icon.svg'), 'utf8');
// full-bleed variant for platforms that mask the icon themselves (iOS, apple-touch): same art, the squircle-shaped
// background / gloss / edge paths become plain squares (edge highlight dropped, it would sit under the OS mask).
const paths = [...appSvg.matchAll(/<path d="([^"]{200,})"([^>]*)\/>/g)];
let fullSvg = appSvg;
for (const m of paths) {
  if (/stroke=/.test(m[2])) fullSvg = fullSvg.replace(m[0], '');
  else fullSvg = fullSvg.replace(m[0], `<rect width="1024" height="1024"${m[2]}/>`);
}
const svg16 = fs.readFileSync(src('icon-16.svg'), 'utf8');
const svg32 = fs.readFileSync(src('icon-32.svg'), 'utf8');

const png = (svg, size, density = 72) => sharp(Buffer.from(svg), { density: Math.max(72, density * size / 1024) }).resize(size, size).png({ compressionLevel: 9 });

// ICO with embedded PNGs (Vista+ format)
function ico(pngs) {
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length); let off = 6 + dir.length;
  pngs.forEach(({ size, buf }, i) => {
    const o = i * 16; dir.writeUInt8(size >= 256 ? 0 : size, o); dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(buf.length, o + 8); dir.writeUInt32LE(off, o + 12); off += buf.length;
  });
  return Buffer.concat([head, dir, ...pngs.map((p) => p.buf)]);
}

(async () => {
  const written = [];
  const w = async (pipeline, ...p) => { await pipeline.toFile(out(...p)); written.push(p.join('/')); };
  const put = (data, ...p) => { fs.writeFileSync(out(...p), data); written.push(p.join('/')); };

  // shared/art (web app, site, manifest, push notifications, desktop CI source)
  put(appSvg, 'shared/art/icon.svg');
  fs.copyFileSync(src('app-icon-1024.png'), out('shared/art/icon-1024.png')); written.push('shared/art/icon-1024.png');
  await w(png(appSvg, 512), 'shared/art/icon-512.png');
  await w(png(appSvg, 192), 'shared/art/icon-192.png');
  await w(png(fullSvg, 180).flatten({ background: '#FFA53A' }), 'shared/art/icon-180.png');
  fs.copyFileSync(src('icon-32.png'), out('shared/art/icon-32.png')); written.push('shared/art/icon-32.png');
  put(svg32, 'shared/art/favicon.svg');
  put(ico([{ size: 16, buf: fs.readFileSync(src('icon-16.png')) }, { size: 32, buf: fs.readFileSync(src('icon-32.png')) }, { size: 48, buf: await png(appSvg, 48).toBuffer() }]), 'server/public/favicon.ico');

  // wordmarks: drop the full-canvas background rect so they sit on any surface
  fs.mkdirSync(out('shared/art/brand'), { recursive: true });
  const strip = (s) => s.replace(/<rect width="643" height="180" fill="#[0-9A-Fa-f]{6}"\/>/, '');
  put(strip(fs.readFileSync(src('wordmark-light.svg'), 'utf8')), 'shared/art/brand/wordmark.svg');
  put(strip(fs.readFileSync(src('wordmark-dark.svg'), 'utf8')), 'shared/art/brand/wordmark-on-dark.svg');

  // desktop: macOS icon grid (824 px art centred on 1024, Apple template) for the .icns; Windows .ico keeps full size
  const mac824 = await png(appSvg, 824).toBuffer();
  await w(sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: mac824, left: 100, top: 100 }]).png(), 'desktop/src-tauri/icons/app-1024.png');
  await w(png(svg32, 64, 2048), 'desktop/src-tauri/icons/tray-color.png');
  // menu-bar template: the mark's own eyes + brows in black on transparent (macOS tints it); no new drawing
  const inner = svg32.match(/<g transform="translate\(0 0\)[\s\S]*<\/g>(?=<\/svg>)/)[0]
    .replace(/<ellipse cx="(296|728)"[^>]*\/>/g, '').replace(/#2B1608/g, '#000');
  const tmpl = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="2 4 28 24">${inner}</svg>`;
  // eye highlights become holes: alpha = coverage x darkness
  const { data, info } = await sharp(Buffer.from(tmpl), { density: 600 }).resize(44, 44).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) { const lum = data[i] / 255; data[i + 3] = Math.round(data[i + 3] * (1 - lum)); data[i] = data[i + 1] = data[i + 2] = 0; }
  await w(sharp(data, { raw: info }).png(), 'desktop/src-tauri/icons/tray-template.png');

  // Chrome extension
  fs.copyFileSync(src('icon-16.png'), out('extension/src/icons/icon16.png')); written.push('extension/src/icons/icon16.png');
  fs.copyFileSync(src('icon-32.png'), out('extension/src/icons/icon32.png')); written.push('extension/src/icons/icon32.png');
  await w(png(appSvg, 48), 'extension/src/icons/icon48.png');
  await w(png(appSvg, 128), 'extension/src/icons/icon128.png');

  // iOS: single 1024 universal icon, opaque
  await w(png(fullSvg, 1024).flatten({ background: '#FFA53A' }).removeAlpha(), 'ios/MeetingPlz/Assets.xcassets/AppIcon.appiconset/icon-1024.png');

  console.log(written.join('\n'));
})();
