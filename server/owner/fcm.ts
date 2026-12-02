import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const PACKAGE = 'io.drewclark.ascendavoid';
const MAX_BODY = 65536;

export interface AndroidFirebaseOptions {
  projectId: string;
  applicationId: string;
  apiKey: string;
  gcmSenderId: string;
  packageName: typeof PACKAGE;
}
interface Configuration { options: AndroidFirebaseOptions; email: string; key: KeyObject; keyId?: string }
export interface FcmOptions {
  androidConfig?: string;
  serviceAccount?: string;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}
export interface NativeMessage {
  type: 'test' | 'human-joined';
  roomId: string;
  playerName: string;
  online: number;
  title: string;
  body: string;
}
export interface NativeSender {
  readonly configured: boolean;
  readonly options: AndroidFirebaseOptions | null;
  send(token: string, message: NativeMessage): Promise<void>;
}
export class FcmDeliveryError extends Error {
  constructor(readonly expired = false) { super('Android notification delivery was not accepted.'); }
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function parseConfiguration(android: string, account: string): Configuration | null {
  try {
    if (!android || android.length > 4096 || !account || account.length > 20000) return null;
    const config: unknown = JSON.parse(android), service: unknown = JSON.parse(account);
    if (!object(config) || !object(service) || typeof config.projectId !== 'string'
      || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.projectId)
      || typeof config.gcmSenderId !== 'string' || !/^\d{6,20}$/.test(config.gcmSenderId)
      || typeof config.applicationId !== 'string' || !new RegExp(`^1:${config.gcmSenderId}:android:[a-f0-9]{8,64}$`).test(config.applicationId)
      || typeof config.apiKey !== 'string' || !/^[A-Za-z0-9_-]{30,100}$/.test(config.apiKey)
      || (config.packageName !== undefined && config.packageName !== PACKAGE)
      || service.type !== 'service_account' || service.project_id !== config.projectId
      || typeof service.client_email !== 'string' || !new RegExp(`^[a-z0-9-]+@${config.projectId}\\.iam\\.gserviceaccount\\.com$`).test(service.client_email)
      || (service.token_uri !== undefined && service.token_uri !== TOKEN_URL)
      || typeof service.private_key !== 'string' || service.private_key.length > 12000) return null;
    const key = createPrivateKey(service.private_key);
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength || 0) < 2048) return null;
    if (service.private_key_id !== undefined && (typeof service.private_key_id !== 'string' || !/^[a-f0-9]{20,100}$/.test(service.private_key_id))) return null;
    return { options: { projectId: config.projectId, applicationId: config.applicationId, apiKey: config.apiKey,
      gcmSenderId: config.gcmSenderId, packageName: PACKAGE }, email: service.client_email, key,
      ...(typeof service.private_key_id === 'string' ? { keyId: service.private_key_id } : {}) };
  } catch { return null; }
}

/** Fixed Google endpoints; caller-controlled tokens and service JSON cannot select a URL. */
export class FcmSender implements NativeSender {
  readonly configured: boolean;
  readonly options: AndroidFirebaseOptions | null;
  private readonly config: Configuration | null;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly timeout: number;
  private token: { value: string; expiresAt: number } | null = null;
  private tokenRequest: Promise<string> | null = null;
  constructor(options: FcmOptions = {}) {
    this.config = parseConfiguration(options.androidConfig ?? process.env.OWNER_FCM_ANDROID_CONFIG_JSON ?? '',
      options.serviceAccount ?? process.env.OWNER_FCM_SERVICE_ACCOUNT_JSON ?? '');
    this.configured = this.config !== null;
    this.options = this.config?.options || null;
    this.fetcher = options.fetch || fetch;
    this.now = options.now || Date.now;
    this.timeout = Math.min(10000, Math.max(1, options.timeoutMs || 10000));
  }
  private async request(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
    try {
      const response = await this.fetcher(url, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(this.timeout) });
      const reader = response.body?.getReader();
      let raw = '';
      if (reader) {
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.byteLength;
            if (size > MAX_BODY) throw new Error('Response too large.');
            chunks.push(part.value);
          }
          raw = Buffer.concat(chunks).toString('utf8');
        } finally { await reader.cancel().catch(() => {}); }
      }
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return { ok: response.ok, status: response.status, body: object(parsed) ? parsed : {} };
    } catch { throw new FcmDeliveryError(); }
  }
  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - this.now() > 60000) return this.token.value;
    if (this.tokenRequest) return this.tokenRequest;
    const work = this.obtainToken();
    this.tokenRequest = work;
    try { return await work; } finally { if (this.tokenRequest === work) this.tokenRequest = null; }
  }
  private async obtainToken(): Promise<string> {
    if (!this.config) throw new FcmDeliveryError();
    const issuedAt = Math.floor(this.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', ...(this.config.keyId ? { kid: this.config.keyId } : {}) })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ iss: this.config.email, scope: SCOPE, aud: TOKEN_URL, iat: issuedAt, exp: issuedAt + 3600 })).toString('base64url');
    const unsigned = `${header}.${claims}`;
    const jwt = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), this.config.key).toString('base64url')}`;
    const response = await this.request(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString() });
    const expires = response.body.expires_in;
    if (!response.ok || typeof response.body.access_token !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(response.body.access_token)
      || typeof expires !== 'number' || !Number.isFinite(expires) || expires < 120 || expires > 3600) throw new FcmDeliveryError();
    this.token = { value: response.body.access_token, expiresAt: this.now() + expires * 1000 };
    return this.token.value;
  }
  async send(token: string, message: NativeMessage): Promise<void> {
    if (!this.config || !/^[A-Za-z0-9_:-]{20,4096}$/.test(token)) throw new FcmDeliveryError();
    const response = await this.request(`https://fcm.googleapis.com/v1/projects/${this.config.options.projectId}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${await this.accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token,
        data: { type: message.type, roomId: message.roomId, playerName: message.playerName, online: String(message.online), title: message.title, body: message.body },
        android: { priority: 'HIGH', ttl: '60s', restricted_package_name: PACKAGE } } }),
    });
    if (response.status === 401) this.token = null;
    if (response.ok && typeof response.body.name === 'string') return;
    const error = response.body.error;
    const details = object(error) && Array.isArray(error.details) ? error.details : [];
    const expired = details.some(detail => object(detail) && detail['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError' && detail.errorCode === 'UNREGISTERED');
    throw new FcmDeliveryError(expired);
  }
}
