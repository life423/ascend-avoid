const validId = /^[A-Za-z0-9_-]{1,64}$/;
const publicOrigin = 'https://ascendavoid.com';

export function requestedArenaRoom(): string | undefined {
  const id = new URLSearchParams(window.location.search).get('room');
  return id && validId.test(id) ? id : undefined;
}

export function arenaInviteUrl(id?: string, page: Pick<Location, 'protocol' | 'origin' | 'hostname'> = location,
  serverUrl: string | undefined = import.meta.env?.VITE_SERVER_URL): string | undefined {
  if (!id || !validId.test(id)) return;
  // Keep staging arenas isolated. Never forward the sender's query parameters or fragment.
  let origin = page.origin;
  if (page.protocol === 'capacitor:') {
    // The bundled app's local origin isn't reachable by friends. Use its public game server.
    try {
      const server = new URL(serverUrl ?? 'wss://ascendavoid.com');
      if (server.protocol !== 'wss:' || server.username || server.password) return;
      origin = 'https://' + server.host;
    } catch { return; }
  } else if (page.protocol !== 'http:' && page.protocol !== 'https:') {
    return;
  } else if (['ascendavoid.com', 'www.ascendavoid.com', 'ascend.drewclark.io'].includes(page.hostname)) {
    origin = publicOrigin;
  }
  return new URL('/?room=' + id, origin).href;
}
