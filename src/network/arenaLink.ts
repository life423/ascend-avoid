export const ARENA_LINK_EVENT = 'ascend:arena-link-status';
let notice = '';

export function requestedArenaRoom(): string | undefined {
  const id = new URLSearchParams(window.location.search).get('room');
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : undefined;
}

export function arenaLinkNotice(): string { return notice; }

export function linkedArenaUnavailable(): void {
  notice = 'That arena is full or closed. Play will enter another public arena.';
  window.dispatchEvent(new Event(ARENA_LINK_EVENT));
}
