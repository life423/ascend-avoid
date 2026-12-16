export function requestedArenaRoom(): string | undefined {
  const id = new URLSearchParams(window.location.search).get('room');
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : undefined;
}
