// Renders the PNG app icons and the Open Graph social card from hand-made SVG
// using headless Chromium (Playwright). Output is checked in under public/.
// Run: pnpm --filter @knock-twice/web assets
import { readFileSync, writeFileSync } from 'node:fs';
import { launch } from './launch.mjs';

const pub = new URL('../public/', import.meta.url);
const favicon = readFileSync(new URL('icons/favicon.svg', pub), 'utf8');
const font = (file) => `data:font/woff2;base64,${readFileSync(new URL(`fonts/${file}`, pub)).toString('base64')}`;

const iconHtml = (size, maskable) => `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${maskable ? 'radial-gradient(circle at 50% 40%,#2a1d12,#0b0908 70%)' : 'transparent'};${maskable ? '' : 'border-radius:22%;background:radial-gradient(circle at 50% 40%,#2a1d12,#0b0908 70%);'}">
<div style="width:${maskable ? size * 0.62 : size * 0.8}px;height:${maskable ? size * 0.62 : size * 0.8}px">${favicon.replace('<svg ', '<svg width="100%" height="100%" ')}</div>
</div></body></html>`;

const ogHtml = `<!doctype html><html><head><style>
@font-face{font-family:F;src:url(${font('fraunces-latin-144-italic.woff2')});font-style:italic}
@font-face{font-family:F;src:url(${font('fraunces-latin-144-normal.woff2')})}
@font-face{font-family:M;src:url(${font('jetbrains-mono-latin-variable.woff2')})}
@font-face{font-family:A;src:url(${font('archivo-latin-variable.woff2')})}
body{margin:0;width:1200px;height:630px;overflow:hidden;background:#0b0908;color:#f1e6cc;font-family:A}
.wrap{position:relative;width:1200px;height:630px;background:
radial-gradient(ellipse 60% 70% at 78% 40%,rgba(255,179,92,.18),transparent 60%),
radial-gradient(ellipse 50% 60% at 10% 90%,rgba(168,255,224,.12),transparent 65%),#0b0908}
.copy{position:absolute;left:80px;top:70px;width:700px}
.eye{font-family:M;letter-spacing:.2em;font-size:22px;color:#a8ffe0;text-transform:uppercase}
h1{font-family:F;font-weight:400;font-size:96px;line-height:.95;margin:22px 0 0;letter-spacing:-.02em}
h1 em{display:block;font-style:italic;color:#d6ae64}
p{font-size:27px;line-height:1.4;color:#cdbf9f;margin:26px 0 0;width:620px}
.morse{position:absolute;left:80px;bottom:40px;font-family:M;font-size:22px;letter-spacing:.35em;color:#8d6a2f}
.mark{position:absolute;right:90px;top:120px;width:360px;height:360px;filter:drop-shadow(0 0 60px rgba(168,255,224,.35))}
.ring{position:absolute;right:60px;top:90px;width:420px;height:420px;border-radius:50%;border:1px solid rgba(214,174,100,.35)}
.ring2{position:absolute;right:20px;top:50px;width:500px;height:500px;border-radius:50%;border:1px dashed rgba(214,174,100,.2)}
</style></head><body><div class="wrap">
<div class="ring2"></div><div class="ring"></div>
<div class="mark">${favicon.replace('<svg ', '<svg width="100%" height="100%" ')}</div>
<div class="copy"><div class="eye">A seance for the senses</div>
<h1>Knock twice <em>if you can hear me.</em></h1>
<p>Speech becomes Morse you can feel. Taps come back as a voice.</p></div>
<div class="morse">-.- -. --- -.-. -.- / - .-- .. -.-. .</div>
</div></body></html>`;

const browser = await launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const shots = [
    ['icons/icon-192.png', 192, false],
    ['icons/icon-512.png', 512, false],
    ['icons/icon-maskable-512.png', 512, true],
    ['icons/apple-touch-icon.png', 180, true],
  ];
  for (const [file, size, maskable] of shots) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(iconHtml(size, maskable));
    writeFileSync(new URL(file, pub), await page.screenshot({ omitBackground: !maskable, clip: { x: 0, y: 0, width: size, height: size } }));
  }
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(ogHtml);
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(new URL('og-image.png', pub), await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } }));
  console.log('rendered icons and og-image.png');
} finally {
  await browser.close();
}
