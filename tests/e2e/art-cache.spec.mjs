import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  stdin: {
    contents: `
      export { drawCreature } from './src/render/creatures';
      export { drawGem } from './src/render/world';
      export { drawFloor } from './src/render/floor';
      export { SPECIES } from './src/render/species';
      export { drawHoleEyes, drawHoleMaw } from './src/render/blackHoleArt';
      export { drawRockCritter } from './src/render/relicArt';
      export { drawTurbineBody } from './src/render/turbineArt';
      export { drawPartArt, drawPartBubble, drawWeaponBody, drawWeaponPlate } from './src/render/weaponArt';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: 'iife', globalName: 'art',
}).outputFiles[0].text;

test('idle species and stars reuse art without freezing cheek, inhale or giant poses', async ({ page }) => {
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(() => {
    const { drawCreature, drawGem, SPECIES } = window.art;
    const ctx = document.createElement('canvas').getContext('2d');
    const sources = new Set();
    let draws = 0;
    const blit = ctx.drawImage.bind(ctx);
    ctx.drawImage = (image, ...args) => {
      sources.add(image);
      draws++;
      blit(image, ...args);
    };
    const body = (species, angle, size = 48, inhale = false, cheeks = 0) =>
      drawCreature(ctx, 60, 60, size, '#badbad', angle, 0, '', inhale, cheeks, false, null, species);
    for (const angle of [0, 1]) {
      for (const species of SPECIES) body(species, angle);
      drawGem(ctx, 150, 60, 6 + angle);
    }
    const idle = draws;
    const idleSources = sources.size;
    let reusedIdlePose = false;
    ctx.drawImage = (image, ...args) => {
      if (sources.has(image)) reusedIdlePose = true;
      blit(image, ...args);
    };
    body(SPECIES[0], 0, 48, false, 1);
    body(SPECIES[0], 0, 48, true);
    body(SPECIES[0], 0, 300);
    return { idle, reusedIdlePose, sources: idleSources, expected: SPECIES.length + 1 };
  });
  expect(result.sources).toBe(result.expected);
  expect(result.idle).toBe(2 * result.expected);
  expect(result.reusedIdlePose).toBe(false);
});

test('the ready-sized planet floor matches the resampled one without seams', async ({ page }) => {
  await page.addScriptTag({ content: bundle });
  const results = await page.evaluate(() => [0.37, 0.8, 1.23, 2.6].map((scale) => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 700;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const world = { worldWidth: 6000, worldHeight: 6000 };
    const view = { x: 2801.3, y: 2650.7, width: 900 / scale, height: 700 / scale, scale };
    let blits = 0;
    const blit = ctx.drawImage.bind(ctx);
    ctx.drawImage = (...args) => { blits++; blit(...args); };
    const frame = () => {
      blits = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#f0f'; // a gap between tiles would show through
      ctx.fillRect(0, 0, 900, 700);
      ctx.setTransform(scale, 0, 0, scale, 450 - view.x * scale, 350 - view.y * scale);
      window.art.drawFloor(ctx, world, view);
      return { blits, pixels: ctx.getImageData(0, 0, 900, 700).data };
    };
    const zooming = frame(); // a new size is painted from the pattern
    const settled = frame();
    let total = 0, gaps = 0;
    for (let i = 0; i < settled.pixels.length; i += 4) {
      total += Math.abs(settled.pixels[i] - zooming.pixels[i]);
      if (settled.pixels[i] > 200 && settled.pixels[i + 1] < 40) gaps++;
    }
    return { zooming: zooming.blits, settled: settled.blits, gaps, average: total / (900 * 700) };
  }));
  for (const result of results) {
    expect(result.zooming).toBe(0);
    expect(result.settled).toBeGreaterThan(0);
    expect(result.gaps).toBe(0);
    expect(result.average).toBeLessThan(2);
  }
});

test('weapon, turbine, black hole and asteroid art is baked once per size and never clipped by its sprite', async ({ page }) => {
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(() => {
    const { drawHoleEyes, drawHoleMaw, drawPartArt, drawPartBubble, drawRockCritter, drawTurbineBody, drawWeaponBody, drawWeaponPlate } = window.art;
    const ctx = document.createElement('canvas').getContext('2d');
    const sources = new Set(), clipped = [];
    let name = '', draws = 0;
    ctx.drawImage = (image) => {
      draws++;
      if (sources.has(image)) return;
      sources.add(image);
      const { width, height } = image, data = image.getContext('2d').getImageData(0, 0, width, height).data;
      let edge = 0, painted = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > 8) painted++;
        if (alpha > 8 && (!x || !y || x === width - 1 || y === height - 1)) edge++;
      }
      if (edge || !painted) clipped.push(name);
    };
    const all = () => {
      for (const kind of ['pinwheel', 'pulsar', 'sentinel', 'ricochet', 'ion', 'comet'])
        for (const slot of [0, 1, 2]) { name = `${kind} part ${slot}`; drawPartArt(ctx, kind, slot); }
      for (const body of ['pinwheel-face', 'pulsar', 'pulsar-claw', 'sentinel', 'ricochet', 'ion', 'comet']) { name = body; drawWeaponBody(ctx, body); }
      for (const slot of [0, 1, 2]) { name = `bubble ${slot}`; drawPartBubble(ctx, slot); }
      name = 'plate'; drawWeaponPlate(ctx);
      for (const power of [1, .3]) { name = `turbine at power ${power}`; drawTurbineBody(ctx, 0, 0, 1, 4, power, 500); }
      for (const live of [true, false]) { name = `hole mouth, live ${live}`; drawHoleMaw(ctx, 64, live, 0); }
      for (const mood of ['asleep', 'peeking', 'thrilled']) { name = `rock ${mood}`; drawRockCritter(ctx, 0, 0, 100, mood); }
      for (const mood of ['open', 'drowsy', 'asleep']) { name = `hole eyes ${mood}`; drawHoleEyes(ctx, 64, mood); }
    };
    ctx.scale(2, 2);
    all();
    const baked = sources.size, first = draws;
    ctx.rotate(1);
    all();
    return { baked, first, reused: sources.size === baked, clipped };
  });
  expect(result.clipped).toEqual([]);
  expect(result.baked).toBe(result.first - 2); // both turbine poses share one horn and one fan
  expect(result.reused).toBe(true);
});

test('a forming black hole is see-through in the middle and an open one is solid to its edge', async ({ page }) => {
  await page.addScriptTag({ content: bundle });
  const alphas = await page.evaluate(() => [false, true].map(live => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 240;
    const ctx = canvas.getContext('2d'); ctx.translate(120, 120);
    window.art.drawHoleMaw(ctx, 64, live, 0);
    // Sample rings of the lethal circle, then just past the space reserved around it.
    return [0, 30, 60, 97].map(r => Array.from({ length: 24 }, (_, i) => {
      const a = i * Math.PI / 12;
      return ctx.getImageData(Math.round(120 + Math.cos(a) * r), Math.round(120 + Math.sin(a) * r), 1, 1).data[3];
    }));
  }));
  const [forming, open] = alphas;
  for (const ring of forming) expect(Math.max(...ring)).toBe(0);
  for (const ring of open.slice(0, 3)) expect(Math.min(...ring)).toBe(255);
  expect(Math.max(...open[3])).toBe(0);
});
