const validId = /^[A-Za-z0-9_-]{1,64}$/;

export function requestedArenaRoom(): string | undefined {
  const id = new URLSearchParams(window.location.search).get('room');
  return id && validId.test(id) ? id : undefined;
}

export function arenaInviteUrl(id?: string): string | undefined {
  if (!id || !validId.test(id)) return;
  // Keep test arenas isolated. Never forward the sender's query parameters or fragment.
  const origin = ['ascendavoid.com', 'www.ascendavoid.com', 'ascend.drewclark.io'].includes(location.hostname)
    ? 'https://ascendavoid.com' : location.origin;
  return new URL('/?room=' + id, origin).href;
}
