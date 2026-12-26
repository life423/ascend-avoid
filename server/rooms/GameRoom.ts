import { enableTwists } from "../systems/twists.js";
import { wriggle } from "../systems/struggle.js";
import { syncInjuryState } from '../systems/inhale.js';
import { Room, Client } from "colyseus";
import { GAME_CONSTANTS, WORLD } from "../constants/gameConstants";
import { enableCritters } from "../systems/critters";
import logger from "../utils/logger";
import { GameState } from "../schema/GameState";
import { exhale, fireCaptive } from "../systems/inhale";
import { beginSurge } from "../systems/surges";
import { spawnWeapon, deployWeapon, initializeWeaponSets } from "../systems/weapons";
import { allWeapons, weaponKinds } from '../game/weaponKit';
import { checkNickname } from '../game/nickname';
import { enableRelic, fireRelicComet, placeRelicForTest } from '../systems/relic.js';
import { enableRounds } from '../systems/rounds.js';
import type { IncomingMessage } from 'node:http';
import { isOwnerRequest } from '../owner/auth';
import { playerMonitor, ownerMonitorStore, type PlayerMonitor } from '../owner/monitor';
import { moderationFor } from '../owner/nameModeration';
import { reportReasons, type ReportResult, type ReportReason } from '../game/nameReports';
import type { SessionMode } from '../owner/types';

const IS_PRODUCTION = process.env.NODE_ENV === "production";

/**
 * Each player's message budget (a token bucket). Real clients send steering and aim only when they
 * change, so at most a couple of hundred messages a second on a 120 Hz screen; anything past this
 * budget is dropped, and a client that keeps flooding is disconnected.
 */
/** How long a dropped player's creature waits for the same device to come back */
export const RECONNECT_SECONDS = 20;

const MESSAGE_BUDGET = { PER_SECOND: 300, BURST: 400, KICK_AFTER_DROPPED: 1500, KICK_WINDOW_MS: 5000 } as const;

/** What a client may send when joining; anything else is ignored */
type PointMessage = { x?: unknown; y?: unknown };
type OffsetMessage = { dx?: unknown; dy?: unknown };

interface JoinOptions {
  name?: unknown;
  /** Older clients send the name under this key */
  playerName?: unknown;
}

/** Public seats are for play. The welcome animation runs entirely on the device. */
export class GameRoom extends Room<GameState> {
  maxClients: number = GAME_CONSTANTS.GAME.MAX_PLAYERS;
  private readonly moderation = moderationFor(ownerMonitorStore);
  private readonly reports = new Map<string, number[]>();
  private stopWatchingNames?: () => void;

  async onCreate(options: Record<string, unknown> = {}): Promise<void> {
    await this.configureArena(options);
    this.stopWatchingNames = await this.moderation?.watch(() => {
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        if (player && this.moderation?.restricted(player.name)) this.replaceName(client, player);
      }
    });
    // Moments worth telling everyone about (who shoved whom off the edge, who took the jackpot)
    this.state.onEvent = (type, data) => { this.observeEvent(type, data); this.broadcast(type, data); };

    // Runs on the room's clock, so it stops by itself when the room is disposed
    this.setSimulationInterval(
      (deltaMs) => this.stepArena(deltaMs),
      GAME_CONSTANTS.GAME.STATE_UPDATE_RATE
    );

