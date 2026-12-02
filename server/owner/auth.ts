import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Request, Response } from 'express';

const COOKIE = 'ascend_owner';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const GAME_COOKIE = 'ascend_owner_game';
const GAME_SESSION_SECONDS = 24 * 60 * 60;

function digest(value: string): Buffer { return createHash('sha256').update(value).digest(); }
function signingKey(): string { return process.env.OWNER_ACCESS_KEY || ''; }
function validKey(key: string): boolean { return key.length >= 32 && key.length <= 512; }

function authenticated(request: IncomingMessage | undefined, key: string, now = Date.now(), gameOnly = false): boolean {
  if (!request || !validKey(key)) return false;
  const name = gameOnly ? GAME_COOKIE : COOKIE;
  const cookie = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
  const token = cookie?.slice(name.length + 1) || '';
  if (token.length > 256) return false;
  const [expiry, nonce, signature, extra] = token.split('.');
  if (extra !== undefined || !/^\d{10,13}$/.test(expiry || '') || !/^[a-f0-9]{32}$/.test(nonce || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return false;
  const expires = Number(expiry);
  if (expires <= now || expires > now + (gameOnly ? GAME_SESSION_SECONDS : SESSION_SECONDS) * 1000 + 60_000) return false;
  const expected = createHmac('sha256', key).update(`${gameOnly ? 'native-game|' : ''}${expiry}.${nonce}`).digest('hex');
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

/** Only a server-verified HttpOnly owner session can label a game connection as the owner. */
export function isOwnerRequest(request: IncomingMessage | undefined): boolean {
  return authenticated(request, signingKey()) || authenticated(request, signingKey(), Date.now(), true);
}

export class OwnerAuth {
  private attempts = new Map<string, { startedAt: number; count: number }>();
  constructor(private key = signingKey(), private now: () => number = Date.now) {}
  get configured(): boolean { return validKey(this.key); }
  isOwner(request: IncomingMessage): boolean { return authenticated(request, this.key, this.now()); }

  /** Native credentials can mint only a gameplay marker, never an admin session. */
  nativeSession(response: Response): void {
    if (!this.configured) throw new Error('Owner session is not configured.');
    const body = `${this.now() + GAME_SESSION_SECONDS * 1000}.${randomBytes(16).toString('hex')}`;
    const token = `${body}.${createHmac('sha256', this.key).update(`native-game|${body}`).digest('hex')}`;
    response.setHeader('Set-Cookie', `${GAME_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${GAME_SESSION_SECONDS}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }

  clearNativeSession(response: Response): void {
    response.setHeader('Set-Cookie', `${GAME_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }

  sameOrigin(request: Request): boolean {
    const expected = process.env.NODE_ENV === 'production'
      ? (process.env.OWNER_PUBLIC_ORIGIN || 'https://ascendavoid.com')
      : `${request.protocol}://${request.get('host')}`;
    return request.get('origin') === expected;
  }

  login(request: Request, response: Response): void {
    const now = this.now();
    for (const [key, attempt] of this.attempts) if (now - attempt.startedAt >= 60_000) this.attempts.delete(key);
    const source = request.socket.remoteAddress || 'unknown';
    const supplied = typeof request.body?.key === 'string' ? request.body.key : '';
    if (!this.configured || supplied.length > 512 || !timingSafeEqual(digest(supplied), digest(this.key))) {
      // Ingress may put everyone behind one socket address. Failed attempts must
      // never lock out someone who supplies the correct, high-entropy owner key.
      const previous = this.attempts.get(source);
      if (!previous && this.attempts.size >= 1024) {
        response.setHeader('Retry-After', '60');
        response.status(429).json({ error: 'Too many login attempts. Please wait a minute.' }); return;
      }
      const attempt = previous || { startedAt: now, count: 0 };
      attempt.count++;
      this.attempts.set(source, attempt);
      if (attempt.count > 8) {
        response.setHeader('Retry-After', '60');
        response.status(429).json({ error: 'Too many login attempts. Please wait a minute.' }); return;
      }
      response.status(401).json({ error: 'That owner access key was not accepted.' }); return;
    }
    this.attempts.delete(source);
    const body = `${now + SESSION_SECONDS * 1000}.${randomBytes(16).toString('hex')}`;
    const token = `${body}.${createHmac('sha256', this.key).update(body).digest('hex')}`;
    response.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    response.json({ ok: true });
  }

  logout(response: Response): void {
    response.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    response.json({ ok: true });
  }
}
