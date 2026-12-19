import process from 'node:process';

const debugPort = process.env.FGS_CDP_PORT || '9223';
const testVideo = process.env.FGS_TEST_VIDEO;
const siteUrl = process.env.FGS_SITE_URL || 'http://127.0.0.1:4173/';

if (!testVideo) throw new Error('FGS_TEST_VIDEO is required');

async function retry(fn, attempts = 40) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try { return await fn(); } catch (error) { lastError = error; }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError;
}

const tabs = await retry(async () => {
  const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
  if (!response.ok) throw new Error(`CDP list returned ${response.status}`);
  return response.json();
});
const page = tabs.find((entry) => entry.type === 'page');
if (!page) throw new Error('No Chrome page target found');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 0;
const pending = new Map();
const events = [];
socket.addEventListener('message', (message) => {
  const payload = JSON.parse(message.data);
  if (payload.id && pending.has(payload.id)) {
    const { resolve, reject } = pending.get(payload.id);
    pending.delete(payload.id);
    if (payload.error) reject(new Error(payload.error.message));
    else resolve(payload.result);
  } else if (payload.method) {
    events.push(payload);
  }
});

function send(method, params = {}) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression, awaitPromise = true) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: true
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Runtime evaluation failed');
  return result.result.value;
}

async function waitFor(expression, label, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

await Promise.all([
  send('Page.enable'),
  send('Runtime.enable'),
  send('Log.enable'),
  send('DOM.enable')
]);

await send('Emulation.setDeviceMetricsOverride', process.env.FGS_MOBILE === '1'
  ? { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }
  : { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Storage.clearDataForOrigin', { origin: new URL(siteUrl).origin, storageTypes: 'all' });

await send('Page.navigate', { url: siteUrl });
await waitFor('document.readyState === "complete"', 'page load');

const initial = await evaluate(`({
  title: document.title,
  h1: document.querySelectorAll('h1').length,
  canonical: document.querySelector('link[rel="canonical"]')?.href,
  capture: document.querySelector('#swing-video')?.getAttribute('capture'),
  consentVisible: document.querySelector('[data-consent-banner]')?.classList.contains('is-visible'),
  viewport: window.innerWidth,
  horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth
})`);

const documentNode = await send('DOM.getDocument', { depth: -1 });
const inputNode = await send('DOM.querySelector', { nodeId: documentNode.root.nodeId, selector: '#swing-video' });
if (!inputNode.nodeId) throw new Error('Video file input not found');
await send('DOM.setFileInputFiles', { nodeId: inputNode.nodeId, files: [testVideo] });
await waitFor(`document.querySelector('#analyser')?.classList.contains('is-ready') && document.querySelector('#swing-player')?.duration > 0`, 'video metadata');

const loaded = await evaluate(`({
  duration: document.querySelector('#swing-player').duration,
  ready: document.querySelector('#analyser').classList.contains('is-ready'),
  status: document.querySelector('#tool-status').textContent
})`);

await evaluate(`document.querySelector('#scan-motion').click()`);
await waitFor(`document.querySelector('#peak-result').textContent !== 'Not scanned' && !document.querySelector('#scan-motion').disabled`, 'motion scan', 30000);
const scan = await evaluate(`({
  peak: document.querySelector('#peak-result').textContent,
  status: document.querySelector('#tool-status').textContent
})`);

const pointerMeasurement = await evaluate(`(() => {
  const canvas = document.querySelector('#swing-overlay');
  document.querySelector('#mark-line').click();
  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:rect.left + rect.width * .25, clientY:rect.top + rect.height * .7}));
  canvas.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:rect.left + rect.width * .75, clientY:rect.top + rect.height * .3}));
  const angle = document.querySelector('#angle-result').textContent;
  document.querySelector('#save-angle').click();
  return {angle, difference: document.querySelector('#difference-result').textContent};
})()`);

const keyboardMeasurement = await evaluate(`(() => {
  const canvas = document.querySelector('#swing-overlay');
  document.querySelector('#mark-line').click();
  canvas.focus();
  canvas.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, key:'Enter'}));
  canvas.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, key:'ArrowRight', shiftKey:true}));
  canvas.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, key:'ArrowUp', shiftKey:true}));
  canvas.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, key:'Enter'}));
  const angle = document.querySelector('#angle-result').textContent;
  document.querySelector('#save-angle').click();
  return {angle, difference: document.querySelector('#difference-result').textContent};
})()`);

await evaluate(`document.querySelector('[data-consent-decline]').click()`);
const consent = await evaluate(`({stored: localStorage.getItem('fgs-consent'), visible: document.querySelector('[data-consent-banner]').classList.contains('is-visible')})`);

await new Promise((resolve) => setTimeout(resolve, 500));
const applicationErrors = events.filter((event) => {
  if (event.method === 'Runtime.exceptionThrown') return true;
  if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error') return true;
  if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') {
    return !String(event.params.entry.url || event.params.entry.text).includes('pagead2.googlesyndication.com');
  }
  return false;
}).map((event) => ({ method: event.method, params: event.params }));

const result = { initial, loaded, scan, pointerMeasurement, keyboardMeasurement, consent, applicationErrors };
console.log(JSON.stringify(result, null, 2));

if (initial.title !== 'Free Golf Swing Analyser | Private, On-Device') throw new Error('Unexpected page title');
if (initial.h1 !== 1 || initial.capture !== 'environment' || !initial.consentVisible || initial.horizontalOverflow) throw new Error('Initial page contract failed');
if (!loaded.ready || Math.abs(loaded.duration - 3) > 0.2) throw new Error('Video did not load correctly');
if (!scan.peak || !scan.status.startsWith('Highest frame-to-frame movement')) throw new Error('Motion scan did not complete');
if (!pointerMeasurement.angle.endsWith('°') || pointerMeasurement.difference !== 'Baseline saved') throw new Error('Pointer measurement failed');
if (!keyboardMeasurement.angle.endsWith('°') || !keyboardMeasurement.difference.endsWith('°')) throw new Error('Keyboard measurement failed');
if (consent.stored !== 'declined' || consent.visible) throw new Error('Consent decline failed');
if (applicationErrors.length) throw new Error(`Application console errors: ${applicationErrors.length}`);

socket.close();
