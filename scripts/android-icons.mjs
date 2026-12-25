import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Draws every app icon from one piece of vector art: Bloop, the cyan critter, reaching for a
// star gem. The body outline and colour match `bloop` in src/render/species.ts.
// Outputs: web favicons and PWA icons, Android launcher icons (production and Test),
// the Google Play icon, and editable SVG sources in branding/icons/.
// Run with `npm run icons:sync`. Set CHROMIUM_PATH to use an already installed browser.

const root = new URL('../', import.meta.url);
const BLOOP = '#00bcd4';
const BLOOP_SHADE = '#0097ab';
const BLOOP_FACE = '#6fe0ec';
const LINE = '#04505a';
const BACKDROP = ['#7a48d8', '#35197a'];
const BODY = 'M-.95 .5C-1.02 -.55 -.55 -1 0 -1C.55 -1 1.02 -.55 .95 .5Q.7125 .98 .475 .55Q.2375 .98 0 .55Q-.2375 .98 -.475 .55Q-.7125 .98 -.95 .5Z';
const MOUTH = 'M-.23 .3Q0 .37 .23 .3Q.25 .64 0 .64Q-.25 .64 -.23 .3Z';
const STAR = Array.from({ length: 10 }, (_, i) => {
  const angle = -Math.PI / 2 + i * Math.PI / 5;
  const reach = i % 2 ? .56 : 1;
  return `${i ? 'L' : 'M'}${(Math.cos(angle) * reach).toFixed(3)} ${(Math.sin(angle) * reach).toFixed(3)}`;
}).join('') + 'Z';
const SIDES = [-1, 1];

/** Bloop in a unit-radius frame. `small` thickens lines and drops detail for browser tabs. */
function bloop({ small = false, look = [.07, -.08] } = {}) {
  const line = small ? .11 : .085;
  const eye = small ? { x: .41, r: .35, pupil: .215 } : { x: .37, r: .3, pupil: .185 };
  const antenna = small ? { x: .5, y: -1.06, r: .17 } : { x: .56, y: -1.22, r: .125 };
  const eyeY = -.06;
  return [
    ...SIDES.map((s) => `<path d="M${s * .3} -.88Q${s * .36} ${antenna.y + .12} ${s * antenna.x} ${antenna.y}" fill="none" stroke="${LINE}" stroke-width="${line * 1.15}" stroke-linecap="round"/>`
      + `<circle cx="${s * antenna.x}" cy="${antenna.y}" r="${antenna.r}" fill="#c8fff6" stroke="${LINE}" stroke-width="${line * .9}"/>`),
    `<clipPath id="body"><path d="${BODY}"/></clipPath>`,
    `<g clip-path="url(#body)"><path d="${BODY}" fill="${BLOOP}"/>`,
    `<path d="M.1 -1.1L1.2 -.9V1.1H.62Q1 -.1 .1 -1.1Z" fill="${BLOOP_SHADE}"/>`,
    `<ellipse cx="0" cy=".36" rx=".62" ry=".46" fill="${BLOOP_FACE}"/></g>`,
    `<path d="${BODY}" fill="none" stroke="${LINE}" stroke-width="${line}" stroke-linejoin="round"/>`,
    `<ellipse cx="-.46" cy="-.62" rx=".2" ry=".105" transform="rotate(-38 -.46 -.62)" fill="#fff" opacity=".75"/>`,
    ...(small ? [] : SIDES.map((s) => `<ellipse cx="${s * .66}" cy=".3" rx=".13" ry=".08" fill="#ff8fb0" opacity=".85"/>`)),
    ...SIDES.map((s) => `<circle cx="${s * eye.x}" cy="${eyeY}" r="${eye.r}" fill="#fff" stroke="${LINE}" stroke-width="${line * .75}"/>`
      + `<circle cx="${s * eye.x + look[0]}" cy="${eyeY + look[1]}" r="${eye.pupil}" fill="#10151f"/>`
      + `<circle cx="${s * eye.x + look[0] + .065}" cy="${eyeY + look[1] - .07}" r="${eye.pupil * .36}" fill="#fff"/>`),
    `<path d="${MOUTH}" fill="#5b1030" stroke="${LINE}" stroke-width="${line * .6}" stroke-linejoin="round"/>`,
    `<path d="M-.155 .54Q0 .4 .155 .54Q.1 .625 0 .625Q-.1 .625 -.155 .54Z" fill="#ff7d9c"/>`,
  ].join('');
}

