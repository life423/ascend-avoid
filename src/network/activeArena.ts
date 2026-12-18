import type { Room } from 'colyseus.js';

// Only the current public connection may supply a player list or an invite.
class ActiveArena extends EventTarget {
    private current: Room | null = null;

    get room(): Room | null { return this.current; }
    set room(next: Room | null) {
        if (next === this.current) return;
        this.current = next;
        this.dispatchEvent(new Event('change'));
    }
}

export const activeArena = new ActiveArena();
