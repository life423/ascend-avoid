import type { Room } from 'colyseus.js';

// Keep the player list attached to the live public connection and out of private lessons.
export const activeArena: { room: Room | null } = { room: null };