const star = `<path d="${STAR}" fill="#96600a" stroke="#96600a" stroke-width=".44" stroke-linejoin="round"/>`
  + `<path d="${STAR}" fill="#ffd166" stroke="#ffd166" stroke-width=".14" stroke-linejoin="round"/>`
  + `<ellipse cx="-.24" cy="-.18" rx=".22" ry=".14" transform="rotate(-40 -.24 -.18)" fill="#fff" opacity=".85"/>`;

const place = (x, y, scale, turn, art) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${art}</g>`;
const backdrop = (size) => `<radialGradient id="sky" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="${BACKDROP[0]}"/><stop offset="1" stop-color="${BACKDROP[1]}"/></radialGradient><path d="M0 0H${size}V${size}H0Z" fill="url(#sky)"/>`;
const svg = (size, art, clip = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${clip && `<clipPath id="mask">${clip}</clipPath><g clip-path="url(#mask)">`}${art}${clip && '</g>'}</svg>\n`;
const ribbon = (x, y, scale, turn) => place(x, y, scale, turn, '<path d="M-60 -9H60V9H-60Z" fill="#e0353f"/><path d="M-60 -9H60M-60 9H60" stroke="#8f1520" stroke-width="1.6"/><text y="4.9" text-anchor="middle" font-family="Arial, Liberation Sans, sans-serif" font-weight="900" font-size="14" fill="#fff">TEST</text>');

// The full square: Google Play, Apple bookmarks and older Android launchers.
const square = (test) => backdrop(512) + place(222, 318, 178, -9, bloop()) + place(400, 122, 62, 14, star) + (test ? ribbon(400, 400, 3.6, -45) : '');
// Adaptive layers use Android's 108dp canvas; everything important stays in the central 66dp circle.
const BODY_AT = [50.5, 60.5, 22, -9];
const STAR_AT = [70.5, 38, 7, 14];
const layer = (test) => place(...BODY_AT, bloop()) + place(...STAR_AT, star)
  + (test ? `<clipPath id="safe"><circle cx="54" cy="54" r="33"/></clipPath><g clip-path="url(#safe)">${ribbon(54, 76, .62, 0)}</g>` : '');
// Launchers crop the 108dp canvas to its middle 72dp.
const cropped = (test) => `<g transform="translate(-18 -18)">${backdrop(108)}${layer(test)}</g>`;
const favicon = svg(64, place(32, 34.5, 28.5, 0, bloop({ small: true, look: [.03, -.03] })));

