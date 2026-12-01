import express, { type RequestHandler } from 'express';
import path from 'node:path';
import { OwnerAuth } from './auth';
import { playerMonitor, ownerMonitorStore } from './monitor';
import { OwnerPush } from './push';
import logger from '../utils/logger';

/** A separate owner surface; the public game never subscribes to owner notifications. */
export function createOwnerRouter(distPath: string): express.Router {
  const router = express.Router();
  const auth = new OwnerAuth();
  const push = ownerMonitorStore ? new OwnerPush(ownerMonitorStore) : null;
  if (push) playerMonitor.onArenaJoin = (session, online) => push.notifyJoin(session, online).then(() => {});
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  router.use('/api', (request, response, next) => {
    if (!auth.configured || !ownerMonitorStore) {
      response.status(404).json({ error: 'The private owner monitor has not been configured.' }); return;
    }
    if (!['GET', 'HEAD'].includes(request.method) && !auth.sameOrigin(request)) {
      response.status(403).json({ error: 'Open the owner dashboard to make this change.' }); return;
    }
    next();
  });
  router.post('/api/login', (request, response) => auth.login(request, response));
  const requireOwner: RequestHandler = (request, response, next) => {
    if (!auth.isOwner(request)) { response.status(401).json({ error: 'Owner login required.' }); return; }
    next();
  };
  router.use('/api', requireOwner);
  router.post('/api/logout', (_request, response) => auth.logout(response));
  router.get('/api/snapshot', (_request, response) => {
    void Promise.all([playerMonitor.snapshot(), push?.status()]).then(([snapshot, status]) => {
      response.json({ ...snapshot, push: status || { configured: false, publicKey: null, devices: [] } });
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
    if (!/^[a-f0-9]{64}$/.test(id) || !push) { response.status(400).json({ error: 'Choose an authorized device.' }); return; }
    void push.remove(id).then(() => response.json({ ok: true })).catch(() => response.status(503).json({ error: 'Could not remove that device. Please retry.' }));
  });
  const tests = new Map<string, number>();
  router.post('/api/push/test', (request, response) => {
    const id = typeof request.body?.id === 'string' ? request.body.id : '';
    if (!/^[a-f0-9]{64}$/.test(id) || !push?.available) { response.status(400).json({ error: 'Choose an authorized device.' }); return; }
    const now = Date.now();
    for (const [key, at] of tests) if (now - at >= 20_000) tests.delete(key);
    if (tests.has(id)) { response.status(429).json({ error: 'Please wait 20 seconds before another test alert.' }); return; }
    tests.set(id, now);
    void push.test(id).then(result => {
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
