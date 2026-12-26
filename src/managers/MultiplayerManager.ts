import type { SyncedGameState, SyncedPlayer } from '../types/synced';
import { isPracticeLesson, type PracticeLesson } from '../../server/practice/definitions';
import { Client, Room } from 'colyseus.js';
import { type EventBus, GameEvents } from '../core/EventBus';
import { GAME } from '../../server/constants/gameConstants';
import { NAME_EVENT, playerName, replaceRestrictedName } from '../core/PlayerName';
import { FAMILY_CHANGED, publicName, safeNames, visibleName } from '../core/NameSafety';
import { activeArena } from '../network/activeArena';

/** The server's answer when the arena to reconnect to no longer exists (Colyseus MATCHMAKE_INVALID_ROOM_ID) */
const ARENA_CLOSED = 4212;
/** A WebSocket close code the server treats as leaving on purpose (Colyseus WS_CLOSE_CONSENTED) */
const CONSENTED_CLOSE = 4000;
/**
 * How long after the server was last heard from the client keeps trying to take back its creature: up to 20 s
 * for the server to notice the drop (pings every 5 s, 3 misses) plus its 20 s hold. Measured from the last
 * message, not from when the client notices, so an app that comes back after minutes in the background goes
 * straight to a fresh creature instead of retrying a hold that has long expired.
 */
const RESUME_WINDOW_MS = 40_000;

export type OnlineSession = { kind: 'play'; preview?: boolean; roomId?: string } | { kind: 'practice'; lesson: PracticeLesson; token: string; sequence?: boolean };

export class MultiplayerManager {
    lifeGoal: import('../../server/systems/lifeGoals').GoalNotice | null = null;
    private generation = 0;
    private disposed = false;
    private reconnectionToken = '';
    /** Until when (Date.now()) a dropped public arena may still be holding this player's creature */
    private resumeUntil = 0;
    /**
     * When (Date.now()) the server last sent anything. Wall-clock time, because a sleeping phone can pause the
     * monotonic clock that performance.now() follows, which would make a long-expired hold look fresh.
     */
    private lastHeard = 0;
    private client: Client | null = null;
    private room: Room | null = null;
    private eventBus: EventBus;
    private connecting: Promise<boolean> | null = null;
    /** Round trip to the server in ms, measured every couple of seconds (0 until the first reply) */
    roundTripMs: number = 0;
    private pingTimer: ReturnType<typeof setInterval> | null = null;

    constructor(eventBus: EventBus, readonly session: OnlineSession = { kind: 'play' }) {
        this.eventBus = eventBus;
    }

    /**
     * Get WebSocket URL based on environment
     */
    private getWebSocketUrl(): string {
        if (process.env.NODE_ENV !== 'production' && !import.meta.env?.PROD) return 'ws://localhost:3000';
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return protocol + '//' + window.location.host;
    }

    connect(): Promise<boolean> {
        if (this.connecting) return this.connecting;
        if (this.disposed || this.room) return Promise.resolve(this.isConnected());
        this.connecting = this.openRoom().finally(() => { this.connecting = null; });
        return this.connecting;
    }

