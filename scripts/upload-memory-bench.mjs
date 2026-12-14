/**
 * Headless Chrome: 300 large JPEGs through the real decode/watermark path.
 * Does not upload anything and does not touch Supabase.
 *
 *   node scripts/upload-memory-bench.mjs
 */
import { spawn } from 'node:child_process';
import { execSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';

const log = (msg) => appendFileSync('/tmp/upload-memory-progress.txt', `${new Date().toISOString()} ${msg}\n`);

const PORT = 5199;
const CDP = 9223;
const N = 300;
const LEAK_N = 24;
const W = 3200;
const H = 2400;

function treeRssKb(rootPid) {
  const out = execSync('ps -eo pid=,ppid=,rss=', { encoding: 'utf8' });
  const rows = out.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
  const kids = new Map();
  const rss = new Map();
  for (const [pid, ppid, kb] of rows) {
    rss.set(pid, kb || 0);
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push(pid);
  }
  let sum = 0;
  const stack = [rootPid];
  const seen = new Set();
  while (stack.length) {
    const pid = stack.pop();
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    sum += rss.get(pid) || 0;
    for (const kid of kids.get(pid) || []) stack.push(kid);
  }
  return sum;
}

function waitFor(child, match, ms) {
  return new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${match}\n${buf.slice(-500)}`)), ms);
    const onData = chunk => {
      buf += chunk.toString();
      if (buf.includes(match)) {
        clearTimeout(timer);
        resolve(buf);
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`process exited ${code} before ${match}\n${buf.slice(-800)}`));
    });
  });
}

async function cdp(wsUrl, method, params, id) {
  if (!cdp.ws || cdp.ws.readyState !== 1) {
    cdp.ws = new WebSocket(wsUrl);
    cdp.next = 1;
    cdp.pending = new Map();
    await new Promise((resolve, reject) => {
      cdp.ws.addEventListener('open', resolve);
      cdp.ws.addEventListener('error', reject);
    });
    cdp.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && cdp.pending.has(msg.id)) {
        const { resolve, reject } = cdp.pending.get(msg.id);
        cdp.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  const msgId = id ?? cdp.next++;
  const result = new Promise((resolve, reject) => cdp.pending.set(msgId, { resolve, reject }));
  cdp.ws.send(JSON.stringify({ id: msgId, method, params }));
  return result;
}

const helpers = `
  const mem = await import('http://127.0.0.1:${PORT}/src/lib/imageMemory.ts');
  const wm = await import('http://127.0.0.1:${PORT}/src/lib/watermark.ts');
  if (!window.__noise) {
    const noise = document.createElement('canvas');
    noise.width = 160; noise.height = 160;
    const nctx = noise.getContext('2d');
    const pixels = nctx.createImageData(160, 160);
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i] = (Math.random() * 255) | 0;
      pixels.data[i + 1] = (Math.random() * 255) | 0;
      pixels.data[i + 2] = (Math.random() * 255) | 0;
      pixels.data[i + 3] = 255;
    }
    nctx.putImageData(pixels, 0, 0);
    window.__noise = noise;
  }
  const noise = window.__noise;
  async function makeJpeg(seed) {
    const c = document.createElement('canvas');
    c.width = ${W}; c.height = ${H};
    const ctx = c.getContext('2d');
    for (let y = 0; y < c.height; y += 160) {
      for (let x = 0; x < c.width; x += 160) ctx.drawImage(noise, x, y);
    }
    ctx.fillStyle = 'hsl(' + (seed % 360) + ' 45% 28%)';
    ctx.fillRect(0, 0, 120, 120);
    const blob = await new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new Error('toBlob')), 'image/jpeg', 0.82));
    c.width = 0; c.height = 0;
    return new File([blob], 'batch-' + seed + '.jpg', { type: 'image/jpeg', lastModified: 1700000000000 + seed });
  }
  const heap = () => performance.memory ? performance.memory.usedJSHeapSize : 0;