    // Where the browser is steering (a direction no longer than 1), whenever it changes
    this.onMessage("steer", (client, data: PointMessage) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.steer(Number(data?.x) || 0, Number(data?.y) || 0);
    });

    // Where an inhale is aimed: the creature turns to face it (its eyes give it away)
    this.onMessage("aim", (client, data: PointMessage) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (player && !player.capturedBy) player.aimAt(Number(data?.x) || 0, Number(data?.y) || 0);
    });
    this.onMessage("turnLoaded", (client, data: { captive?: unknown; direction?: unknown; sequence?: unknown }) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const { captive, direction, sequence } = data ?? {};
      if (typeof captive !== 'string' || !captive || (direction !== -1 && direction !== 0 && direction !== 1 && direction !== null)) return;
      if (sequence !== undefined && (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 0)) return;
      const player = this.state.players.get(client.sessionId), held = this.state.players.get(captive);
      if (!player || !held || held.capturedBy !== player.sessionId || held.flying || held.state !== GAME_CONSTANTS.PLAYER_STATE.ALIVE) return;
      if (player.turnLoaded(captive, direction) && direction === 0) {
        client.send('loadedTurnStopped', { captive, sequence, facing: player.facing });
      }
    });
    // Hold the button to inhale, release to stop; tap with something in your mouth to spit it, or with
    // someone caught inside to fire them (a full mouth can't inhale until it's empty)
    this.onMessage("inhale", (client) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (player.gulping) fireCaptive(this.state, player, Date.now());
      // Where everyone lands loaded, the critter goes on the press itself, however long the button is held
      else if (player.mouth === 'critter' && this.state.loadedLandings) this.state.spit(player, Math.cos(player.facing), Math.sin(player.facing), Date.now());
      else { syncInjuryState(this.state); player.startInhale(Date.now()); }
    });
    // A quick tap (the button let go within the browser's tap window, so never an inhale): fires a
    // captive, spits a bomb, or, with an empty mouth, exhales a puff, all along the creature's facing
    this.onMessage("tap", (client) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const now = Date.now();
      if (player.gulping) fireCaptive(this.state, player, now);
      else if (player.mouth) this.state.spit(player, Math.cos(player.facing), Math.sin(player.facing), now);
      // (the same press already spat a critter: its release isn't a puff too)
      else if (now >= player.spitReadyAt) exhale(this.state, player, now);
    });
    // Caught in someone's mouth: each fresh press is a wriggle toward breaking free
    this.onMessage("wriggle", (client) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (player) wriggle(this.state, player, Date.now());
    });
    this.onMessage("exhale", (client) => {
      // Releasing inhale preserves collected weapon cargo too.
      if (!this.allowMessage(client)) return;
      // The button let go: the inhale stops. Someone caught during it stays inside (the mouth is full);
      // the next press fires them (see fireCaptive).
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.releasedAt = Date.now();
      player.stopInhale();
      player.captureNeedsRelease = false;
    });
    this.onMessage("placeWeapon", (client) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (player) deployWeapon(this.state, player);
    });
    this.onMessage("fireRelicComet", (client, data: { x?: unknown; y?: unknown; requestId?: unknown }) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const { x, y, requestId } = data ?? {};
      if (requestId !== undefined && (typeof requestId !== 'number' || !Number.isSafeInteger(requestId) || requestId < 0)) return;
      const result = fireRelicComet(this.state, this.state.players.get(client.sessionId), x, y);
      client.send('relicCometResult', requestId === undefined ? result : { ...result, requestId });
    });
    this.onMessage("cancel", (client) => {
      if (!this.allowMessage(client)) return;
      // The press cut short (slid off the button, Esc, a cancelled touch): stop, but it isn't a release
      const player = this.state.players.get(client.sessionId);
      player?.stopInhale();
      player?.aimAt(0, 0);
      player?.steer(0, 0);
      if (player) player.captureNeedsRelease = false;
    });
    this.onMessage("spit", (client, data: PointMessage) => {
      if (!this.allowMessage(client) || !this.gameplayReady) return;
      const player = this.state.players.get(client.sessionId);
      if (player) this.state.spit(player, Number(data?.x) || 0, Number(data?.y) || 0, Date.now());
    });

    // Browsers time their round trip to the server with this, to draw traffic in step with it
    this.onMessage("ping", (client, data: { t?: unknown }) => {
      if (!this.allowMessage(client)) return;
      client.send("pong", { t: Number(data?.t) || 0 });
    });

    // Hooks for the automated test; never available in production
    if (!IS_PRODUCTION && this.testHooksEnabled) {
      if (options.testRelic === true) this.onMessage("test:placeRelic", (_client, data: { x?: unknown; y?: unknown; relayX?: unknown; relayY?: unknown }) => {
        const { x, y, relayX, relayY } = data ?? {};
        if (typeof x === 'number' && typeof y === 'number' && typeof relayX === 'number' && typeof relayY === 'number') {
          placeRelicForTest(this.state, x, y, relayX, relayY);
        }
      });
      this.onMessage("test:pinwheel", (_client, data: { x?: number; y?: number; kind?: string; slot?: number }) => {
        this.state.weaponsOn = true;
        const kind = weaponKinds.find(kind => kind === data?.kind) ?? 'pinwheel';
        spawnWeapon(this.state, Number(data?.x) || 2100, Number(data?.y) || 2100, kind, allWeapons(this.state)[Number(data?.slot) || 0] ?? this.state.pinwheel);
      });
      const playerOf = (client: Client) => this.state.players.get(client.sessionId);
      const { worldWidth, worldHeight } = this.state;
      this.onMessage("test:hit", (client) => {
        const player = playerOf(client);
        if (player) this.state.hitPlayer(player);
      });
      this.onMessage("test:clearHoles", () => this.state.blackHoles.clear());
      this.onMessage("test:endRound", (_client, data: { inMs?: unknown }) => {
        // Brings the buzzer forward; the round still ends through the normal tick
        if (this.state.roundsOn) this.state.roundEndsAt = this.state.time + Math.max(0, Number(data?.inMs) || 0);
      });
      this.onMessage("test:cycleHole", (_client, data: { slot?: number }) => {
        const hole = this.state.blackHoles[Number(data?.slot) || 0];
        if (!hole || hole.phase !== 'active') return;
        // Accelerate only the next retirement; all warning/placement/collision code stays real.
        hole.cycling = true; hole.at = this.state.time;
      });
      this.onMessage("test:setGems", (client, data: { count?: unknown }) => {
        playerOf(client)?.resetGems(Number(data?.count) || 0, worldWidth, worldHeight);
      });
      this.onMessage("test:changeGems", (client, data: { delta?: unknown }) => {
        const player = playerOf(client), delta = data?.delta;
        if (!player || typeof delta !== 'number' || !Number.isFinite(delta) || !Number.isInteger(delta)) return;
        const total = player.gems + delta;
        if (Number.isFinite(total)) player.setGems(total, worldWidth, worldHeight);
      });
      this.onMessage("test:land", (client) => {
        playerOf(client)?.land();
      });
      this.onMessage("test:placeGem", (client, data: OffsetMessage) => {
        const player = playerOf(client);
        if (!player) return;
        const x = player.x + player.width / 2 + (Number(data?.dx) || 0);
        const y = player.y + player.height / 2 + (Number(data?.dy) || 0);
        this.state.addGem(x, y);
      });
      this.onMessage("test:moveTo", (client, data: PointMessage) => {
        playerOf(client)?.placeAt(Number(data?.x) || 0, Number(data?.y) || 0);
      });
      this.onMessage("test:trafficHits", (_client, data: { on?: unknown }) => {
        this.state.trafficHits = data?.on === true;
      });
      this.onMessage("test:parkTraffic", () => {
        // Every obstacle but the first stands still in the far corner
        const { worldWidth, worldHeight } = this.state;
        this.state.obstacles.forEach((obstacle, index) => {
          if (index > 0) obstacle.placeAt(worldWidth - 60, worldHeight - 60, 50, 34, 0);
        });
        this.state.balls.forEach((ball) => ball.placeAt(worldWidth - 60, worldHeight - 60));
        this.state.comets.forEach((comet) => comet.placeAt(-500, -500));
      });
      this.onMessage("test:placeObstacle", (client, data: OffsetMessage & { width?: unknown; height?: unknown; variant?: unknown }) => {
        // Stands the first obstacle still, relative to the player's center
        const player = playerOf(client);
        const obstacle = this.state.obstacles.at(0);
        if (!player || !obstacle) return;
        const x = player.x + player.width / 2 + (Number(data?.dx) || 0);
        const y = player.y + player.height / 2 + (Number(data?.dy) || 0);
        obstacle.placeAt(x, y, Number(data?.width) || 30, Number(data?.height) || 30, Number(data?.variant) || 0);
      });
      this.onMessage("test:shift", (_client, data: { phase?: unknown; msLeft?: unknown }) => {
        this.state.forcePhase(String(data?.phase || "grace"), Number(data?.msLeft) || 5000, Date.now());
      });
      this.onMessage("test:jackpot", (client) => {
        const player = playerOf(client);
        if (player) this.state.dropJackpot(player.x + player.width / 2, player.y + player.height / 2, 0);
      });
      this.onMessage("test:traffic", (_client, data: { phase?: unknown }) => {
        // Forces the traffic cycle: "calm", "warning", "wave" or "always"
        this.state.forceTraffic(String(data?.phase ?? ""));
      });
      this.onMessage("test:face", (client, data: { angle?: unknown }) => {
        const player = playerOf(client);
        if (player) {
          player.facing = Number(data?.angle) || 0;
          player.spin = 0;
        }
      });
      this.onMessage("test:placeTurbine", (_client, data: PointMessage & { intake?: unknown; still?: unknown }) => {
        this.state.placeTurbine(Number(data?.x) || 0, Number(data?.y) || 0, Number(data?.intake) || 0, data?.still === true);
      });
      this.onMessage("test:endTurbines", () => this.state.endTurbinesNow());
      this.onMessage("test:placeBomb", (_client, data: PointMessage & { fuseMs?: unknown }) => {
        // The first bomb, at (x, y), lit with fuseMs left if given
        this.state.bombs.forEach((bomb, index) => {
          if (index !== 0) return;
          bomb.heldBy = "";
          bomb.respawnAt = 0;
          bomb.placeAt(Number(data?.x) || 0, Number(data?.y) || 0);
          bomb.explodesAt = Number(data?.fuseMs) > 0 ? this.state.time + Number(data.fuseMs) : 0;
        });
      });
      this.onMessage("test:placeComet", (client, data: OffsetMessage) => {
        // Stands the first comet still, centered relative to the player's center
        const player = playerOf(client);
        const comet = this.state.comets.at(0);
        if (!player || !comet) return;
        comet.placeAt(player.x + player.width / 2 + (Number(data?.dx) || 0), player.y + player.height / 2 + (Number(data?.dy) || 0));
      });
      this.onMessage("test:placeBall", (client, data: OffsetMessage) => {
        // Stands the first ball still, centered relative to the player's center
        const player = playerOf(client);
        const ball = this.state.balls.at(0);
        if (!player || !ball) return;
        ball.placeAt(player.x + player.width / 2 + (Number(data?.dx) || 0), player.y + player.height / 2 + (Number(data?.dy) || 0));
      });
      this.onMessage("test:protect", (client, data: { ms?: unknown }) => {
        const player = playerOf(client), ms = Number(data?.ms) || 0;
        player?.protectFor(ms, Date.now());
        // A zero-duration test setup must be complete now, even before the next simulation tick.
        // Otherwise an immediate test:hit/injure can be rejected by a transient protection flag.
        if (ms <= 0) player?.dropProtection();
      });
      this.onMessage("test:breath", (client, data: { stamina?: unknown }) => {
        const player = playerOf(client);
        if (!player) return;
        player.stamina = Math.max(0, Math.min(1, Number(data?.stamina) || 0));
        player.staminaAt = Date.now();
      });
      this.onMessage("test:stun", (client, data: { ms?: unknown }) => {
        playerOf(client)?.stun(Date.now(), Number(data?.ms) || 500);
      });
      this.onMessage("test:injure", (client) => {
        playerOf(client)?.injure(this.state.time);
      });
      this.onMessage("test:surge", (_client, data: { active?: unknown }) => {
        this.state.surgesOn = true;
        beginSurge(this.state);
        if (data?.active === true) this.state.surgeAt = this.state.time;
      });
    }

    this.onMessage('reportName', (client, data: { id?: unknown; name?: unknown; reason?: unknown; request?: unknown }) => {
      if (!this.allowMessage(client)) return;
      const request = typeof data?.request === 'number' ? data.request : 0;
      const reply = (result: ReportResult) => {
        if (this.clients.includes(client)) client.send('nameReportResult', { result, request });
      };
      const target = typeof data?.id === 'string' ? this.state.players.get(data.id) : undefined;
      if (this.presenceMode !== 'arena' || !this.state.players.has(client.sessionId) || !target || target.isBot
        || target.sessionId === client.sessionId || data.name !== target.name || !reportReasons.includes(data.reason as ReportReason)) {
        reply('changed'); return;
      }
      if (!this.moderation) { reply('unavailable'); return; }
      const now = Date.now();
      const recent = (this.reports.get(client.sessionId) ?? []).filter(at => now - at < 60_000);
      if (recent.length >= 3) { reply('limit'); return; }
      this.reports.set(client.sessionId, [...recent, now]);
      // Record only the name the server verified. No reporter profile or free text.
      void this.moderation.report({ roomId: this.roomId, sessionId: target.sessionId, name: target.name,
        reason: data.reason as ReportReason }).then(reply).catch(() => reply('unavailable'));
    });

    this.onMessage("updateName", (client, data: { name?: unknown }) => {
      if (!this.allowMessage(client)) return;
      const player = this.state.players.get(client.sessionId);
      const { name } = checkNickname(data?.name);
      if (player && name) {
        if (this.moderation?.restricted(name)) {
          this.replaceName(client, player); return;
        }
        player.name = name;
        this.presenceMonitor.rename(this.roomId, client.sessionId, name);
      }
    });

    logger.info(`Room ${this.roomId} created (world ${this.state.worldWidth}×${this.state.worldHeight})`);
  }

  protected get testHooksEnabled(): boolean { return true; }
  /** Private lessons can wait for reading; the arena takes no gameplay input during a round's results pause. */
  protected get gameplayReady(): boolean { return !(this.state.roundsOn && this.state.roundPhase === 'results'); }
  protected get presenceMode(): SessionMode { return 'arena'; }
  protected get presenceMonitor(): PlayerMonitor { return playerMonitor; }
  protected async configureArena(options: Record<string, unknown>): Promise<void> {
    // The automated test can start a world with no loose gems, so its gem counts stay exact
    const testInteger = (value: unknown) => !IS_PRODUCTION && typeof value === 'number' && Number.isInteger(value) ? value : undefined;
    const fieldGems = testInteger(options.testFieldGems);
    const testBots = testInteger(options.testBots);
    const testRoom = !IS_PRODUCTION && Object.keys(options).some((key) => key.startsWith("test"));
    this.setState(new GameState(fieldGems, testRoom ? WORLD.WIDTH : WORLD.PUBLIC_SIZE));
    initializeWeaponSets(this.state, testBots !== undefined ? Number(options.testWeaponSets) || 1 : undefined);
    // ...and a world where traffic can't hit anyone (the test hits players itself)
    if (!IS_PRODUCTION && options.testCalm === true) this.state.trafficHits = false;
    // ...and one where traffic never goes calm
    if (!IS_PRODUCTION && options.testTraffic === "always") this.state.forceTraffic("always");
    // ...and one with bombs (switched off in live worlds)
    if (!IS_PRODUCTION && options.testBombs === true) this.state.enableBombs();
    // Arena shifts are off in normal play (SHIFT.ENABLED); a test world can switch them on
    if (!IS_PRODUCTION && options.testShifts === true) this.state.enableShifts();
    // ...and one with no bots
    if (testBots !== undefined) this.state.botFill = testBots;
    // Test worlds have no turbines unless they ask: testTurbines true runs them as usual, "manual" places them by hand
    // Public arenas get wild critters; a test world only when it asks
    if (!testRoom || options.testCritters === true) enableCritters(this.state);
    if (testRoom) {
      await this.setPrivate(true);
      this.state.surgesOn = options.testSurges === true;
      this.state.weaponsOn = options.testWeapons === true;
      this.state.setTurbines(options.testTurbines === true ? "auto" : options.testTurbines === "manual" ? "manual" : "off");
    }
    if (!testRoom || options.testRelic === true) enableRelic(this.state);
    // Rounds on the clock in every public arena; a test world asks for them (testRounds: true)
    if (!testRoom || options.testRounds === true) {
      enableRounds(this.state);
      // Each public round features one thing; a test world can ask for that too
      if (!testRoom || options.testTwists === true) enableTwists(this.state, Date.now() + this.state.roundEndsAt - this.state.time);
    }
  }
  private sentGoals = new WeakMap<Client, object>();
  protected stepArena(deltaMs: number): void {
    this.state.update(deltaMs / 1000);
    for (const client of this.clients) {
      const notice = this.state.players.get(client.sessionId)?.lifeGoal?.notice;
      if (!notice && this.sentGoals.delete(client)) client.send('lifeGoal', null);
      if (notice && notice !== this.sentGoals.get(client)) {
        client.send('lifeGoal', notice);
        this.sentGoals.set(client, notice);
      }
    }
  }
  protected observeEvent(_type: string, _data: Record<string, unknown>): void {}

  /** Each player's message budget (see MESSAGE_BUDGET) */
  private messageBudgets = new Map<string, { tokens: number; at: number; dropped: number; since: number; kicked: boolean }>();

  /** Spend one message from this player's budget; false (and the message is ignored) once it's empty */
  protected allowMessage(client: Client): boolean {
    const now = Date.now();
    let budget = this.messageBudgets.get(client.sessionId);
    if (!budget) {
      budget = { tokens: MESSAGE_BUDGET.BURST, at: now, dropped: 0, since: now, kicked: false };
      this.messageBudgets.set(client.sessionId, budget);
    }
    // Already disconnected for flooding: ignore whatever else it had queued, quietly
    if (budget.kicked) return false;
    budget.tokens = Math.min(MESSAGE_BUDGET.BURST, budget.tokens + ((now - budget.at) / 1000) * MESSAGE_BUDGET.PER_SECOND);
    budget.at = now;
    if (budget.tokens >= 1) {
      budget.tokens -= 1;
      return true;
    }
    if (now - budget.since > MESSAGE_BUDGET.KICK_WINDOW_MS) {
      budget.since = now;
      budget.dropped = 0;
    }
    budget.dropped += 1;
    if (budget.dropped >= MESSAGE_BUDGET.KICK_AFTER_DROPPED) {
      budget.kicked = true;
      logger.warn(`Disconnecting ${client.sessionId} for flooding messages`);
      client.leave(4002);
    }
    return false;
  }

  onAuth(_client: Client, options: Record<string, unknown>, request?: IncomingMessage): boolean | { owner: boolean } {
    // Stale clients must reload instead of holding a seat or spawning a phantom player.
    if (options.spectator === true) return false;
    // Only the authenticated private owner cookie can exclude an owner's own sessions.
    return { owner: isOwnerRequest(request) };
  }

  onJoin(client: Client, options: JoinOptions = {}): void {
    this.enterArena(client, checkNickname(options.name ?? options.playerName).name);
  }

  private replaceName(client: Client, player: { name: string; playerIndex: number }): void {
    player.name = `Player ${player.playerIndex + 1}`;
    this.presenceMonitor.rename(this.roomId, client.sessionId, player.name);
    client.send('nameAdjusted', { name: player.name });
  }

  private enterArena(client: Client, name: string | null): void {
    const restricted = name && this.moderation?.restricted(name);
    if (restricted) name = null;
    const player = this.state.addPlayer(client.sessionId, name);
    if (restricted) client.send('nameAdjusted', { name: player.name });
    if (!player.isBot) this.presenceMonitor.start({
      roomId: this.roomId, sessionId: client.sessionId, name: player.name,
      mode: this.presenceMode, owner: client.auth?.owner === true,
    });
    this.broadcast("playerJoined", { id: client.sessionId, name: player.name });
    logger.info(`${player.name} joined room ${this.roomId} (${this.state.players.size} players)`);
  }

  /**
   * A dropped connection (a lift, a Wi-Fi to mobile handoff, a backgrounded app) keeps the creature in the
   * arena for a short while so the same device can come back to it. Meanwhile it stops steering and stays
   * exactly as exposed as any other creature that holds still: no shield, no freeze, nothing a bot lacks.
   * Leaving on purpose, a kick for flooding, or a room that is closing removes the creature at once.
   */
  async onLeave(client: Client, consented = false): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    const kicked = this.messageBudgets.get(client.sessionId)?.kicked === true;
    if (!consented && !kicked && player && RECONNECT_SECONDS > 0) {
      player.stopInhale(); player.steer(0, 0); player.aimAt(0, 0);
      try {
        await this.allowReconnection(client, RECONNECT_SECONDS);
        // The new connection starts with a fresh message budget; the creature is exactly where it was left.
        this.messageBudgets.delete(client.sessionId);
        logger.info(`${player.name} reconnected to room ${this.roomId}`);
        return;
      } catch {
        // The window ran out (or the room is closing): an ordinary departure.
      }
    }
    this.leaveArena(client);
  }

  protected leaveArena(client: Client): void {
    this.messageBudgets.delete(client.sessionId);
    this.reports.delete(client.sessionId);
    this.presenceMonitor.end(this.roomId, client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    this.state.removePlayer(client.sessionId);
    this.broadcast("playerLeft", { id: client.sessionId });
    logger.info(`${player.name} left room ${this.roomId} (${this.state.players.size} players)`);
  }

  /** A deploy is replacing this server: say so before Colyseus closes the room, so the client can explain the reconnect. */
  onBeforeShutdown(): void {
    this.broadcast('serverUpdating', {});
    super.onBeforeShutdown();
  }

  onDispose(): void {
    this.stopWatchingNames?.();
    this.presenceMonitor.closeRoom(this.roomId);
    logger.info(`Room ${this.roomId} closed`);
  }
}
