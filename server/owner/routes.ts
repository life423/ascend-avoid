import express, { type RequestHandler } from 'express';
import path from 'node:path';
import { OwnerAuth } from './auth';
import { moderationFor } from './nameModeration';
import { playerMonitor, ownerMonitorStore, type PlayerMonitor } from './monitor';
import { OwnerPush } from './push';
import { NativeOwnerPush, NativeCredentialError } from './native';
import type { MonitorStore } from './types';
import logger from '../utils/logger';

interface RouterOptions {
  auth?: OwnerAuth;
  store?: MonitorStore | null;
  monitor?: PlayerMonitor;
  push?: OwnerPush;
  native?: NativeOwnerPush;
}

/** A separate owner surface; the public game never subscribes to owner notifications. */
export function createOwnerRouter(distPath: string, options: RouterOptions = {}): express.Router {
  const router = express.Router();
  const auth = options.auth || new OwnerAuth();
  const store = options.store === undefined ? ownerMonitorStore : options.store;
  const monitor = options.monitor || playerMonitor;
  const push = options.push || new OwnerPush(store);
  const native = options.native || new NativeOwnerPush(store);
  // Say at startup which alert paths can work, so a silent phone can be traced to configuration (no secrets logged).
  logger.info(`Owner alerts: storage ${store ? 'ready' : 'NOT configured (no alerts can be sent)'}, `
    + `Android app ${native.available ? 'ready' : 'not configured'}, browser push ${push.available ? 'ready' : 'not configured'}`);
  if (store) monitor.onArenaJoin = (session, online) => Promise.allSettled([
    push.notifyJoin(session, online), native.notifyJoin(session, online),
  ]).then(([web, android]) => {
    // Counts only, never names or tokens: shows whether each join reached a device, was skipped by the cooldown, or failed.
    const summary = (result: PromiseSettledResult<{ delivered: number; removed: number; failed: number }>) => result.status === 'fulfilled'
      ? `delivered ${result.value.delivered}, failed ${result.value.failed}, expired ${result.value.removed}` : 'error';
    logger.info(`owner_alert room=${session.roomId} humans=${online} android(${summary(android)}) browser(${summary(web)})`);
  });
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  router.use('/api', (request, response, next) => {
    if (!auth.configured || !store) {
      response.status(404).json({ error: 'The private owner monitor has not been configured.' }); return;
    }
    if (!['GET', 'HEAD'].includes(request.method) && !auth.sameOrigin(request)) {
      response.status(403).json({ error: 'Open the owner dashboard to make this change.' }); return;
    }
    next();
  });
  router.post('/api/login', (request, response) => auth.login(request, response));
  // Native credentials grant self-service only. These routes intentionally precede
  // the admin gate; neither a game marker nor a device secret grants dashboard access.
  const nativeFailure = (response: express.Response, error: unknown): void => {
    if (error instanceof NativeCredentialError) { response.status(401).json({ error: 'Native owner device credentials were not accepted.' }); return; }
    response.status(503).json({ error: 'The Android device could not be updated. Please retry.' });
  };
  router.post('/api/native/refresh', (request, response) => {
    void native.refresh(request.body, request.body?.token).then(() => response.json({ ok: true })).catch(error => nativeFailure(response, error));
  });
  router.post('/api/native/session', (request, response) => {
    void native.authenticate(request.body).then(() => {
      auth.nativeSession(response);
      response.json({ ok: true });
    }).catch(error => nativeFailure(response, error));
  });
  router.post('/api/native/revoke', (request, response) => {
    void native.revoke(request.body).then(() => {
      auth.clearNativeSession(response);
      response.json({ ok: true });
    }).catch(error => nativeFailure(response, error));
  });
  const requireOwner: RequestHandler = (request, response, next) => {
    if (!auth.isOwner(request)) { response.status(401).json({ error: 'Owner login required.' }); return; }
    next();
  };
  router.use('/api', requireOwner);
  const moderation = moderationFor(store);
  router.post('/api/name-reports/:id', (request, response) => {
    const action = request.body?.action;
    if (!moderation || (action !== 'restrict' && action !== 'dismiss')) {
      response.status(400).json({ error: 'Choose a review action.' }); return;
    }
    void moderation.review(String(request.params.id), action).then(found => {
      if (!found) response.status(404).json({ error: 'This report was already handled.' });
      else response.json({ ok: true });
    }).catch(() => response.status(503).json({ error: 'Could not update this report. Please try again.' }));
  });
  router.post('/api/logout', (_request, response) => auth.logout(response));
  router.get('/api/native/config', (_request, response) => { response.json(native.config()); });
  router.post('/api/native/register', (request, response) => {
    if (!native.available) { response.status(503).json({ error: 'Android owner alerts have not been configured.' }); return; }
    void native.register(request.body?.token, request.body?.label).then(device => response.json(device)).catch(() => {
      response.status(400).json({ error: 'This Android device could not be registered. Remove an old device or retry.' });
    });
  });
  router.get('/api/snapshot', (_request, response) => {
    void Promise.all([monitor.snapshot(), push.status(), native.status(), moderation?.list().catch(() => null)]).then(([snapshot, status, android, reports]) => {
      response.json({ ...snapshot, nameReports: reports, push: { ...status, devices: [...status.devices, ...android.devices],
        native: { configured: android.configured, ...(android.reason ? { reason: android.reason } : {}) } } });
    }).catch(() => response.status(503).json({ error: 'Player history is temporarily unavailable. Live game play is unaffected.' }));
  });
  router.post('/api/push', (request, response) => {
    if (!push?.available) { response.status(503).json({ error: 'Owner push notifications have not been configured.' }); return; }
    void push.subscribe(request.body?.subscription, request.body?.label).then(device => response.json(device)).catch(() => {
      logger.warn('Owner device registration failed; no subscription details logged.');
      response.status(400).json({ error: 'This device could not be registered. Check browser notification permission and retry.' });
    });
  });
  router.delete('/api/push/:id', (request, response) => {
    const id = String(request.params.id);
    if (!/^[a-f0-9]{64}$/.test(id) || !store) { response.status(400).json({ error: 'Choose an authorized device.' }); return; }
    void store.update(data => { delete data.subscriptions[id]; delete data.nativeSubscriptions?.[id]; }).then(() => response.json({ ok: true })).catch(() => response.status(503).json({ error: 'Could not remove that device. Please retry.' }));
  });
  const tests = new Map<string, number>();
  router.post('/api/push/test', (request, response) => {
    const id = typeof request.body?.id === 'string' ? request.body.id : '';
    if (!/^[a-f0-9]{64}$/.test(id) || !store) { response.status(400).json({ error: 'Choose an authorized device.' }); return; }
    const now = Date.now();
    for (const [key, at] of tests) if (now - at >= 20_000) tests.delete(key);
    if (tests.has(id)) { response.status(429).json({ error: 'Please wait 20 seconds before another test alert.' }); return; }
    tests.set(id, now);
    void store.read().then(data => {
      if (data.nativeSubscriptions?.[id]) return native.test(id);
      if (data.subscriptions[id]) return push.test(id);
      throw new Error('Choose an authorized device.');
    }).then(result => {
      if (result.delivered < 1) {
        response.status(result.removed ? 410 : 503).json({ error: result.removed ? 'That device registration has expired. Enable alerts on this device again.' : 'The push provider did not accept the test alert. Please retry.' }); return;
      }
      response.json(result);
    }).catch(() => response.status(503).json({ error: 'The test alert could not be sent. Please retry.' }));
  });
  router.use('/api', (_request, response) => { response.status(404).json({ error: 'Unknown owner request.' }); });
  router.use(express.static(path.join(distPath, 'owner'), {
    setHeaders: response => { response.setHeader('Cache-Control', 'no-store'); },
  }));
  return router;
}