    /** A late connection is left immediately, even after an exit or a timeout. */
    private async openRoom(): Promise<boolean> {
        const generation = ++this.generation;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
            const client = new Client(this.getWebSocketUrl());
            this.client = client;
            const join = this.session.kind === 'practice'
                ? (this.reconnectionToken ? client.reconnect(this.reconnectionToken) : client.create('tutorial_room', { name: this.getPlayerName(), token: this.session.token, lesson: this.session.lesson, sequence: this.session.sequence }))
                : this.openPublicArena(client, generation);
            const accepted = join.then(room => {
                if (generation !== this.generation || this.disposed) { void room.leave(); throw new Error('Obsolete connection'); }
                return room;
            });
            const room = await Promise.race([accepted, new Promise<never>((_, reject) => {
                timeout = setTimeout(() => reject(new Error('Connection timed out')), 10000);
            })]);
            if (generation !== this.generation || this.disposed) { void room.leave(); return false; }
            this.room = room;
            this.reconnectionToken = room.reconnectionToken;
            this.setupRoomHandlers();
            this.eventBus.emit(GameEvents.MULTIPLAYER_CONNECTED, { roomId: room.id, sessionId: room.sessionId });
            return true;
        } catch {
            if (generation !== this.generation || this.disposed) return false;
            this.generation++; // Invalidates a successful response arriving after the timeout.
            // An expired private reconnection may create a new private lesson, never a live room.
            // A public arena keeps its token until RESUME_WINDOW_MS has passed (see openPublicArena).
            if (this.session.kind === 'practice') this.reconnectionToken = '';
            return false;
        } finally {
            if (timeout) clearTimeout(timeout);
        }
    }

    /** Invites and owner alerts target a specific public arena; stale links fall back once. */
    private async openPublicArena(client: Client, generation: number): Promise<Room> {
        if (this.session.kind !== 'play') throw new Error('Expected a public arena session');
        // After a dropped connection, take back the same creature. The server keeps it for RECONNECT_SECONDS
        // once it notices the drop (which can itself take a few pings), so keep asking until RESUME_WINDOW_MS
        // has passed. Only a closed arena, or the end of that window, sends the player to a fresh creature.
        const token = this.reconnectionToken;
        if (token && Date.now() < this.resumeUntil) {
            try {
                const room = await client.reconnect(token);
                if (room.name === GAME.ROOM_NAME) {
                    if (generation === this.generation && !this.disposed) this.eventBus.emit('multiplayer:resumed', {});
                    return room;
                }
                await room.leave();
            } catch (error) {
                if (generation !== this.generation || this.disposed) throw new Error('Obsolete connection');
                // Not ready yet (the server still holds the old connection) or no network: try again shortly.
                if ((error as { code?: unknown })?.code !== ARENA_CLOSED) throw error;
            }
        }
        this.reconnectionToken = '';
        const options = { name: this.getPlayerName() };
        const roomId = this.session.roomId;
        if (roomId) {
            try {
                const room = await client.joinById(roomId, options);
                if (room.name === GAME.ROOM_NAME) return room;
                await room.leave();
            } catch {
                if (generation !== this.generation || this.disposed) throw new Error('Obsolete connection');
            }
            if (generation !== this.generation || this.disposed) throw new Error('Obsolete connection');
            this.session.roomId = undefined;
        }
        const room = await client.joinOrCreate(GAME.ROOM_NAME, options);
        if (roomId && generation === this.generation && !this.disposed) this.eventBus.emit("multiplayer:arenaFallback", {});
        return room;
    }

    /** Only Play may open a public connection from the entry dialog. Wait for a playable snapshot. */
    async joinArena(): Promise<boolean> {
        if (this.session.kind !== 'play' || !await this.connect()) return false;
        const room = this.room;
        if (!room || this.disposed) return false;
        const joined = Boolean(this.getLocalPlayer()) || await new Promise<boolean>(resolve => {
            const finish = (ok: boolean) => {
                clearTimeout(timer);
                room.onStateChange.remove(check);
                room.onLeave.remove(left);
                resolve(ok);
            };
            const check = () => { if (room.state?.players?.has(room.sessionId)) finish(true); };
            const left = () => finish(false);
            const timer = setTimeout(left, 8000);
            room.onStateChange(check);
            room.onLeave(left);
        });
        if (this.disposed || this.room !== room) return false;
        if (!joined) {
            this.stopPinging();
            if (activeArena.room === room) activeArena.room = null;
            this.room = null;
            void room.leave();
            return false;
        }
        this.session.preview = false;
        return true;
    }

    /**
     * Set up room event handlers
     */
    private setupRoomHandlers(): void {
        window.removeEventListener(NAME_EVENT, this.onNameChange);
        window.addEventListener(NAME_EVENT, this.onNameChange);
        window.addEventListener(FAMILY_CHANGED, this.onNameChange);
        window.removeEventListener('pagehide', this.onPageHide);
        window.addEventListener('pagehide', this.onPageHide);
        if (!this.room) {
            console.error('❌ Cannot setup room handlers - no room instance');
            return;
        }

        const room = this.room;
        if (this.session.kind === 'play') activeArena.room = room;
        const current = () => this.room === room && !this.disposed;
        const onMessage = <T>(type: string, handler: (data: T) => void) => room.onMessage<T>(type, data => {
            if (current()) handler(data);
        });

        this.lifeGoal = null;
        onMessage('lifeGoal', (goal: NonNullable<typeof this.lifeGoal>) => { if (this.session.kind === 'play' && !this.session.preview) this.lifeGoal = goal; });
        onMessage('nameAdjusted', (data: { name: unknown }) => {
            if (!safeNames()) replaceRestrictedName(data.name);
        });
        // Apply visibility before building any toast, knockout cause or feed text.
        const display = (id?: string, name?: string) => name && this.session.kind === 'play' ? visibleName(id, name, id === room.sessionId) : name;

        // Handle state changes
        this.lastHeard = Date.now();
        this.room.onStateChange((state) => {
            if (!current()) return;
            this.lastHeard = Date.now();
            this.eventBus.emit(GameEvents.MULTIPLAYER_STATE_UPDATE, state);
        });

        // Handle messages from server
        onMessage('playerJoined', (data: { id: string; name: string }) => {
            this.eventBus.emit(GameEvents.PLAYER_JOINED, { ...data, name: display(data.id, data.name) });
        });

        onMessage('pong', (data: { t: number }) => {
            this.lastHeard = Date.now();
            const sample = performance.now() - Number(data?.t);
            if (!(sample >= 0 && sample < 5000)) return;
            this.roundTripMs = this.roundTripMs === 0 ? sample : this.roundTripMs * 0.7 + sample * 0.3;
        });
        this.startPinging();

        for (const type of ['playerLeft', 'capture', 'partCollected', 'weaponAssembled', 'weaponPlaced', 'gustHit']) onMessage(type, () => {});

        // Moments worth showing everyone: who shoved whom off the edge, who took the jackpot
        onMessage('combatReward', (data) => this.eventBus.emit('multiplayer:combatReward', data));
        onMessage('gustGems', (data: { id: string; targetId: string; gems: number }) => this.eventBus.emit('multiplayer:gustGems', data));
        onMessage('credit', (data: { byId?: string; by?: string; targetId: string; target: string; struckId?: string; struckName?: string }) => this.eventBus.emit('multiplayer:credit', {
            ...data, by: display(data.byId, data.by), target: display(data.targetId, data.target),
            struckName: display(data.struckId, data.struckName),
        }));
        onMessage('weaponTheft', (data: { byId: string; by: string; fromId: string; from: string }) => this.eventBus.emit('multiplayer:weaponTheft', {
            ...data, by: display(data.byId, data.by), from: display(data.fromId, data.from),
        }));
        onMessage('jackpot', (data: { byId: string; by: string }) => this.eventBus.emit('multiplayer:jackpot', { ...data, by: display(data.byId, data.by) }));
        onMessage('breakout', (data: { id: string; name: string; captorId: string; captor: string }) => this.eventBus.emit('multiplayer:breakout', {
            ...data, name: display(data.id, data.name), captor: display(data.captorId, data.captor),
        }));
        onMessage('burst', (data) => this.eventBus.emit('multiplayer:burst', data));
        onMessage('impact', (data) => this.eventBus.emit('multiplayer:impact', data));
        onMessage('critterHit', (data: { id: string; targetId: string; gems: number; bonus?: number }) => this.eventBus.emit('multiplayer:critterHit', data));
        onMessage('launch', (data) => this.eventBus.emit('multiplayer:launch', data));
        onMessage('loadedTurnStopped', (data) => this.eventBus.emit('multiplayer:loadedTurnStopped', data));
        onMessage('relicCometResult', (data) => this.eventBus.emit('multiplayer:relicCometResult', data));
        onMessage('parry', (data) => this.eventBus.emit('multiplayer:parry', data));
        onMessage('surge', (data) => this.eventBus.emit('multiplayer:surge', data));
        onMessage('blast', (data) => this.eventBus.emit('multiplayer:blast', data));
        onMessage('exhale', (data) => this.eventBus.emit('multiplayer:exhale', data));
        onMessage('wallSlip', (data) => this.eventBus.emit('multiplayer:wallSlip', data));
        onMessage('roundOver', (data: { round?: unknown; nextAt?: unknown; standings?: { id?: unknown; name?: unknown; gems?: unknown }[]; awards?: { kind?: unknown; id?: unknown; name?: unknown; count?: unknown }[]; next?: unknown }) => this.eventBus.emit('multiplayer:roundOver', {
            round: Number(data?.round) || 0,
            nextAt: Number(data?.nextAt) || 0,
            next: String(data?.next ?? ''),
            awards: (Array.isArray(data?.awards) ? data.awards : []).map(award => ({ kind: String(award?.kind ?? ''), id: String(award?.id ?? ''),
                name: String(award?.name ?? 'Someone'), count: Math.max(0, Number(award?.count) || 0) })),
            standings: (Array.isArray(data?.standings) ? data.standings : []).map(entry => {
                const id = String(entry?.id ?? '')
                // Names stay raw here: the results card filters them every frame, so a later visibility change applies at once
                return { id, name: String(entry?.name ?? 'Someone'), gems: Math.max(0, Number(entry?.gems) || 0) }
            }),
        }));
        onMessage('roundStart', (data: { round?: unknown; twist?: unknown }) => this.eventBus.emit('multiplayer:roundStart', { round: Number(data?.round) || 0, twist: String(data?.twist ?? '') }));
        // A deploy is replacing the server; the disconnect that follows is not the player's fault.
        onMessage('serverUpdating', () => {
            // The arena is closing for good, so there is no creature to take back: join the new server directly.
            if (this.session.kind === 'play') this.reconnectionToken = '';
            this.eventBus.emit('multiplayer:serverUpdating', {});
        });

        // Handle errors
        this.room.onError((code, message) => {
            if (!current()) return;
            console.error('Room error:', code, message);
        });

        // Handle disconnect
        this.room.onLeave((code) => {
            if (!current()) return;
            if (activeArena.room === room) activeArena.room = null;
            this.stopPinging();
            this.room = null;
            // 4000 is a deliberate close (leaving, or the room shutting down) and 4002 a kick for flooding:
            // nothing waits to be taken back.
            if (this.session.kind === 'play') {
                if (code === 4000 || code === 4002) this.reconnectionToken = '';
                else this.resumeUntil = this.lastHeard + RESUME_WINDOW_MS;
            }
            this.eventBus.emit(GameEvents.MULTIPLAYER_DISCONNECTED, { code });
            this.client = null;
        });
    }

    /**
     * Send custom message to server
     */
    sendMessage(type: string, data: unknown): void {
        if (!this.room) {
            console.warn('Not connected to room');
            return;
        }

        if (this.session.kind === 'practice') {
            if (type === 'practice:lesson' && data && typeof data === 'object' && 'lesson' in data && isPracticeLesson(data.lesson)) {
                this.session.lesson = data.lesson;
                this.session.sequence = false;
            }
            if (type === 'practice:start') { this.session.lesson = 'basics'; this.session.sequence = true; }
        }
        this.room.send(type, data);
    }

    /**
     * Get local player data
     */
    getLocalPlayer(): SyncedPlayer | undefined | null {
        if (!this.room || !this.room.state) {
            return null;
        }

        // Return the player with our session ID
        const players = this.room.state.players;
        if (players && this.room.sessionId) {
            return players.get(this.room.sessionId);
        }

        return null;
    }

    /**
     * Disconnect from server
     */
    /** Time the round trip to the server now and every couple of seconds */
    private startPinging(): void {
        this.stopPinging();
        const ping = () => this.room?.send('ping', { t: performance.now() });
        ping();
        this.pingTimer = setInterval(ping, 2000);
    }

    private stopPinging(): void {
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
    }

    disconnect(): void {
        this.disposed = true; this.generation++;
        if (activeArena.room === this.room) activeArena.room = null;
        window.removeEventListener(FAMILY_CHANGED, this.onNameChange);
        window.removeEventListener(NAME_EVENT, this.onNameChange);
        window.removeEventListener('pagehide', this.onPageHide);
        this.stopPinging();
        if (this.room) {
            const old = this.room; this.room = null;
            void old.leave();
        }

        if (this.client) {
            this.client = null;
        }

        this.reconnectionToken = '';
    }

    /**
     * Check if connected
     */
    isConnected(): boolean {
        return this.room !== null && this.room.connection.isOpen;
    }

    /**
     * Get current room
     */
    getRoom(): Room | null {
        return this.room;
    }

    /** The name you play under (kept on this device; see PlayerName) */
    private getPlayerName(): string {
        return publicName(playerName());
    }

    /** The synchronized game state from the server, or null when not connected */
    getState(): SyncedGameState | null {
        return this.room ? this.room.state : null;
    }

    /** This client's session id in the room, or null when not connected */
    get localSessionId(): string | null {
        return this.room ? this.room.sessionId : null;
    }

    /** You picked a new name (in the drawer, say): everyone sees it right away */
    /**
     * Closing or reloading the page is a deliberate exit. Browsers close the socket with 1001, which the server
     * cannot tell from a dropped connection, so say goodbye first: the creature leaves at once instead of
     * waiting out the reconnect hold (and a reload doesn't leave a still twin behind). This also covers pages
     * entering the back/forward cache: browsers close their sockets anyway, so there is nothing to keep.
     * The goodbye message and a consented close (4000) both tell the server; whichever arrives first counts,
     * so a page torn down before the server answers is still a deliberate exit.
     */
    private onPageHide = (): void => {
        const room = this.room;
        if (!room) return;
        this.reconnectionToken = '';
        void room.leave(true);
        try { room.connection.close(CONSENTED_CLOSE, 'page closed'); } catch { /* already closed */ }
    };

    private onNameChange = (event: Event): void => {
        const name = this.getPlayerName();
        if (safeNames() && event.type === NAME_EVENT) return;
        if (this.room && name && this.getLocalPlayer()) this.room.send('updateName', { name });
    };
}