`;

const probeExpr = `(async () => { ${helpers}
  const file = await makeJpeg(1);
  const out = { bytes: file.size };
  try {
    const head = await file.slice(0, 65536).arrayBuffer();
    out.head = head.byteLength;
  } catch (e) { out.headErr = e.name + ': ' + e.message; }
  try {
    const b = await createImageBitmap(file, { resizeWidth: 384, resizeHeight: 288, resizeQuality: 'low', imageOrientation: 'from-image' });
    out.bmp = b.width + 'x' + b.height;
    b.close();
  } catch (e) { out.bmpErr = e.name + ': ' + e.message; }
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('img'));
      el.src = url;
    });
    out.img = img.naturalWidth + 'x' + img.naturalHeight;
    img.src = '';
    URL.revokeObjectURL(url);
  } catch (e) { out.imgErr = String(e); }
  return out;
})()`;

const leakExpr = `(async () => { ${helpers}
  const leak = [];
  const t0 = performance.now();
  let bytes = 0;
  for (let i = 0; i < ${LEAK_N}; i++) {
    const file = await makeJpeg(10000 + i);
    bytes += file.size;
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    leak.push(img);
  }
  window.__leak = leak;
  return { kept: leak.length, ms: Math.round(performance.now() - t0), heap: heap(), avgBytes: Math.round(bytes / ${LEAK_N}), natural: leak[0] ? leak[0].naturalWidth + 'x' + leak[0].naturalHeight : '' };
})()`;

const boundExpr = `(async () => { ${helpers}
  const sample = await makeJpeg(0);
  const decoded = await mem.decodeScaled(sample, 384, 'low');
  const previewEdge = Math.max(decoded.width, decoded.height);
  decoded.close();
  const marked = await wm.applyWatermark(sample, {
    type: 'none', value: '', position: 'bottom-right', maxSize: 3600, quality: 0.85, siteBadge: false,
  });
  const outSize = await mem.readOrientedSize(marked);
  const outEdge = outSize ? Math.max(outSize.width, outSize.height) : 0;
  const checkpoints = [];
  let bytes = 0;
  let cursor = 0;
  const t0 = performance.now();
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= ${N}) return;
      const file = await makeJpeg(i + 1);
      bytes += file.size;
      const preview = await mem.makeGridPreviewUrl(file);
      URL.revokeObjectURL(preview);
      const out = await wm.applyWatermark(file, {
        type: 'none', value: '', position: 'bottom-right', maxSize: 3600, quality: 0.85, siteBadge: false,
      });
      if (out.size < 1000) throw new Error('watermark blob too small');
      if ((i + 1) % 50 === 0 || i + 1 === ${N}) checkpoints.push({ n: i + 1, heap: heap() });
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return {
    previewEdge, outEdge, outBytes: marked.size, sampleBytes: sample.size,
    files: ${N}, avgBytes: Math.round(bytes / ${N}), ms: Math.round(performance.now() - t0),
    checkpoints, finalHeap: heap(),
  };
})()`;

const repoRoot = new URL('..', import.meta.url);
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: repoRoot.pathname,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const chrome = spawn('google-chrome', [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  `--remote-debugging-port=${CDP}`,
  '--user-data-dir=/tmp/upload-memory-chrome',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

let chromeLog = '';
chrome.stderr?.on('data', c => { chromeLog += c.toString(); });
chrome.stdout?.on('data', c => { chromeLog += c.toString(); });

function shutdown() {
  try { vite.kill('SIGTERM'); } catch { /* */ }
  try { chrome.kill('SIGTERM'); } catch { /* */ }
}
process.on('exit', shutdown);

try {
  await waitFor(vite, 'Local:', 30000);
  const deadline = Date.now() + 20000;
  let version;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP}/json/version`);
      if (res.ok) { version = await res.json(); break; }
    } catch { /* chrome still booting */ }
    await new Promise(r => setTimeout(r, 200));
  }
  if (!version) throw new Error(`Chrome CDP not up\n${chromeLog.slice(-800)}`);

  let created = await fetch(`http://127.0.0.1:${CDP}/json/new?http://127.0.0.1:${PORT}/`, { method: 'PUT' });
  if (!created.ok) created = await fetch(`http://127.0.0.1:${CDP}/json/new?http://127.0.0.1:${PORT}/`);
  if (!created.ok) throw new Error(`json/new ${created.status} ${await created.text()}`);
  const target = await created.json();
  const ws = target.webSocketDebuggerUrl;
  await cdp(ws, 'Runtime.enable', {});
  await cdp(ws, 'Page.enable', {});
  await cdp(ws, 'Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
  const navDeadline = Date.now() + 20000;
  let href = '';
  while (Date.now() < navDeadline) {
    const probe = await cdp(ws, 'Runtime.evaluate', { expression: 'location.href', returnByValue: true });
    href = probe.result?.value || '';
    if (String(href).includes(String(PORT))) break;
    await new Promise(r => setTimeout(r, 200));
  }
  if (!String(href).includes(String(PORT))) throw new Error(`did not navigate, href=${href}`);
  const evalExpr = async (expression) => {
    const result = await cdp(ws, 'Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, timeout: 600000,
    });
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(text || JSON.stringify(result.exceptionDetails));
    }
    return result.result?.value;
  };

  const rss = () => treeRssKb(chrome.pid);
  const baselineRss = rss();
  let probe;
  try { probe = await evalExpr(probeExpr); } catch (e) { probe = { error: String(e) }; }
  log('probe ' + JSON.stringify(probe));
  const samples = [{ n: 0, rssKb: rss() }];
  const timer = setInterval(() => {
    const kb = rss();
    samples.push({ rssKb: kb });
    log('rssKb ' + kb);
  }, 5000);
  let bounded;
  try {
    bounded = await evalExpr(boundExpr);
  } finally {
    clearInterval(timer);
    samples.push({ rssKb: rss(), note: 'end' });
  }
  const rssVals = samples.map(s => s.rssKb);
  let leak = null;
  let leakRss = null;
  try {
    leak = await evalExpr(leakExpr);
    leakRss = rss();
  } catch (e) {
    leak = { error: String(e) };
  }
  const report = {
    pixels: `${W}x${H}`,
    baselineRssKb: baselineRss,
    probe,
    bounded,
    boundedRssKb: { start: rssVals[0], max: Math.max(...rssVals), end: rssVals[rssVals.length - 1], samples: rssVals.length },
    leak: { ...leak, rssKb: leakRss, deltaMb: Math.round((leakRss - rssVals[rssVals.length - 1]) / 1024) },
  };
  console.log(JSON.stringify(report, null, 2));
  if (!bounded || bounded.previewEdge > 384 || bounded.outEdge > 3600 || bounded.files !== N) {
    console.error('bounded decode check failed');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err);
  console.error(chromeLog.slice(-1000));
  process.exitCode = 1;
} finally {
  shutdown();
  try { cdp.ws?.close(); } catch { /* */ }
  process.exit(process.exitCode || 0);
}