const vector = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated by scripts/android-icons.mjs -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n${body}\n</vector>\n`;
const backgroundXml = vector(`  <path android:pathData="M0,0H108V108H0Z">
    <aapt:attr name="android:fillColor">
      <gradient android:type="radial" android:centerX="54" android:centerY="45" android:gradientRadius="81" android:startColor="${BACKDROP[0]}" android:endColor="${BACKDROP[1]}" />
    </aapt:attr>
  </path>`);
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const group = ([x, y, scale, turn], paths) => `  <group android:translateX="${x}" android:translateY="${y}" android:scaleX="${scale}" android:scaleY="${scale}" android:rotation="${turn}">\n${paths}\n  </group>`;
const solid = (data) => `    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${data}" />`;
// Themed icons (Android 13+) tint this single-colour silhouette with the wallpaper palette.
const monochromeXml = vector([
  group(BODY_AT, [
    ...SIDES.map((s) => `    <path android:strokeColor="#FFFFFFFF" android:strokeWidth=".11" android:strokeLineCap="round" android:pathData="M${s * .3} -.9Q${s * .36} -1.1 ${s * .56} -1.2" />`),
    solid(SIDES.map((s) => circle(s * .56, -1.22, .16)).join('')),
    solid(BODY + SIDES.map((s) => circle(s * .37, -.06, .3)).join('') + 'M-.2 .29Q0 .35 .2 .29Q.2 .47 0 .47Q-.2 .47 -.2 .29Z'),
    solid(SIDES.map((s) => circle(s * .37 + .07, -.14, .17)).join('')),
  ].join('\n')),
  group(STAR_AT, solid(STAR)),
].join('\n'));
const adaptiveXml = (name) => `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@drawable/${name}_background" />
  <foreground android:drawable="@drawable/${name}_foreground" />
  <monochrome android:drawable="@drawable/${name}_monochrome" />
</adaptive-icon>
`;

async function save(path, data) {
  const url = new URL(path, root);
  await mkdir(dirname(fileURLToPath(url)), { recursive: true });
  await writeFile(url, data);
}

/** Packs PNGs into one .ico file. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (source, size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<body style="margin:0">${source.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body>`);
    return page.screenshot({ omitBackground: true, scale: 'css' });
  };

  // Google Play asks for a 32-bit PNG with an alpha channel, which screenshots of opaque art leave out.
  const renderRgba = (source, size) => page.evaluate(async ({ source, size }) => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { source, size }).then((data) => Buffer.from(data, 'base64'));

  const store = svg(512, square(false));
  await save('branding/icons/app-icon.svg', store);
  await save('branding/icons/adaptive-foreground.svg', svg(108, layer(false)));
  await save('public/favicon.svg', favicon);

  const tabs = [];
  for (const size of [16, 32, 48]) {
    const png = await render(favicon, size);
    tabs.push({ size, png });
    await save(`public/favicon-${size}x${size}.png`, png);
  }
  await save('public/favicon.ico', ico(tabs));
  await save('public/apple-touch-icon.png', await render(store, 180));
  for (const size of [192, 512]) await save(`public/icons/app-${size}.png`, await render(store, size));
  // Web maskable icons keep everything in a circle 80% as wide as the image: an 82dp crop of the Android canvas.
  await save('public/icons/maskable-512.png', await render(svg(82, `<g transform="translate(-13 -13)">${backdrop(108)}${layer(false)}</g>`), 512));
  await save('android/store_icon.png', await renderRgba(store, 512));

  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const { res, launcher, layers, test } of [
    { res: 'android/app/src/production/res', launcher: 'ic_launcher_production', layers: 'ic_launcher', test: false },
    { res: 'android/app/src/testApp/res', launcher: 'ic_launcher_test', layers: 'ic_launcher_test', test: true },
  ]) {
    await save(`${res}/drawable/${layers}_background.xml`, backgroundXml);
    await save(`${res}/drawable/${layers}_monochrome.xml`, monochromeXml);
    for (const name of [launcher, `${launcher}_round`]) await save(`${res}/mipmap-anydpi-v26/${name}.xml`, adaptiveXml(layers));
    for (const [density, scale] of Object.entries(densities)) {
      await save(`${res}/drawable-${density}/${layers}_foreground.png`, await render(svg(108, layer(test)), 108 * scale));
      await save(`${res}/mipmap-${density}/${launcher}.png`, await render(svg(512, square(test), '<rect width="512" height="512" rx="96"/>'), 48 * scale));
      await save(`${res}/mipmap-${density}/${launcher}_round.png`, await render(svg(72, cropped(test), '<circle cx="36" cy="36" r="36"/>'), 48 * scale));
    }
  }
} finally {
  await browser.close();
}
