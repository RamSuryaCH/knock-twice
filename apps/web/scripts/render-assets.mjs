// Renders the PNG app icons and the Open Graph social card from hand-made SVG
// using headless Chromium (Playwright). Output is checked in under public/.
// Run: pnpm --filter @knock-twice/web assets
import { readFileSync, writeFileSync } from 'node:fs';
import { launch } from './launch.mjs';

const pub = new URL('../public/', import.meta.url);
const favicon = readFileSync(new URL('icons/favicon.svg', pub), 'utf8');
const font = (file) => `data:font/woff2;base64,${readFileSync(new URL(`fonts/${file}`, pub)).toString('base64')}`;

const iconHtml = (size, maskable) => `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${maskable ? 'radial-gradient(circle at 50% 40%,#2a1438,#08060d 70%)' : 'transparent'};${maskable ? '' : 'border-radius:22%;background:radial-gradient(circle at 50% 40%,#2a1438,#08060d 70%);'}">
<div style="width:${maskable ? size * 0.62 : size * 0.8}px;height:${maskable ? size * 0.62 : size * 0.8}px">${favicon.replace('<svg ', '<svg width="100%" height="100%" ')}</div>
</div></body></html>`;

const ogHtml = `<!doctype html><html><head><style>
@font-face{font-family:G;src:url(${font('grenze-gotisch-latin-variable.woff2')});font-weight:100 900}
@font-face{font-family:F;src:url(${font('fraunces-latin-144-italic.woff2')});font-style:italic}
@font-face{font-family:M;src:url(${font('jetbrains-mono-latin-variable.woff2')})}
@font-face{font-family:A;src:url(${font('archivo-latin-variable.woff2')})}
body{margin:0;width:1200px;height:630px;overflow:hidden;color:#f4ecdc;font-family:A}
.wrap{position:relative;width:1200px;height:630px;overflow:hidden;background:
radial-gradient(circle at 930px 170px,rgba(255,226,170,.32) 0,rgba(255,170,90,.12) 120px,transparent 260px),
linear-gradient(180deg,#06040b 0%,#120a1f 55%,#2a1030 100%)}
.moon{position:absolute;left:840px;top:80px;width:180px;height:180px;border-radius:50%;
background:radial-gradient(circle at 40% 38%,#fff7e2,#f2e4c2 55%,#cbb98f 100%);box-shadow:0 0 80px rgba(255,220,160,.45)}
.moon:before{content:'';position:absolute;left:46px;top:58px;width:36px;height:30px;border-radius:50%;background:rgba(160,140,110,.35)}
.moon:after{content:'';position:absolute;left:104px;top:104px;width:26px;height:22px;border-radius:50%;background:rgba(160,140,110,.3)}
.copy{position:absolute;left:80px;top:70px;width:760px}
.eye{font-family:M;letter-spacing:.2em;font-size:20px;color:#c2ffd6;text-transform:uppercase}
h1{font-family:G;font-weight:600;font-size:132px;line-height:.9;margin:22px 0 0;text-shadow:0 0 50px rgba(255,143,58,.4)}
h1 em{display:block;font-family:F;font-weight:400;font-style:italic;font-size:76px;margin-top:6px;color:#ff8f3a}
p{font-size:26px;line-height:1.4;color:#d2c7b4;margin:24px 0 0;width:640px}
.hill{position:absolute;left:0;right:0;bottom:0;height:120px}
.morse{position:absolute;right:60px;bottom:30px;font-family:M;font-size:20px;letter-spacing:.35em;color:#ffb45e}
</style></head><body><div class="wrap">
<div class="moon"></div>
<svg class="hill" viewBox="0 0 1200 120" preserveAspectRatio="none" overflow="visible"><path d="M0 70 C 200 40 380 60 560 48 C 740 36 900 70 1200 52 L1200 120 L0 120Z" fill="#050309"/>
<g fill="#050309"><rect x="700" y="-10" width="90" height="70"/><path d="M690 -6 L745 -50 L800 -6Z"/></g>
<rect x="715" y="10" width="12" height="16" fill="#ffb648"/><rect x="760" y="10" width="12" height="16" fill="#ffd27a"/></svg>
<div class="copy"><div class="eye">Kiroween 2026 &middot; A seance for the senses</div>
<h1>Knock twice <em>if you can hear me.</em></h1>
<p>Speech becomes Morse you can feel. Taps come back as a voice. Built for deafblind conversation.</p></div>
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
