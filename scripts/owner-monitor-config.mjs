import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const location = path.resolve(process.argv[2] || path.join(homedir(), '.ascend-avoid', 'owner-config.json'));
try {
  const existing = JSON.parse(await readFile(location, 'utf8'));
  if (!existing.accessKey || !existing.publicKey || !existing.privateKey) throw new Error('Existing owner configuration is incomplete; refusing to overwrite it.');
  console.log('Existing owner configuration retained at ' + location);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const require = createRequire(new URL('../server/package.json', import.meta.url));
  const { generateVAPIDKeys } = await import(pathToFileURL(require.resolve('web-push')).href);
  const keys = generateVAPIDKeys();
  await mkdir(path.dirname(location), { recursive: true, mode: 0o700 });
  await writeFile(location, JSON.stringify({ accessKey: randomBytes(32).toString('hex'), ...keys }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Private owner configuration created at ' + location);
}
