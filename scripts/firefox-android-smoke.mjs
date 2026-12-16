// Run against the signed Firefox app on the CI Android emulator via geckodriver.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const driver = 'http://127.0.0.1:4444';
const arena = 'http://127.0.0.1:3002/';

async function command(path, method, body, timeout = 10000) {
    const response = await fetch(`${driver}${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeout),
    });
    const { value } = await response.json();
    assert(response.ok && !value?.error, `${method} ${path}: ${value?.message ?? response.status}`);
    return value;
}

const capabilities = {
    capabilities: {
        alwaysMatch: {
            browserName: 'firefox',
            'moz:firefoxOptions': {
                androidPackage: 'org.mozilla.firefox',
                androidDeviceSerial: process.env.ANDROID_SERIAL || 'emulator-5554',
                // Mozilla's onboarding bypass for automation on an ADB-enabled device.
                androidIntentArguments: ['-a', 'android.intent.action.VIEW', '-d', 'about:blank', '--ez', 'automationtest', 'true'],
            },
        },
    },
};

async function openSession() {
    try {
        return await command('/session', 'POST', capabilities, 90000);
    } catch (error) {
        // Only retry the known launch timeout; failed gameplay checks still fail CI.
        if (!String(error).includes('Could not launch Android') || !String(error).includes('os error 11')) throw error;
        console.warn('Firefox exceeded geckodriver’s Android launch timeout; retrying the session once.');
        await delay(2000);
        return command('/session', 'POST', capabilities, 90000);
    }
}

const session = await openSession();
assert(session.sessionId, 'geckodriver created an Android Firefox session');
const sessionPath = `/session/${session.sessionId}`;
const execute = (fn) => command(`${sessionPath}/execute/sync`, 'POST', { script: `return (${fn})();`, args: [] });

function sampleArena() {
    const game = window.game;
    const mode = game?.currentGameMode;
    const manager = mode?.multiplayerManager;
    const state = manager?.getState();
    const player = manager?.getLocalPlayer();
    const canvas = game?.canvas;
    const play = document.querySelector('.join-dialog[open] .join-play');
    return {
        userAgent: navigator.userAgent,
        touchPoints: navigator.maxTouchPoints,
        attributes: game?.ctx?.getContextAttributes?.() ?? null,
        rendered: !!mode?.renderView && canvas?.width > 0 && canvas?.height > 0,
        room: manager?.getRoom()?.id ?? null,
        time: state?.time ?? 0,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        previewX: mode?.renderView?.x,
        play: play?.getBoundingClientRect().toJSON() ?? null,
        controls: mode?.controls?.touchBounds() ?? [],
        width: state?.worldWidth ?? 0,
        player: player ? {
            x: player.x, alive: player.state === 'alive', inhaling: player.inhaling,
            capturedBy: player.capturedBy, gulping: player.gulping,
            injured: player.breathingBlocked, flying: player.flying,
            stunned: player.stunned, sliding: player.sliding, recovering: player.recovering,
            breath: mode.stamina,
        } : null,
    };
}

async function observe(description, matches) {
    const deadline = Date.now() + 15000;
    let latest;
    do {
        latest = await execute(sampleArena);
        if (matches(latest)) return latest;
        await delay(100);
    } while (Date.now() < deadline);
    assert.fail(`${description}: ${JSON.stringify(latest)}`);
}

const touch = (actions) => command(`${sessionPath}/actions`, 'POST', {
    actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions }],
});
const middle = (bounds) => ({ x: Math.round((bounds.left + bounds.right) / 2), y: Math.round((bounds.top + bounds.bottom) / 2) });
const move = (point, duration = 0) => ({ type: 'pointerMove', origin: 'viewport', duration, ...point });
const down = { type: 'pointerDown', button: 0 };
const up = { type: 'pointerUp', button: 0 };
const canInhale = value => value.player?.alive && !value.player.injured && !value.player.capturedBy &&
    !value.player.gulping && !value.player.flying && !value.player.stunned && !value.player.sliding &&
    !value.player.recovering && value.player.breath > .3;

try {
    await command(`${sessionPath}/url`, 'POST', { url: arena }, 30000);
    const preview = await observe('the local arena renders without a seat', value => value.rendered && !value.room && value.play);
    assert.match(preview.userAgent, /Android.*Mobile.*Firefox\//);
    assert(preview.touchPoints > 0, 'the Firefox session is touch capable');
    assert.equal(preview.attributes?.alpha, false, 'the game canvas uses an opaque context');
    assert.equal(preview.attributes?.willReadFrequently, true, 'the game canvas selected the Android Firefox software path');
    assert.equal(preview.player, null, 'watching the arena does not spawn a player');
    assert(Number.isFinite(preview.previewX), 'the preview has a camera position');
    // Firefox can report reduced motion when Android disables animation scales.
    // Check the requested behavior in both modes before tapping Play.
    await execute(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    const readyToPlay = preview.reducedMotion
        ? await execute(sampleArena)
        : await observe('the local preview animates before joining', value => value.previewX !== preview.previewX);
    assert(readyToPlay.rendered && readyToPlay.play && Number.isFinite(readyToPlay.previewX));
    if (preview.reducedMotion) assert.equal(readyToPlay.previewX, preview.previewX, 'reduced motion keeps the preview still');
    assert.equal(readyToPlay.room, null, 'the preview never reserves a room');
    assert.equal(readyToPlay.player, null, 'the preview stays local until Play');

    await touch([move(middle(readyToPlay.play)), down, up]);
    const playing = await observe('Play connects to a public room', value => value.room && !value.play && value.player?.alive && value.controls.length === 2);
    await observe('the live server advances after Play', value => value.room === playing.room && value.time > playing.time);

    const direction = playing.player.x < playing.width / 2 ? 1 : -1;
    const stick = middle(playing.controls[0]);
    const x = stick.x + direction * Math.min(65, stick.x - 8);
    await touch([move(stick), down, move({ x, y: stick.y }, 160)]);
    const moved = await observe('the joystick moves the server player', value => value.player?.alive && (value.player.x - playing.player.x) * direction > 10);
    await touch([up]);

    let pressed = false;
    for (let attempt = 0; attempt < 3 && !pressed; attempt++) {
        const ready = await observe('a healthy, free player can try the touch action', canInhale);
        await touch([move(middle(ready.controls[1])), down]);
        let latest = ready;
        const deadline = Date.now() + 2000;
        try {
            do {
                latest = await execute(sampleArena);
                if (latest.player?.inhaling) { pressed = true; break; }
                if (!canInhale(latest)) break;
                await delay(100);
            } while (Date.now() < deadline);
        } finally { await touch([up]); }
        // Only a real gameplay interruption permits another press. A healthy
        // player's unresponsive control must still fail, without a blind retry.
        assert(pressed || !canInhale(latest), `healthy touch hold did not start server inhale: ${JSON.stringify(latest)}`);
    }
    assert(pressed, 'holding the touch action starts inhale on the server after ordinary recovery');
    const released = await observe('releasing the touch action stops inhale on the server', value => value.player?.alive && !value.player.inhaling);

    const report = {
        browser: session.capabilities?.browserVersion,
        userAgent: preview.userAgent,
        touchPoints: preview.touchPoints,
        canvas: preview.attributes,
        reducedMotion: preview.reducedMotion,
        arenaTimeAdvancedMs: released.time - playing.time,
        joystickDisplacement: Math.round((moved.player.x - playing.player.x) * direction),
        inhalePressedAndReleased: true,
    };
    const results = JSON.stringify(report, null, 2);
    console.log(results);
    if (process.env.FIREFOX_ANDROID_RESULTS) await writeFile(join(process.env.FIREFOX_ANDROID_RESULTS, 'result.json'), `${results}\n`);
} finally {
    await command(`${sessionPath}/actions`, 'DELETE').catch(() => {});
    await command(sessionPath, 'DELETE');
}
