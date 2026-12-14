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
    'device-label-label', 'push-help', 'app-settings', 'check-app-alerts',
  ].map(id => [id, byId(id)]));
  const deviceList = byId('device-list');
  const reportList = byId('report-list');
  let lastReports = '';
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
  const nativeBridge = window.AscendOwnerNative;
  const inNativeApp = typeof nativeBridge?.postMessage === 'function';
  const ua = navigator.userAgent;
  const brands = navigator.userAgentData?.brands;
  const androidChrome = /Android/i.test(ua) && /Chrome\/[\d.]+/.test(ua)
    && !/\bwv\b|Version\/4\.0|EdgA|OPR|SamsungBrowser|DuckDuckGo|UCBrowser|Vivaldi|YaBrowser/i.test(ua)
    && (!Array.isArray(brands) || brands.some(item => item.brand === 'Google Chrome'));
  if (androidChrome && !nativeBridge) {
    const fallback = 'https://ascendavoid.com/owner/?openApp=help';
    byId('open-owner-app').href = 'intent://ascendavoid.com/owner/#Intent;scheme=https;package=io.drewclark.ascendavoid;S.browser_fallback_url=' + encodeURIComponent(fallback) + ';end';
    byId('app-launch').hidden = false;
    if (new URLSearchParams(location.search).get('openApp') === 'help') {
      byId('app-launch-help').textContent = 'The app did not open. Install or update Ascend Avoid, open it once, then try this button again. Browser controls are available below.';
    }
  }
  let nativeState = null;
  let nativeStatusError = '';
  let nativeChecking = false;
  let nativeRequestId = 0;
  const nativeRequests = new Map();
  let lastUpdated = 0;
  let pushFeedback = null;
  const savedDeviceKey = 'ascend.ownerDeviceId';
  const dateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

  if (!inNativeApp) {
    try { currentDeviceId = localStorage.getItem(savedDeviceKey) || ''; } catch { /* Storage is optional. */ }
  }
  ui['device-label'].value = inNativeApp ? 'My Ascend Avoid app' : navigator.maxTouchPoints > 0 ? 'My phone or tablet' : 'My computer';
  if (inNativeApp) {
    ui['device-label-label'].textContent = 'Name this app device';
    ui['push-help'].textContent = 'App alerts go only to your approved devices. Other players are not enrolled. Approved devices keep receiving alerts after sign out until removed. Android notification settings can affect delivery.';
  }

  function nativeCall(action, label) {
    if (!inNativeApp || !authenticated) return Promise.reject(new Error('Open the private owner page in the Ascend Avoid app and sign in to continue.'));
    return new Promise((resolve, reject) => {
      const id = String(++nativeRequestId);
      const timer = setTimeout(() => {
        nativeRequests.delete(id);
        reject(new Error('The Ascend Avoid app did not respond. Tap Check again, or reopen this owner page.'));
      }, action === 'enable' ? 90_000 : 15_000);
      nativeRequests.set(id, { resolve, reject, timer });
      try { nativeBridge.postMessage(JSON.stringify({ requestId: id, type: action, ...(label ? { label } : {}) })); }
      catch {
        clearTimeout(timer); nativeRequests.delete(id);
        reject(new Error('The Ascend Avoid app could not complete that action. Reopen this owner page and try again.'));
      }
    });
  }

  if (inNativeApp) nativeBridge.onmessage = event => {
    let reply;
    try { reply = JSON.parse(event.data); } catch { return; }
    if (!reply || typeof reply !== 'object' || typeof reply.requestId !== 'string') return;
    const pending = nativeRequests.get(reply.requestId);
    if (!pending) return;
    nativeRequests.delete(reply.requestId); clearTimeout(pending.timer);
    if (reply.ok === true) pending.resolve(reply.result && typeof reply.result === 'object' ? reply.result : {});
    else pending.reject(new Error(typeof reply.error === 'string' ? reply.error : 'The Ascend Avoid app could not update alerts. Please try again.'));
  };

  function applyNativeState(result) {
    if (result.supported !== false && !['granted', 'denied', 'default'].includes(result.permission)) {
      throw new Error('The Ascend Avoid app could not confirm notification permission. Tap Check again.');
    }
    if (result.enabled === true && (typeof result.id !== 'string' || !result.id || result.id.length > 128)) {
      throw new Error('The Ascend Avoid app could not identify its alert registration. Tap Check again.');
    }
    nativeState = {
      enabled: result.enabled === true,
      id: typeof result.id === 'string' ? result.id : '',
      permission: ['granted', 'denied', 'default'].includes(result.permission) ? result.permission : 'unknown',
      supported: result.supported !== false,
      reason: typeof result.reason === 'string' ? result.reason : '',
    };
    currentDeviceId = nativeState.enabled ? nativeState.id : '';
    nativeStatusError = '';
  }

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
      nativeState = null;
      nativeStatusError = '';
      nativeChecking = false;
      if (inNativeApp) currentDeviceId = '';
      for (const pending of nativeRequests.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Your owner session ended. Sign in again to continue.'));
      }
      nativeRequests.clear();
      ui['active-rows'].replaceChildren();
      ui['recent-rows'].replaceChildren();
      deviceList.replaceChildren();
      reportList.replaceChildren();
      lastReports = '';
      byId('review-result').textContent = '';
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
    if (inNativeApp) return nativeState?.supported === false ? nativeState.reason || 'This version of the Ascend Avoid app does not support owner alerts. Update the app and try again.' : '';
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
    const subscribed = inNativeApp ? nativeState?.enabled === true : !!browserSubscription;
    const known = subscribed && devices.some(device => device.id === currentDeviceId && (!inNativeApp || device.platform === 'android'));
    const configured = inNativeApp ? push.native?.configured === true : push.configured === true;
    const unsupported = pushSupport();
    const blocked = inNativeApp ? nativeState?.permission === 'denied' : typeof Notification !== 'undefined' && Notification.permission === 'denied';
    const permissionGranted = !inNativeApp || nativeState?.permission === 'granted';
    ui['enable-alerts'].textContent = inNativeApp ? 'Enable alerts in Ascend Avoid app' : 'Enable alerts on this device';
    ui['device-label-label'].textContent = inNativeApp ? 'Name this app device' : 'Name this device';
    ui['test-alert'].textContent = inNativeApp ? 'Send test to this app' : 'Send test alert';
    ui['disable-alerts'].textContent = inNativeApp ? 'Turn off alerts in this app' : 'Turn off on this device';
    ui['enable-alerts'].hidden = (known && permissionGranted) || (inNativeApp && blocked);
    ui['test-alert'].hidden = !known;
    ui['disable-alerts'].hidden = !known && !subscribed;
    ui['app-settings'].hidden = !inNativeApp || !blocked;
    ui['check-app-alerts'].hidden = !inNativeApp || (!blocked && !nativeStatusError);
    ui['enable-alerts'].disabled = deviceBusy || nativeChecking || !configured || !!unsupported || blocked || (inNativeApp && !!nativeStatusError);
    ui['test-alert'].disabled = deviceBusy || nativeChecking || !configured || !!unsupported || blocked || !permissionGranted;
    ui['disable-alerts'].disabled = deviceBusy;
    ui['app-settings'].disabled = deviceBusy || nativeChecking;
    ui['check-app-alerts'].disabled = deviceBusy || nativeChecking;
    ui['device-label'].disabled = deviceBusy || known || nativeChecking;
    for (const button of deviceList.querySelectorAll('button')) button.disabled = deviceBusy;
    if (deviceBusy) return;
    if (nativeChecking) { message(alertMessage, 'Checking alerts in the Ascend Avoid app…'); return; }
    if (pushFeedback) { message(alertMessage, pushFeedback.text, pushFeedback.tone); return; }
    if (!configured) message(alertMessage, inNativeApp ? push.native?.reason || 'Ascend Avoid app alerts have not been configured on the server yet.' : push.reason || 'Owner push alerts have not been configured on the server yet.', 'warning');
    else if (inNativeApp && nativeStatusError) message(alertMessage, nativeStatusError, 'error');
    else if (unsupported) message(alertMessage, unsupported, 'warning');
    else if (blocked) message(alertMessage, inNativeApp ? 'Android has blocked notifications for Ascend Avoid. Open app notification settings, allow alerts, then tap Check again.' : 'Notifications are blocked. Allow them in this site’s browser settings, then reload this page.', 'warning');
    else if (known) message(alertMessage, inNativeApp ? 'Alerts are enabled in this Ascend Avoid app. Send a test to check this device’s notifications.' : 'Alerts are enabled on this device. Use Send test alert to check delivery.', 'success');
    else message(alertMessage, inNativeApp ? 'Enable this Ascend Avoid app to receive private player alerts when the game is closed. Only your approved devices receive them.' : 'Enable this device to receive private owner alerts, including when the dashboard is closed. Delivery depends on your browser and device notification settings.');
  }

  function renderDevices(devices) {
    deviceList.replaceChildren();
    ui['devices-empty'].hidden = devices.length > 0;
    deviceList.hidden = devices.length === 0;
    for (const device of devices) {
      const item = document.createElement('li');
      const description = document.createElement('div');
      const name = document.createElement('p'); name.className = 'device-name';
      const current = (inNativeApp ? nativeState?.enabled : browserSubscription) && device.id === currentDeviceId;
      name.textContent = (typeof device.label === 'string' ? device.label : 'Owner device') + (current ? inNativeApp ? ' · This app' : ' · This device' : '');
      const details = document.createElement('p'); details.className = 'small-text';
      details.textContent = `${device.platform === 'android' ? 'Ascend Avoid app · ' : ''}Authorized ${niceDate(device.createdAt)}` + (Number.isFinite(device.lastSuccessAt) ? ` · Last sent ${niceDate(device.lastSuccessAt)}` : '');
      description.append(name, details);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'quiet-button'; remove.textContent = 'Remove device';
      remove.setAttribute('aria-label', `Remove ${typeof device.label === 'string' ? device.label : 'owner device'} from alerts`);
      remove.addEventListener('click', () => removeDevice(device.id));
      item.append(description, remove); deviceList.append(item);
    }
  }

  function renderReports(reports) {
    const key = JSON.stringify(reports ?? null);
    if (key === lastReports) return; // preserve keyboard focus across live polling
    lastReports = key;
    byId('report-count').textContent = reports ? reports.filter(r => !r.restricted).length + ' pending' : 'Unavailable';
    reportList.replaceChildren();
    for (const report of reports ?? []) {
      const item = document.createElement('li');
      const info = document.createElement('div');
      const nickname = document.createElement('strong');
      nickname.textContent = report.name;
      const detail = document.createElement('p');
      detail.className = 'small-text';
      detail.textContent = [report.restricted ? 'Restricted' : report.reason, niceDate(report.createdAt)].join(' · ');
      info.append(nickname, detail);
      item.append(info);
      const action = (label, value) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'quiet-button';
        button.textContent = label;
        button.onclick = async () => {
          for (const b of item.querySelectorAll('button')) b.disabled = true;
          try {
            await api('name-reports/' + encodeURIComponent(report.id), { method: 'POST', body: JSON.stringify({action:value}) });
            byId('review-result').textContent = report.restricted ? 'Restriction lifted.' : value === 'restrict' ? 'Name restricted.' : 'Report dismissed.';
            await refresh();
          } catch (error) {
            byId('review-result').textContent = error.message;
            for (const b of item.querySelectorAll('button')) b.disabled = false;
          }
        };
        item.append(button);
      };
      if (!report.restricted) action('Restrict name', 'restrict');
      action(report.restricted ? 'Lift restriction' : 'Dismiss', 'dismiss');
      reportList.append(item);
    }
  }

  function render(data) {
    snapshot = data;
    renderReports(data.nameReports);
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
    const expected = generation;
    if (inNativeApp) {
      nativeChecking = true;
      renderPushControls();
      try {
        const result = await nativeCall('status');
        if (expected !== generation || !authenticated) return;
        applyNativeState(result);
      } catch (error) {
        if (expected !== generation || !authenticated) return;
        nativeStatusError = error.message || 'Alerts could not be checked in the Ascend Avoid app. Tap Check again.';
      } finally {
        if (expected === generation && authenticated) {
          nativeChecking = false;
          if (snapshot) renderDevices(Array.isArray(snapshot.push?.devices) ? snapshot.push.devices : []);
          renderPushControls();
        }
      }
      return;
    }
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
        if (inNativeApp) void inspectCurrentDevice();
        else {
          const loginGeneration = generation;
          await inspectCurrentDevice();
          if (!authenticated || loginGeneration !== generation) return;
        }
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
    if (deviceBusy || nativeChecking || !authenticated || !(inNativeApp ? snapshot?.push?.native?.configured : snapshot?.push?.configured)) return;
    const unsupported = pushSupport();
    if (unsupported) { message(alertMessage, unsupported, 'warning'); return; }
    setDeviceBusy(true);
    if (inNativeApp) {
      message(alertMessage, 'Allow notifications in the Ascend Avoid app prompt, then wait while this app is registered.');
      const expected = generation;
      try {
        const result = await nativeCall('enable', ui['device-label'].value.trim() || 'My Ascend Avoid app');
        if (!authenticated || expected !== generation) return;
        applyNativeState(result);
        if (!nativeState.enabled || nativeState.permission !== 'granted') {
          pushFeedback = { text: nativeState.permission === 'denied' ? 'Android has blocked Ascend Avoid notifications. Open app notification settings, allow alerts, then tap Check again.' : 'App alerts were not enabled. You can try again whenever you’re ready.', tone: 'warning' };
        }
        await refresh();
      } catch (error) { if (authenticated && expected === generation) actionError(error); }
      finally { setDeviceBusy(false); }
      return;
    }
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
    const expected = generation;
    setDeviceBusy(true);
    try {
      if (inNativeApp && id === currentDeviceId) {
        const result = await nativeCall('disable');
        if (!authenticated || expected !== generation) return;
        applyNativeState(result);
      } else await api('push/' + encodeURIComponent(id), { method: 'DELETE' });
      if (id === currentDeviceId) {
        if (browserSubscription) {
          try { await browserSubscription.unsubscribe(); } catch { /* Server revocation already stopped delivery. */ }
        }
        browserSubscription = null;
        currentDeviceId = '';
        if (!inNativeApp) try { localStorage.removeItem(savedDeviceKey); } catch { /* Storage is optional. */ }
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
      if (inNativeApp) void inspectCurrentDevice();
      else await inspectCurrentDevice();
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
  ui['check-app-alerts'].addEventListener('click', () => {
    if (!inNativeApp || deviceBusy || nativeChecking || !authenticated) return;
    pushFeedback = null;
    void inspectCurrentDevice();
  });
  ui['app-settings'].addEventListener('click', async () => {
    if (!inNativeApp || deviceBusy || !authenticated) return;
    const expected = generation;
    setDeviceBusy(true);
    try {
      await nativeCall('settings');
      if (!authenticated || expected !== generation) return;
      pushFeedback = { text: 'Allow Ascend Avoid notifications in Android settings, then return here and tap Check again.', tone: 'warning' };
    } catch (error) { if (authenticated && expected === generation) actionError(error); }
    finally { setDeviceBusy(false); }
  });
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
      pushFeedback = { text: inNativeApp ? 'Test request accepted. Check Ascend Avoid in this device’s notifications.' : 'Test request accepted. Check this device’s notifications.', tone: 'success' };
      message(alertMessage, pushFeedback.text, pushFeedback.tone);
    }
    catch (error) { actionError(error); }
    finally {
      setDeviceBusy(false);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!authenticated) return;
    clearTimeout(pollTimer);
    if (!document.hidden) {
      if (inNativeApp && !deviceBusy && !nativeChecking) { pushFeedback = null; void inspectCurrentDevice(); }
      void refresh();
    } else schedule();
  });
  window.addEventListener('pageshow', () => {
    if (!authenticated) return;
    if (inNativeApp && !deviceBusy && !nativeChecking) void inspectCurrentDevice();
    void refresh();
  });
  void refresh();
})();
