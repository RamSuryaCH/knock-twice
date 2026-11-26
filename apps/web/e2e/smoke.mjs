// Browser smoke test against a running production server (it serves the built
// web app). Checks every main screen with axe-core, runs the tutorial and the
// judge tour, pairs two browser contexts end to end, verifies reduced motion,
// and writes screenshots to docs/screenshots/.
//
//   NODE_ENV=production PORT=8799 node apps/server/dist/index.js &
//   BASE_URL=http://localhost:8799 node apps/web/e2e/smoke.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from '../scripts/launch.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:8799';
const SINGLE = process.env.KT_PW_SINGLE_PROCESS === '1';
const shots = new URL('../../../docs/screenshots/', import.meta.url);
mkdirSync(shots, { recursive: true });
const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures += 1;
};

async function axe(page, label) {
  // evaluate() is not subject to the page CSP, unlike an injected <script>.
  await page.evaluate(axeSource);
  const result = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.length} node(s) ${v.nodes[0]?.target?.join(' ')}`);
  });
  check(result.length === 0, `axe ${label}${result.length ? `\n      ${result.join('\n      ')}` : ''}`);
}

const shot = (page, name) => page.screenshot({ path: new URL(`${name}.png`, shots).pathname });

async function key(page, ms) {
  await page.keyboard.down(' ');
  await page.waitForTimeout(ms);
  await page.keyboard.up(' ');
}

/**
 * Wait until the page has painted two idle frames. Synthetic key events take
 * their timeStamp when the renderer gets to them, so a press sent while the
 * main thread is busy (lazy chunks, the 3D scene) can arrive with key down
 * and key up stamped together and be dropped as contact bounce. Real input
 * is stamped by the OS, so this only affects automation.
 */
async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 50));
        idle(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), { timeout: 2000 });
      }),
  );
}

const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // Landing
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  check((await page.locator('h1').textContent())?.includes('Knock twice') === true, 'landing renders');
  await page.waitForTimeout(2500);
  await shot(page, '01-landing');
  await page.screenshot({ path: new URL('01-landing-full.png', shots).pathname, fullPage: true });
  await axe(page, 'landing');

  // Tutorial: knock E with the Space key
  await page.goto(`${BASE}/tutorial`, { waitUntil: 'networkidle' });
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.waitForTimeout(600);
  // Playwright adds about 80 ms between key down and key up, so a 90 ms hold
  // lands near 170 ms: on the dot/dash boundary (sqrt(3) units, 173 ms at
  // 12 WPM). Ask for 30 ms so the real press is a clear dot.
  const knockedE = () =>
    page.waitForFunction(() => document.querySelector('.lesson-result')?.textContent?.includes('You knocked E') === true, null, { timeout: 4000 }).then(() => true, () => false);
  await settle(page);
  await key(page, 30);
  // The decoder commits a letter after a letter gap (about 1 s at the starting speed), so wait for it.
  let passedE = await knockedE();
  if (!passedE && (await page.locator('.tappad-draft').first().textContent())?.trim() === 'Tap') {
    // The press never registered (see settle()); knock once more and say so.
    console.log('NOTE  tutorial press was dropped as bounce by a busy renderer; retried once');
    await settle(page);
    await key(page, 30);
    passedE = await knockedE();
  }
  check(passedE, `tutorial lesson 1 passes with Space (decoded ${JSON.stringify(await page.locator('.tappad-draft').first().textContent())})`);
  await shot(page, '02-tutorial');
  await axe(page, 'tutorial');

  // Judge tour, with simulated taps
  await page.goto(`${BASE}/tour`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Send it as touch' }).click();
  await page.waitForTimeout(2200);
  await shot(page, '03-tour-feel');
  await page.getByRole('button', { name: 'Skip ahead' }).click();
  await page.getByRole('button', { name: 'Let the spirits answer for me' }).click();
  await page.waitForSelector('text=They hear you', { timeout: 20_000 });
  check((await page.locator('.bubble-tapper .bubble-text').textContent())?.trim() === 'yes', 'tour reply decoded as yes');
  await shot(page, '04-tour-done');
  await axe(page, 'tour');

  // Face to face, offline-capable single device
  await page.goto(`${BASE}/face`, { waitUntil: 'networkidle' });
  await page.getByLabel('Say or type a message').fill('Dinner is ready');
  await page.getByRole('button', { name: 'Send as touch' }).click();
  await page.waitForTimeout(1500);
  await shot(page, '05-face-to-face');
  await axe(page, 'face to face');

  // Settings and speaker composer screens
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  await shot(page, '06-settings');
  await axe(page, 'settings');
  await page.goto(`${BASE}/pair`, { waitUntil: 'networkidle' });
  await axe(page, 'pair');

  // Haunted telegram: compose, seal, open the link, break the seal
  await page.goto(`${BASE}/telegram`, { waitUntil: 'networkidle' });
  await page.getByLabel('Your message').fill('Are you okay?');
  await page.getByRole('button', { name: 'Seal the telegram' }).click();
  const tgLink = await page.locator('input[readonly]').first().inputValue();
  await page.waitForTimeout(800);
  check(/\/telegram#m=[A-Za-z0-9_-]+$/.test(tgLink), 'telegram sealed into a link');
  await axe(page, 'telegram compose');
  await page.goto(tgLink, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Break the seal' }).click();
  await page.waitForTimeout(3000);
  check((await page.locator('main').textContent())?.includes('R U OK') === true, 'telegram opens and shows the message');
  await shot(page, '11-telegram');
  await axe(page, 'telegram open');

  // Ghost hunt: the spirits play a round
  await page.goto(`${BASE}/hunt`, { waitUntil: 'networkidle' });
  await axe(page, 'ghost hunt start');
  await page.getByRole('button', { name: 'Let the spirits play' }).first().click();
  await page.waitForFunction(() => /Banished/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 25_000 }).catch(() => undefined);
  check(/Banished/.test((await page.locator('main').textContent()) ?? ''), 'ghost hunt banishes a ghost');
  await shot(page, '12-ghost-hunt');
  await axe(page, 'ghost hunt playing');
  await page.goto(`${BASE}/nowhere`, { waitUntil: 'networkidle' });
  await shot(page, '07-not-found');
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);

  // Pairing: two separate pages (two tabs have separate sessionStorage, so
  // separate seats and resume tokens). Separate contexts are used when the
  // browser allows it; single-process sandboxes only allow one context.
  const second = SINGLE ? ctx : await browser.newContext();
  const a = await ctx.newPage();
  await a.setViewportSize({ width: 1280, height: 860 });
  const b = await second.newPage();
  await b.setViewportSize({ width: 420, height: 860 });
  await a.goto(`${BASE}/room/new?role=speaker`, { waitUntil: 'networkidle' });
  await a.waitForSelector('.share-code', { timeout: 10_000 });
  const code = await a.locator('.share-code').getAttribute('data-code');
  check(/^[A-Z2-9]{6}$/.test(code ?? ''), `room created with code ${code}`);
  await b.goto(`${BASE}/join/${code}?role=tapper`, { waitUntil: 'networkidle' });
  await b.getByRole('button', { name: 'Join room' }).click();
  await a.waitForSelector('text=The reader is here', { timeout: 10_000 });
  check(true, 'tapper joined, speaker sees presence');
  await axe(a, 'speaker room');
  await a.getByLabel('Say or type a message').fill('Are you okay?');
  await a.getByRole('button', { name: 'Send to reader' }).click();
  await b.waitForFunction(() => document.querySelector('.incoming-text')?.textContent?.includes('R U OK'), null, { timeout: 10_000 });
  check(true, 'speaker message delivered to tapper (compressed to R U OK?)');
  await b.locator('.tappad-surface').focus();
  // Y = -.--, E = .  (keyboard taps at about 12 WPM)
  for (const [i, el] of ['-', '.', '-', '-'].entries()) {
    if (i) await b.waitForTimeout(100);
    await key(b, el === '.' ? 100 : 300);
  }
  await b.waitForTimeout(350);
  await key(b, 100);
  await b.waitForTimeout(600);
  await b.getByRole('button', { name: 'Send', exact: true }).click();
  await a.waitForSelector('.bubble-tapper', { timeout: 10_000 });
  const reply = (await a.locator('.bubble-tapper .bubble-text').textContent())?.trim();
  check(reply === 'ye', `tapped reply reached speaker (${reply})`);
  await shot(a, '08-paired-speaker');
  await shot(b, '09-paired-tapper');

  // Reduced motion: particles off
  const rm = await ctx.newPage();
  await rm.emulateMedia({ reducedMotion: 'reduce' });
  await rm.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const hidden = await rm.evaluate(() => {
    const c = document.querySelector('canvas.ectoplasm');
    return c !== null && getComputedStyle(c).display === 'none' && c.getAttribute('data-paused') === 'true';
  });
  check(hidden, 'reduced motion hides and pauses ectoplasm');
  const anim = await rm.evaluate(() => getComputedStyle(document.querySelector('.candle-flame')).animationDuration);
  check(anim === '1e-06s' || anim === '0.001ms' || anim === '0s', `reduced motion stops candle flicker (${anim})`);

  // Contrast theme screenshot
  const hc = await ctx.newPage();
  await hc.setViewportSize({ width: 1280, height: 800 });
  await hc.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  await hc.getByLabel('High contrast').check();
  await hc.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await axe(hc, 'landing high contrast');
  await shot(hc, '10-high-contrast');
  await hc.evaluate(() => localStorage.clear());
} finally {
  await browser.close();
}
console.log(failures === 0 ? '\nsmoke: all checks passed' : `\nsmoke: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
