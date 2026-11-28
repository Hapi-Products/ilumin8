'use strict';

const elements = {
  connection: document.querySelector('#connection'),
  notice: document.querySelector('#notice'),
  deck: document.querySelector('#deck'),
  title: document.querySelector('#deck-title'),
  count: document.querySelector('#slide-count'),
  current: document.querySelector('#current'),
  next: document.querySelector('#next'),
  controls: document.querySelector('#controls'),
  previous: document.querySelector('#previous'),
  forward: document.querySelector('#forward'),
  timer: document.querySelector('#stage-timer'),
  timerValue: document.querySelector('#timer-value'),
  timerMinutes: document.querySelector('#timer-minutes'),
  timerStart: document.querySelector('#timer-start'),
  timerClear: document.querySelector('#timer-clear')
};
const invitePattern = /^([0-9a-f]{48})(?:\?profile=([A-Za-z0-9_-]{43}))?$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const tokenKey = 'ilumin8-phone-session';
const connectionLabels = {
  connecting: 'Connecting…',
  pending: 'Waiting for approval',
  connected: 'Connected',
  offline: 'Disconnected',
  blocked: 'Access blocked',
  scan: 'Not connected'
};
const scanNotice = 'Open Phone Clicker in Ilumin8 and scan the QR code with your camera.';
const offlineNotice = 'Keep this page open and check that your phone and the Ilumin8 computer are on the same network.';
const staleNotice = 'The live slide changed. Review the current cue and tap again.';
const requestTimeout = 4500;
const maximumStateAge = 2500;
const pairingTimeout = 18000;

let token = restoreToken();
let connection = 'connecting';
let snapshot;
let checkedAt = -Infinity;
let pollTimer;
let polling;
let stepping = false;
let stepNotice = '';
let scheduleAccess = false;
let slideAccess = true;
let serviceAccess = 'control';
let timerAccess = false;
let timerEndAt = null;
let timerBusy = false;
const phoneSongs = createPhoneSongs(
  (path, options) => request(path, { ...options, authorization: token }),
  () => render()
);

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function optional(element, value) {
  text(element, value ?? '');
  element.hidden = !value;
}

function renderCue(element, cue, range, current = false) {
  optional(element.querySelector('.cue-title'), cue?.heading || cue?.label);
  const primary = element.querySelector('.cue-text');
  optional(primary, cue?.text);
  if (cue?.text && Number.isSafeInteger(range?.start) && range.start >= 0 && [1, 2].includes(range.count)) {
    let line = 0;
    const parts = cue.text.split(/\r?\n/).flatMap((value, index) => {
      const active = value.trim() && line >= range.start && line < range.start + range.count;
      if (value.trim()) line++;
      const node = active ? document.createElement('mark') : document.createTextNode(value);
      if (active) { node.className = 'active-lyric'; node.textContent = value; }
      return index ? [document.createTextNode('\n'), node] : [node];
    });
    primary.replaceChildren(...parts);
  }
  optional(element.querySelector('.cue-secondary'), cue?.secondary);
  const badge = element.querySelector('.cue-repeat');
  const repeat = cue?.repeat;
  optional(badge, repeat && `×${repeat.count}${current ? ` · ${repeat.position}/${repeat.count}` : ''}`);
  if (repeat) badge.setAttribute('aria-label', current ? `Repeat ${repeat.position} of ${repeat.count}` : `Repeat ${repeat.count} times`);
  else badge.removeAttribute('aria-label');
  element.querySelector('.cue-empty').hidden = !!cue;
}

function fresh() {
  return connection === 'connected' && performance.now() - checkedAt <= maximumStateAge;
}

function renderControls() {
  const available = fresh() && serviceAccess === 'control' && slideAccess && !stepping && !document.hidden && !!snapshot?.current;
  elements.previous.disabled = !available || !(snapshot.canPrevious ?? snapshot.index > 0);
  elements.forward.disabled = !available || !(snapshot.canNext ?? snapshot.index + 1 < snapshot.count);
}

