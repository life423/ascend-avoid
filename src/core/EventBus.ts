export const GameEvents = {
    MULTIPLAYER_CONNECTED: 'multiplayer:connected',
    MULTIPLAYER_DISCONNECTED: 'multiplayer:disconnected',
    MULTIPLAYER_STATE_UPDATE: 'multiplayer:stateUpdate',
    PLAYER_JOINED: 'player:joined',
} as const;

/** A bus belongs to one arena session. Discarding that session releases its listeners. */
export class EventBus {
    private readonly listeners = new Map<string, Set<(data: unknown) => void>>();

    on<T>(event: string, callback: (data: T) => void): void {
        let listeners = this.listeners.get(event);
        if (!listeners) {
            listeners = new Set();
            this.listeners.set(event, listeners);
        }
        listeners.add(callback as (data: unknown) => void);
    }

    emit(event: string, data: unknown): void {
        this.listeners.get(event)?.forEach(callback => {
            try { callback(data); }
            catch (error) { console.error("Arena listener failed", event, error); }
        });
    }
}
