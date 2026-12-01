(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const ui = Object.fromEntries([
    'login-panel', 'login-form', 'owner-key', 'login-button', 'login-message',
    'dashboard', 'logout', 'connection-status', 'updated-at', 'history-warning', 'history-cap-warning',
    'arena-count', 'practice-count', 'joins-label', 'joins-count', 'leaves-count',
    'average-session', 'owner-count', 'active-empty', 'active-wrap', 'active-rows',
    'recent-empty', 'recent-wrap', 'recent-rows', 'retention-note', 'device-label',
    'enable-alerts', 'test-alert', 'disable-alerts', 'join-first', 'devices-empty',
  ].map(id => [id, byId(id)]));
  const deviceList = byId('device-list');
  const alertMessage = byId('push-message');

  let authenticated = false;
  let generation = 0;
  let pollTimer;
  let polling = false;
  let refreshPending = false;
  let snapshot = null;
  let deviceBusy = false;
  let currentDeviceId = '';
  let browserSubscription = null;
  let lastUpdated = 0;
  let pushFeedback = null;
  const savedDeviceKey = 'ascend.ownerDeviceId';
  const dateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

  try { currentDeviceId = localStorage.getItem(savedDeviceKey) || ''; } catch { /* Storage is optional. */ }
  ui['device-label'].value = navigator.maxTouchPoints > 0 ? 'My phone or tablet' : 'My computer';

  function message(target, text, tone = '') {
    target.textContent = text;
    target.dataset.tone = tone;
  }

  class ApiError extends Error {
    constructor(status, text) { super(text); this.status = status; }
  }

  async function api(path, options = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15_000);
    try {
      const response = await fetch('/owner/api/' + path, {
        ...options,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: abort.signal,
        headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
      });
      let data = {};
      try { data = await response.json(); } catch { /* A non-JSON error still has a status. */ }
      if (!response.ok) {
        const text = typeof data.error === 'string' ? data.error : response.status === 404
          ? 'Player watch is not configured on this server yet.'
          : response.status === 401 ? 'Sign in with your owner key to continue.'
          : response.status === 429 ? 'Too many attempts. Please wait a minute and try again.'
          : 'The request could not be completed. Please try again.';
        throw new ApiError(response.status, text);
      }
      return data;
    } finally { clearTimeout(timer); }
  }

  function setAuthenticated(value, text = '') {
    authenticated = value;
    generation++;
    clearTimeout(pollTimer);
    ui.dashboard.hidden = !value;
    ui.logout.hidden = !value;
    ui['login-panel'].hidden = value;
    if (!value) {
      snapshot = null;
      lastUpdated = 0;
      pushFeedback = null;
      ui['active-rows'].replaceChildren();
      ui['recent-rows'].replaceChildren();
      deviceList.replaceChildren();
      message(ui['login-message'], text, text ? 'warning' : '');
    }
  }

  function niceDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    if (seconds < 60) return `${Math.floor(seconds)} sec`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ${Math.floor(seconds % 60)} sec`;
    return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
  }

  function niceDate(value) { return Number.isFinite(value) ? dateTime.format(value) : '—'; }
  function roomUrl(roomId) {
    if (typeof roomId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(roomId)) return null;
    const url = new URL('/', location.origin);
    url.searchParams.set('room', roomId);
    return url.pathname + url.search;
  }

  function cell(row, label, content) {
    const td = document.createElement('td');
    td.dataset.label = label;
    if (content instanceof Node) td.append(content);
    else {
      const value = document.createElement('span');
      value.className = 'cell-value'; value.textContent = String(content); td.append(value);
    }
    row.append(td);
    return td;
  }

  function playerName(session) {
    const wrapper = document.createElement('span');
    wrapper.className = 'player-name';
    wrapper.append(document.createTextNode(typeof session.name === 'string' ? session.name : 'Player'));
    if (session.owner) {
      const badge = document.createElement('span');
      badge.className = 'owner-badge'; badge.textContent = 'Owner'; wrapper.append(badge);
    }
    return wrapper;
  }

  function sessionRow(session, active) {
    const row = document.createElement('tr');
    cell(row, 'Player', playerName(session));
    cell(row, 'Where', session.mode === 'practice' ? 'Private practice' : 'Public arena');
    cell(row, 'Arrived', niceDate(session.startedAt));
    const end = Number.isFinite(session.endedAt) ? session.endedAt : Date.now();
    cell(row, active ? 'Time playing' : 'Duration', niceDuration((end - session.startedAt) / 1000));
    const href = active && session.mode === 'arena' && !session.owner ? roomUrl(session.roomId) : null;
    if (active) {
      if (href) {
        const join = document.createElement('a'); join.className = 'join-link'; join.href = href;
        join.target = '_blank'; join.rel = 'noopener'; join.textContent = 'Join their arena';
        join.setAttribute('aria-label', `Join ${typeof session.name === 'string' ? session.name : 'this player'}’s arena`);
        cell(row, 'Join', join);
      } else cell(row, 'Join', session.owner ? 'Your session' : 'Private lesson');
    } else {
      const status = document.createElement('span');
      if (!Number.isFinite(session.endedAt)) { status.className = 'status-active'; status.textContent = 'Playing'; }
      else if (session.endReason === 'server-restarted' || session.endReason === 'server-stopped' || session.endReason === 'interrupted') {
        status.className = 'status-interrupted'; status.textContent = 'Server interrupted'; status.title = 'Duration ends at the last recorded activity; the exact departure was unavailable.';
      } else status.textContent = 'Left';
      cell(row, 'Status', status);
    }
    return row;
  }

  function pushSupport() {
    if (!window.isSecureContext) return 'Alerts require HTTPS or localhost. Open the secure owner page to enable them.';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
        return 'On iPhone or iPad, add this owner page to your Home Screen and open it there to enable push alerts.';
      }
      return 'This browser does not support push alerts. Try current Chrome, Edge, Firefox or an installed Safari web app.';
    }
    return '';
  }

  function renderPushControls() {
    const push = snapshot?.push || {};
    const devices = Array.isArray(push.devices) ? push.devices : [];
    const known = !!browserSubscription && devices.some(device => device.id === currentDeviceId);
    const unsupported = pushSupport();
    const blocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';
    ui['enable-alerts'].hidden = known;
    ui['test-alert'].hidden = !known;
    ui['disable-alerts'].hidden = !known && !browserSubscription;
    ui['enable-alerts'].disabled = deviceBusy || !push.configured || !!unsupported || blocked;
    ui['test-alert'].disabled = deviceBusy || !push.configured || !!unsupported || blocked;
    ui['disable-alerts'].disabled = deviceBusy;
    ui['device-label'].disabled = deviceBusy || known;
    for (const button of deviceList.querySelectorAll('button')) button.disabled = deviceBusy;
    if (deviceBusy) return;
    if (pushFeedback) { message(alertMessage, pushFeedback.text, pushFeedback.tone); return; }
    if (!push.configured) message(alertMessage, push.reason || 'Owner push alerts have not been configured on the server yet.', 'warning');
    else if (unsupported) message(alertMessage, unsupported, 'warning');
    else if (blocked) message(alertMessage, 'Notifications are blocked. Allow them in this site’s browser settings, then reload this page.', 'warning');
    else if (known) message(alertMessage, 'Alerts are enabled on this device. Use Send test alert to check delivery.', 'success');
    else message(alertMessage, 'Enable this device to receive private owner alerts, including when the dashboard is closed. Delivery depends on your browser and device notification settings.');
  }

  function renderDevices(devices) {
    deviceList.replaceChildren();
    ui['devices-empty'].hidden = devices.length > 0;
    deviceList.hidden = devices.length === 0;
    for (const device of devices) {
      const item = document.createElement('li');
      const description = document.createElement('div');
      const name = document.createElement('p'); name.className = 'device-name';
      name.textContent = (typeof device.label === 'string' ? device.label : 'Owner device') + (browserSubscription && device.id === currentDeviceId ? ' · This device' : '');
      const details = document.createElement('p'); details.className = 'small-text';
      details.textContent = `Authorized ${niceDate(device.createdAt)}` + (Number.isFinite(device.lastSuccessAt) ? ` · Last sent ${niceDate(device.lastSuccessAt)}` : '');
      description.append(name, details);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'quiet-button'; remove.textContent = 'Remove device';
      remove.setAttribute('aria-label', `Remove ${typeof device.label === 'string' ? device.label : 'owner device'} from alerts`);
      remove.addEventListener('click', () => removeDevice(device.id));
      item.append(description, remove); deviceList.append(item);
    }
  }

  function render(data) {
    snapshot = data;
    lastUpdated = Date.now();
    ui['connection-status'].textContent = 'Live';
    ui['connection-status'].dataset.stale = 'false';
    ui['updated-at'].textContent = `Updated ${time.format(lastUpdated)}`;
    ui['arena-count'].textContent = String(data.online?.arena ?? 0);
    ui['practice-count'].textContent = String(data.online?.practice ?? 0);
    const days = Number.isFinite(data.retentionDays) ? data.retentionDays : 30;
    ui['joins-label'].textContent = data.historyTruncated ? 'Recorded player sessions' : `Player sessions in the last ${days} days`;
    ui['retention-note'].textContent = `Up to ${days} days · Latest 200 shown`;
    ui['history-warning'].hidden = data.historyAvailable !== false;
    ui['history-cap-warning'].hidden = !data.historyTruncated;
    const limit = Number.isFinite(data.historyLimit) ? data.historyLimit.toLocaleString() : '9,000';
    ui['history-cap-warning'].textContent = `History is limited to the latest ${limit} sessions within ${days} days. These totals cover the records retained.`;
    ui['joins-count'].textContent = data.historyAvailable === false ? '—' : String(data.totals?.joins ?? 0);
    ui['leaves-count'].textContent = data.historyAvailable === false ? '—' : String(data.totals?.departures ?? 0);
    ui['average-session'].textContent = data.historyAvailable === false ? '—' : niceDuration(data.totals?.averageDurationSeconds ?? 0);
    const ownerCount = Number(data.online?.owner) || 0;
    ui['owner-count'].textContent = ownerCount ? `${ownerCount} owner ${ownerCount === 1 ? 'session' : 'sessions'} shown separately` : '';
    const active = Array.isArray(data.active) ? data.active : [];
    ui['active-rows'].replaceChildren(...active.map(session => sessionRow(session, true)));
    ui['active-empty'].hidden = active.length > 0;
    ui['active-wrap'].hidden = active.length === 0;
    const first = active.find(session => session.mode === 'arena' && !session.owner && roomUrl(session.roomId));
    ui['join-first'].hidden = !first;
    if (first) ui['join-first'].href = roomUrl(first.roomId);
    const recent = Array.isArray(data.recent) ? data.recent : [];
    ui['recent-rows'].replaceChildren(...recent.map(session => sessionRow(session, false)));
    ui['recent-empty'].hidden = recent.length > 0;
    ui['recent-wrap'].hidden = recent.length === 0;
    renderDevices(Array.isArray(data.push?.devices) ? data.push.devices : []);
    renderPushControls();
  }

  async function inspectCurrentDevice() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration('/owner/');
      browserSubscription = await registration?.pushManager.getSubscription() || null;
      if (browserSubscription && crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(browserSubscription.endpoint));
        currentDeviceId = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
      } else {
        currentDeviceId = '';
        try { localStorage.removeItem(savedDeviceKey); } catch { /* Storage is optional. */ }
      }
    } catch { /* Enabling alerts will show an actionable error if needed. */ }
  }

  function schedule() {
    clearTimeout(pollTimer);
    if (authenticated) pollTimer = setTimeout(refresh, document.hidden ? 30_000 : 5_000);
  }

  async function refresh() {
    if (polling) { refreshPending = true; return; }
    const expected = generation;
    polling = true;
    try {
      const data = await api('snapshot');
      if (expected !== generation) return;
      if (!authenticated) {
        setAuthenticated(true);
        const loginGeneration = generation;
        await inspectCurrentDevice();
        if (!authenticated || loginGeneration !== generation) return;
      }
      render(data);
    } catch (error) {
      if (expected !== generation) return;
      if (error.status === 401) setAuthenticated(false, authenticated ? 'Your owner session expired. Sign in again to continue.' : '');
      else if (!authenticated) message(ui['login-message'], error.name === 'AbortError' ? 'The server took too long to respond. Please try again.' : error.message, 'error');
      else {
        ui['connection-status'].textContent = 'Connection lost · retrying';
        ui['connection-status'].dataset.stale = 'true';
        ui['updated-at'].textContent = lastUpdated ? `Last updated ${time.format(lastUpdated)}` : 'Waiting for live data';
      }
    } finally {
      polling = false;
      if (refreshPending) { refreshPending = false; void refresh(); }
      else schedule();
    }
  }

  function actionError(error) {
    if (error.status === 401) setAuthenticated(false, 'Your owner session expired. Sign in again to continue.');
    else {
      pushFeedback = { text: error.name === 'AbortError' ? 'The server took too long to respond. Please try again.' : error.message || 'Alerts could not be updated. Please try again.', tone: 'error' };
      message(alertMessage, pushFeedback.text, pushFeedback.tone);
    }
  }

  function setDeviceBusy(value) {
    deviceBusy = value;
    if (value) pushFeedback = null;
    renderPushControls();
  }

  function publicKeyBytes(key) {
    const base64 = key.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  }

  async function enableAlerts() {
    if (deviceBusy || !authenticated || !snapshot?.push?.configured) return;
    const unsupported = pushSupport();
    if (unsupported) { message(alertMessage, unsupported, 'warning'); return; }
    setDeviceBusy(true);
    message(alertMessage, 'Allow notifications in the browser prompt, then wait while this device is registered.');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications were blocked. You can allow them later in this site’s browser settings.' : 'Notifications were not enabled. You can try again whenever you’re ready.');
      const registration = await navigator.serviceWorker.register('/owner/sw.js', { scope: '/owner/' });
      let readyTimer;
      try {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => { readyTimer = setTimeout(() => reject(new Error('The notification worker did not become ready. Reload this page and try again.')), 15_000); }),
        ]);
      } finally { clearTimeout(readyTimer); }
      browserSubscription = await registration.pushManager.getSubscription();
      if (!browserSubscription) browserSubscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKeyBytes(snapshot.push.publicKey) });
      const label = ui['device-label'].value.trim() || 'My device';
      const result = await api('push', { method: 'POST', body: JSON.stringify({ subscription: browserSubscription.toJSON(), label }) });
      currentDeviceId = result.id;
      try { localStorage.setItem(savedDeviceKey, currentDeviceId); } catch { /* Storage is optional. */ }
      await refresh();
    } catch (error) { actionError(error); }
    finally { setDeviceBusy(false); }
  }

  async function removeDevice(id) {
    if (deviceBusy || !authenticated || typeof id !== 'string') return;
    setDeviceBusy(true);
    try {
      await api('push/' + encodeURIComponent(id), { method: 'DELETE' });
      if (id === currentDeviceId) {
        if (browserSubscription) {
          try { await browserSubscription.unsubscribe(); } catch { /* Server revocation already stopped delivery. */ }
        }
        browserSubscription = null;
        currentDeviceId = '';
        try { localStorage.removeItem(savedDeviceKey); } catch { /* Storage is optional. */ }
      }
      await refresh();
    } catch (error) { actionError(error); }
    finally { setDeviceBusy(false); }
  }

  ui['login-form'].addEventListener('submit', async event => {
    event.preventDefault();
    if (ui['login-button'].disabled) return;
    ui['login-button'].disabled = true;
    ui['login-button'].textContent = 'Opening…';
    message(ui['login-message'], '');
    const key = ui['owner-key'].value;
    ui['owner-key'].value = '';
    try {
      await api('login', { method: 'POST', body: JSON.stringify({ key }) });
      setAuthenticated(true);
      await inspectCurrentDevice();
      await refresh();
    } catch (error) {
      message(ui['login-message'], error.name === 'AbortError' ? 'The server took too long to respond. Please try again.' : error.message, 'error');
      ui['owner-key'].focus();
    } finally {
      ui['login-button'].disabled = false;
      ui['login-button'].textContent = 'Open player watch';
    }
  });

  ui.logout.addEventListener('click', async () => {
    ui.logout.disabled = true;
    try { await api('logout', { method: 'POST', body: '{}' }); setAuthenticated(false); ui['owner-key'].focus(); }
    catch (error) { ui['connection-status'].textContent = error.message || 'Sign out failed. Please try again.'; }
    finally { ui.logout.disabled = false; }
  });

  ui['enable-alerts'].addEventListener('click', enableAlerts);
  ui['disable-alerts'].addEventListener('click', async () => {
    if (currentDeviceId) return removeDevice(currentDeviceId);
    if (!browserSubscription || deviceBusy) return;
    setDeviceBusy(true);
    try { await browserSubscription.unsubscribe(); browserSubscription = null; }
    catch (error) { actionError(error); }
    finally { setDeviceBusy(false); }
  });
  ui['test-alert'].addEventListener('click', async () => {
    if (!currentDeviceId || deviceBusy || !authenticated) return;
    setDeviceBusy(true);
    try {
      await api('push/test', { method: 'POST', body: JSON.stringify({ id: currentDeviceId }) });
      pushFeedback = { text: 'Test alert sent. Check this device’s notifications.', tone: 'success' };
      message(alertMessage, pushFeedback.text, pushFeedback.tone);
    }
    catch (error) { actionError(error); }
    finally {
      setDeviceBusy(false);
    }
  });
  document.addEventListener('visibilitychange', () => { if (authenticated) { clearTimeout(pollTimer); if (!document.hidden) void refresh(); else schedule(); } });
  window.addEventListener('pageshow', () => { if (authenticated) void refresh(); });
  void refresh();
})();