function renderTimer() {
  elements.timer.hidden = connection !== 'connected' || serviceAccess !== 'control' || !timerAccess || phoneSongs.selected();
  const remaining = timerEndAt == null ? null : Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
  text(elements.timerValue, remaining === null ? 'Timer off' : Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'));
  elements.timerStart.disabled = !fresh() || timerBusy;
  elements.timerClear.disabled = !fresh() || timerBusy || timerEndAt === null;
}

function render(detail = '') {
  text(elements.connection, connectionLabels[connection]);
  elements.connection.dataset.state = connection;
  phoneSongs.setAvailable(connection === 'connected' && scheduleAccess);
  elements.deck.hidden = connection !== 'connected' || !snapshot || phoneSongs.selected();
  elements.controls.hidden = elements.deck.hidden || serviceAccess !== 'control' || !slideAccess;
  elements.controls.parentElement.hidden = elements.controls.hidden;
  if (!elements.deck.hidden) {
    text(elements.title, snapshot.title ?? 'No slide is live');
    optional(elements.count, snapshot.count ? (snapshot.index + 1) + ' of ' + snapshot.count : '');
    renderCue(elements.current, snapshot.current, snapshot.lyricRange, true);
    renderCue(elements.next, snapshot.next);
  }
  const modeNotice = snapshot?.mode === 'black' ? 'The audience screen is black.' :
    snapshot?.mode === 'logo' ? 'The audience screen is showing the logo.' : '';
  optional(elements.notice, detail || (connection === 'connected' ? stepNotice || (serviceAccess === 'view' ? 'View-only access for this service.' : modeNotice) : ''));
  renderControls();
  renderTimer();
}

function restoreToken() {
  try {
    const value = sessionStorage.getItem(tokenKey);
    return tokenPattern.test(value ?? '') ? value : '';
  } catch {
    return '';
  }
}

function saveToken(value) {
  token = value;
  try {
    if (value) sessionStorage.setItem(tokenKey, value);
    else sessionStorage.removeItem(tokenKey);
  } catch {
    // The remote still works in memory if this browser blocks session storage.
  }
}

function cancelPoll() {
  clearTimeout(pollTimer);
  const pending = polling;
  polling = undefined;
  pending?.abort();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!token || document.hidden) return;
  pollTimer = setTimeout(refresh, connection === 'connected' ? 700 : 1500);
}

