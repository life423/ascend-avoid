# Ascend Avoid

**[Play now](https://ascendavoid.com/)** · [Run locally](#run-locally) · [Developer guide](docs/README.md)

Ascend Avoid is a real-time multiplayer arena game for desktop and mobile. Inhale a smaller rival, line up a shot and launch them as a cannonball. Grow big enough to tow a relic and call down a comet, or stay small enough to escape through a fan when a giant gives chase.

<p align="center">
  <img src="docs/images/inhale.png" width="23%" alt="A cyan giant pulls a smaller player toward it with a cone of suction.">
  <img src="docs/images/cannonball.png" width="23%" alt="A player launched by the orange creature shatters a cyan rival.">
  <img src="docs/images/comet.png" width="23%" alt="A comet approaches a pink rival inside the targeting rings.">
  <img src="docs/images/fan-escape.png" width="23%" alt="A small player escapes through a fan while a larger pursuer stays behind.">
</p>

## Inside the arena

- **Multiplayer physics.** A [Colyseus room](server/rooms/GameRoom.ts) advances the [game simulation](server/schema/GameState.ts) at 30 ticks per second. The server decides collisions, captures and gem transfers. The TypeScript client [predicts local movement](src/modes/MovementPrediction.ts) between updates and draws the arena with Canvas 2D.
- **One set of rules.** [Bots](server/game/bots.ts) make their own steering and aiming decisions under the same rules as human players. [Private tutorials](server/rooms/TutorialRoom.ts) reuse the live room's simulation so the moves you practice work in a match.
- **Touch and desktop controls.** [Input handling](src/core/OnlineControls.ts) maps the joystick, mouse and keyboard to the same actions. The [Android app](android/) opens the hosted game in a fullscreen WebView.

### How do you dodge a shot you can't see?

A phone in portrait mode can hide a shooter just outside the arena view. The client [projects the shot](server/game/aimWarning.ts) against the player's movement and checks for obstacles. A firing line must hold across multiple updates before a [directional warning](src/render/incoming.ts) appears. [Two browser tests](tests/e2e/aim-warning.spec.mjs) replay the encounter with a player who stays put and one who sidesteps.

## Run locally

Use Node.js 20+ and npm. The game runs in memory without a database. The dev script clears ports 3000 and 5173 before starting, so check that both are free.

```sh
npm ci
npm ci --prefix server
npm run dev
```

Open [localhost:5173](http://localhost:5173/) in two browser tabs to try multiplayer. For a guided session, choose **Practice / Tutorials** in the game menu. The six lessons cover movement and capture, aiming, escape and recovery, black holes, weapon assembly and launching an asteroid.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | WASD, arrows or mouse steering | Left stick |
| Inhale | Hold Space | Hold Inhale |
| Aim a captive | A/D, left/right arrows or mouse | Point the left stick, then lift to keep your aim |
| Fire | Release, then tap Space | Release, then tap Fire |
| Send a gust behind you | Tap Space with an empty mouth | Tap Inhale with an empty mouth |
| Place a weapon | E or Place weapon | Place weapon |

See the [developer guide](docs/README.md) for tests, build commands and configuration, or explore the [game design notes](docs/GAME_DESIGN.md) for the reasoning behind the mechanics.
