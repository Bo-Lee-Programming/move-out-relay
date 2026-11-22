// End-to-end offline check with a headless Chromium browser over the DevTools protocol.
// 1) load the app online so the service worker caches the shell
// 2) cut the network, reload, and confirm the app still renders and saves a new pledge
// Usage: node tools/offline-check.mjs <browser.exe> [url]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exe = process.argv[2];
const url = process.argv[3] || 'http://127.0.0.1:5178/';
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'mor-check-'));
const browser = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  for (let i = 0; i < 50; i++) {
    try { return await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(200); }
  }
  throw new Error('browser did not start');
}

let ws, seq = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

try {
  const page = (await targets()).find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
  });
  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');

  await send('Page.navigate', { url });
  await sleep(2500);
  const ctrl1 = await evaluate(`navigator.serviceWorker.ready.then(() => 'ready')`);
  check('service worker installs online', ctrl1 === 'ready');
  await send('Page.reload'); // second load is controlled by the SW
  await sleep(1500);
  check('page controlled by service worker', await evaluate('!!navigator.serviceWorker.controller'));

  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.navigate', { url: url + '#moveout' });
  await sleep(2000);
  check('app renders with network offline', await evaluate(`!!document.querySelector('#pledge')`));
  check('offline badge shown', (await evaluate(`document.querySelector('#net').textContent`)).startsWith('Offline'));

  const before = await evaluate(`JSON.parse(localStorage.getItem('move-out-relay/state')).items.length`);
  await evaluate(`(() => { document.querySelector('#cat').value = 'mini_fridge'; document.querySelector('#pledge').requestSubmit(); })()`);
  await sleep(800);
  const after = await evaluate(`JSON.parse(localStorage.getItem('move-out-relay/state')).items.length`);
  check('pledge saved while offline', after === before + 1, `${before} -> ${after}`);
  check('item code shown', /MR-\d{4}/.test(await evaluate(`document.querySelector('.bigcode')?.textContent || ''`)));

  const ledgerBefore = await evaluate(`JSON.parse(localStorage.getItem('move-out-relay/state')).ledger.length`);
  await evaluate(`(() => {
    document.querySelector('input[name=mode][value=store]').click();
    document.querySelector('#cat').value = 'mini_fridge';
    document.querySelector('#ret').value = '2027-08-25';
    document.querySelector('#donor').value = 'Offline tester';
    document.querySelector('#pin').value = '1357';
    const f = document.querySelector('#pledge');
    window.__invalid = [...f.elements].filter((e) => e.willValidate && !e.checkValidity()).map((e) => e.name + ':' + e.validationMessage);
    f.requestSubmit();
  })()`);
  await sleep(800);
  const st = await evaluate(`(() => { const s = JSON.parse(localStorage.getItem('move-out-relay/state')); const i = s.items.at(-1); return { mode: i.mode, hasPin: !!i.pinHash, clear: JSON.stringify(s).includes('1357'), ledger: s.ledger.length }; })()`);
  check('storage pledge with PIN saved offline (PIN hashed, custody record added)', st.mode === 'store' && st.hasPin && !st.clear && st.ledger === ledgerBefore + 1, JSON.stringify({ ...st, ledgerBefore, invalid: await evaluate("window.__invalid"), toast: await evaluate("document.querySelector('#toast').textContent") }));

  await send('Page.navigate', { url: url + '#impact' });
  await sleep(1200);
  check('impact report renders offline', (await evaluate(`document.querySelector('.kpi .v')?.textContent || ''`)).includes('lb'));
  await send('Page.navigate', { url: url + '#i=MR-0001' });
  await sleep(1200);
  check('QR deep link opens intake on that item offline', (await evaluate(`[...document.querySelectorAll('td.code')].map((t) => t.textContent).join(',')`)) === 'MR-0001');

  await send('Page.navigate', { url: url + '#organizer' });
  await sleep(1200);
  const season = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.confirm = () => true;
    document.querySelector('[data-act=demo][data-id=school]').click(); await wait(300);
    let n = 0;
    while (document.querySelector('[data-act=phase]') && n < 10) { document.querySelector('[data-act=phase]').click(); n++; await wait(200); }
    document.querySelector('[data-tab=impact]').click(); await wait(200);
    return { phases: n, honors: !!document.querySelector('.badge'), lbs: document.querySelector('.kpi .v').textContent };
  })()`);
  check('whole simulated season plays offline (6 phases, report and honors)', season.phases === 6 && season.honors && season.lbs.includes('lb'), JSON.stringify(season));

  await send('Page.navigate', { url: url + '#labels' });
  await sleep(1500);
  check('label sheet renders QR codes offline', (await evaluate(`document.querySelectorAll('.label svg path').length`)) > 0);
} catch (e) {
  check('run', false, e.message);
} finally {
  try { ws?.close(); } catch {}
  browser.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