async function request(path, { data, authorization = '', controller = new AbortController(), timeout = requestTimeout } = {}) {
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = { Accept: 'application/json' };
    if (authorization) headers.Authorization = 'Bearer ' + authorization;
    if (data) headers['Content-Type'] = 'application/json';
    const response = await fetch(path, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function requirePairing(detail = scanNotice) {
  cancelPoll();
  saveToken('');
  scheduleAccess = false;
  timerAccess = false;
  timerEndAt = null;
  serviceAccess = 'control';
  slideAccess = true;
  snapshot = undefined;
  checkedAt = -Infinity;
  stepNotice = '';
  connection = 'scan';
  render(detail);
}

function disconnect() {
  connection = 'offline';
  render(offlineNotice);
}

function waitForApproval() {
  connection = 'pending';
  snapshot = undefined;
  checkedAt = -Infinity;
  render('Approve this phone in Ilumin8 to start controlling slides.');
}

function accept(value) {
  if (!Number.isSafeInteger(value?.revision) || value.revision < 0 ||
      !Number.isSafeInteger(value.index) || value.index < 0 ||
      !Number.isSafeInteger(value.count) || value.count < 0 ||
      value.index >= Math.max(1, value.count)) {
    throw new Error('Invalid remote state');
  }
  if (!snapshot || value.revision >= snapshot.revision) snapshot = value;
  checkedAt = performance.now();
  connection = 'connected';
  render();
}

async function refresh() {
  if (!token || stepping || polling || document.hidden) return;
  const active = new AbortController();
  polling = active;
  renderControls();
  try {
    const { status, body } = await request('/remote/state', { authorization: token, controller: active });
    if (polling !== active) return;
    if (status === 401) requirePairing('This pairing is no longer active. Scan a new QR code in Ilumin8.');
    else if (status === 202 && body?.pending === true) waitForApproval();
    else if (status === 403 && body?.state?.access === 'blocked') {
      connection = 'blocked';
      snapshot = undefined;
      scheduleAccess = false;
      render('The operator blocked this phone for this service.');
    } else if (status === 200) {
      scheduleAccess = body?.scheduleAccess === true;
      slideAccess = body?.slideAccess !== false;
      serviceAccess = body?.access === 'view' ? 'view' : 'control';
      timerAccess = body?.timerAccess === true;
      timerEndAt = Number.isFinite(body?.timerEndAt) ? body.timerEndAt : null;
      accept(body);
    } else disconnect();
  } catch {
    if (polling === active) disconnect();
  } finally {
    if (polling === active) {
      polling = undefined;
      schedulePoll();
    }
  }
}

async function step(direction) {
  if (stepping || !token || document.hidden || !fresh() || !snapshot?.current) {
    renderControls();
    void refresh();
    return;
  }
  const button = direction === 'next' ? elements.forward : elements.previous;
  if (button.disabled) return;
  cancelPoll();
  stepping = true;
  stepNotice = '';
  renderControls();
  button.setAttribute('aria-busy', 'true');
  try {
    const { status, body } = await request('/remote/step', {
      authorization: token,
      data: { direction, revision: snapshot.revision }
    });
    if (status === 401) requirePairing('This phone was disconnected. Scan a new QR code in Ilumin8.');
    else if (status === 409) {
      stepNotice = staleNotice;
      accept(body?.state);
    } else if (status === 200) accept(body);
    else if (status === 403) stepNotice = body?.error ?? 'You no longer have slide control.';
    else disconnect();
  } catch {
    disconnect();
  } finally {
    stepping = false;
    button.removeAttribute('aria-busy');
    renderControls();
    schedulePoll();
  }
}

async function changeTimer(seconds) {
  if (!token || !timerAccess || !fresh() || serviceAccess !== 'control' || timerBusy) return;
  timerBusy = true;
  stepNotice = '';
  renderTimer();
  try {
    const { status, body } = await request('/remote/timer', { authorization: token, data: { seconds } });
    if (status === 200) timerEndAt = body.timerEndAt;
    else stepNotice = body?.error ?? 'Couldn’t change the stage timer.';
  } catch { stepNotice = 'Couldn’t reach the stage timer.'; }
  finally { timerBusy = false; render(); }
}

async function connect(code, statiTicket) {
  saveToken('');
  render('Pairing this phone…');
  try {
    const { status, body } = await request('/remote/pair', { data: { code, ...(statiTicket && { statiTicket }) }, timeout: pairingTimeout });
    if (!((status === 200 || status === 201) && tokenPattern.test(body?.token ?? ''))) {
      requirePairing(body?.error ?? 'This QR code is no longer available. Scan a new one in Ilumin8.');
      return;
    }
    saveToken(body.token);
    if (body.pending === true) waitForApproval();
    void refresh();
  } catch {
    requirePairing('Couldn’t reach Ilumin8. Check the Wi-Fi connection and scan a new QR code.');
  }
}

elements.timer.addEventListener('submit', event => {
  event.preventDefault();
  if (elements.timerMinutes.reportValidity()) void changeTimer(elements.timerMinutes.valueAsNumber * 60);
});
elements.timerClear.addEventListener('click', () => void changeTimer(null));
window.setInterval(renderTimer, 1000);
elements.previous.addEventListener('click', () => void step('previous'));
elements.forward.addEventListener('click', () => void step('next'));
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey ||
      event.altKey || event.shiftKey || phoneSongs.selected() || elements.controls.hidden ||
      event.target.closest?.('input,textarea,select,[contenteditable]')) return;
  const key = event.key;
  if (key === ' ' && event.target.closest?.('button')) return;
  const direction = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(key) ? 'next'
    : ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key) ? 'previous' : null;
  if (direction) { event.preventDefault(); void step(direction); }
});
document.addEventListener('visibilitychange', () => {
  cancelPoll();
  if (document.hidden) {
    renderControls();
  } else if (token) {
    checkedAt = -Infinity;
    connection = 'connecting';
    render();
    void refresh();
  }
});
window.addEventListener('hashchange', () => {
  if (invitePattern.test(location.hash.slice(1))) location.reload();
});

const invite = invitePattern.exec(location.hash.slice(1));
if (location.hash || location.search) history.replaceState(null, '', location.pathname);
if (invite) void connect(invite[1], invite[2]);
else if (token) void refresh();
else requirePairing();
