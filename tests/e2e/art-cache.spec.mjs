import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  stdin: {
    contents: `
      export { drawCreature } from './src/render/creatures';
      export { drawGem } from './src/render/world';
      export { SPECIES } from './src/render/species';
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
