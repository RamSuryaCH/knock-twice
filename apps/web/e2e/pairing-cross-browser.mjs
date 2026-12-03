// Pairs two browsers through a deployed site: join by the link a QR code carries, send a
// message, drop the reader's network, send another, and check the reader catches up.
// Covers Chromium (Android), WebKit (Safari, iPhone) and Firefox.
//
//   npx playwright install webkit firefox
//   node apps/web/e2e/pairing-cross-browser.mjs https://your-site.example
import { chromium, webkit, firefox, devices } from 'playwright';

const BASE = process.argv[2];
if (!BASE) {
  console.error('usage: node apps/web/e2e/pairing-cross-browser.mjs <https://site>');
  process.exit(2);
}
let fails = 0;
const check = (ok, label) => {
  console.log(ok ? 'PASS' : 'FAIL', label);
  if (!ok) fails += 1;
};

async function pair(label, speakerType, readerType, readerDevice) {
  const sb = await speakerType.launch();
  const rb = await readerType.launch();
  const spk = await (await sb.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const rctx = await rb.newContext(readerDevice ? { ...devices[readerDevice] } : { viewport: { width: 420, height: 860 } });
  const rdr = await rctx.newPage();
  const errs = [];
  for (const p of [spk, rdr]) p.on('pageerror', (e) => errs.push(String(e)));
  try {
    await spk.goto(`${BASE}/room/new?role=speaker`, { waitUntil: 'networkidle' });
    await spk.waitForSelector('.share-code', { timeout: 20_000 });
    const code = await spk.locator('.share-code').getAttribute('data-code');
    await rdr.goto(`${BASE}/join/${code}?role=tapper`, { waitUntil: 'networkidle' });
    await rdr.getByRole('button', { name: 'Join room' }).click();
    await spk.waitForSelector('text=The reader is here', { timeout: 20_000 });
    await spk.getByLabel('Say or type a message').fill('Do you want water?');
    await spk.getByRole('button', { name: 'Send to reader' }).click();
    await rdr.waitForFunction(() => document.querySelector('.incoming-text')?.textContent?.includes('WATER'), null, { timeout: 20_000 });
    await rctx.setOffline(true);
    await spk.getByLabel('Say or type a message').fill('Back in 5 minutes');
    await spk.getByRole('button', { name: 'Send to reader' }).click();
    await spk.waitForTimeout(2500);
    await rctx.setOffline(false);
    await rdr.waitForFunction(() => document.body.textContent?.includes('BACK IN 5'), null, { timeout: 60_000 });
    check(errs.length === 0, `${label}: pair, message, offline then catch-up ${errs.join('|')}`);
  } catch (e) {
    check(false, `${label}: ${String(e).slice(0, 160)}`);
  }
  await sb.close();
  await rb.close();
}

await pair('Chromium desktop + Android Pixel 7', chromium, chromium, 'Pixel 7');
await pair('Safari engine desktop + iPhone 14', webkit, webkit, 'iPhone 14');
await pair('Firefox desktop + Firefox', firefox, firefox, null);
await pair('Chromium speaker + iPhone 14 (Safari) reader', chromium, webkit, 'iPhone 14');
process.exit(fails ? 1 : 0);
