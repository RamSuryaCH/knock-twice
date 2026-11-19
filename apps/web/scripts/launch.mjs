// Shared Chromium launcher for the asset and smoke scripts. Set
// KT_PW_SINGLE_PROCESS=1 in sandboxes that block Chromium's helper processes
// (seen on macOS agent sandboxes: "MachPortRendezvousServer: Permission denied").
import { chromium } from 'playwright';

export function launch() {
  const single = process.env.KT_PW_SINGLE_PROCESS === '1';
  return chromium.launch({
    timeout: 30_000,
    args: single ? ['--no-sandbox', '--single-process', '--no-zygote', '--disable-gpu'] : [],
  });
}
