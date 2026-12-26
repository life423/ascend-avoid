import * as schema from "@colyseus/schema";
const { Schema, type } = schema;
import { GAME_CONSTANTS } from "../constants/gameConstants.js";

const { CRITTERS } = GAME_CONSTANTS;

/**
 * A wild critter: wandering, held in someone's mouth (parked out of the world), flying after being
 * spat, or gone for a moment after a hit. See systems/critters.
 */
export class CritterSchema extends Schema {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  /** Which way it faces (radians), for its eyes */
  facing: number;
  /** Colour variety, picked once (0-5) */
  kind: number;
  /** Flying after being spat (synced, so it draws streaking and dizzy) */
  flying: boolean;
  /** Server-only: whose mouth it's in, who spat it, when its flight ends, its next wander turn, and when it's back after a hit */
  heldBy = "";
  thrownBy = "";
  flightEndsAt = 0;
  turnAt = 0;
  respawnAt = 0;
  /** Server-only: just flushed out, it sits still until then */
  dazedUntil = 0;
  /** Server-only: somebody's opening shot, which bends harder */
  opening = false;

  constructor(x: number, y: number, kind: number = Math.floor(Math.random() * 6)) {
    super();
    this.x = x;
    this.y = y;
    this.radius = CRITTERS.RADIUS;
    this.vx = 0;
    this.vy = 0;
    this.facing = Math.random() * Math.PI * 2;
    this.kind = kind;
    this.flying = false;
  }

  /** Into someone's mouth: parked out of the world until it's spat */
  hold(sessionId: string): void {
    this.heldBy = sessionId;
    this.flying = false;
    this.place(-500, -500);
  }

  place(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
  }

  /** Spat from (x, y) along (dx, dy): it flies straight until it hits someone or its flight ends */
  launch(x: number, y: number, dx: number, dy: number, by: string, time: number): void {
    this.heldBy = "";
    this.thrownBy = by;
    this.flying = true;
    this.flightEndsAt = time + CRITTERS.FLIGHT_MS;
    this.x = x;
    this.y = y;
    this.vx = dx * CRITTERS.SPIT_SPEED;
    this.vy = dy * CRITTERS.SPIT_SPEED;
    this.facing = Math.atan2(dy, dx);
  }

  /** Landed, or bounced off someone: back to wandering from here */
  land(time: number): void {
    this.flying = this.opening = false;
    this.thrownBy = "";
    this.vx = this.vy = 0;
    this.turnAt = time;
  }

  /** Scampered off after a hit: out of the world until `until`, then a fresh one turns up elsewhere */
  vanish(until: number): void {
    this.heldBy = "";
    this.thrownBy = "";
    this.flying = this.opening = false;
    this.respawnAt = until;
    this.place(-500, -500);
  }
}

type("number")(CritterSchema.prototype, "x");
type("number")(CritterSchema.prototype, "y");
type("number")(CritterSchema.prototype, "radius");
type("number")(CritterSchema.prototype, "vx");
type("number")(CritterSchema.prototype, "vy");
type("number")(CritterSchema.prototype, "facing");
type("number")(CritterSchema.prototype, "kind");
type("boolean")(CritterSchema.prototype, "flying");
