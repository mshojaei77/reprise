import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const project = process.argv[2];
const baseUrl = process.argv[3];
if (!project?.startsWith('reprise-offline-') || !baseUrl) {
  throw new Error('Use a disposable reprise-offline-* Compose project and its local base URL.');
}

function command(args, input) {
  const result = spawnSync('docker', ['compose', '-p', project, ...args], { input, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${args[0]} failed: ${result.stderr}`, { cause: result.error });
  return result.stdout.trim();
}

async function get(path, options = {}) {
  return fetch(new URL(path, baseUrl), { redirect: 'manual', signal: AbortSignal.timeout(12000), ...options });
}

async function verifyReady() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      if ((await get('/api/healthz')).ok) return;
    } catch {
      // The local port may be temporarily closed while services start.
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Web health check failed');
}

await verifyReady();
const landing = await get('/');
assert.equal(landing.status, 200);
assert.match(await landing.text(), /Make time for a great film/);
assert.equal((await get('/provider')).status, 307);
assert.equal((await get('/api/tmdb/catalog')).status, 503);
assert.equal((await get('/_next/image?url=https%3A%2F%2Fexample.com%2Fposter.webp&w=640&q=75')).status, 503);
assert.equal((await get('/movie/1')).status, 307);
assert.match((await get('/catalog')).headers.get('content-security-policy'), /connect-src 'self'/);

const key = randomUUID();
const title = `Offline smoke ${key}`;
const related = `Offline related ${key}`;
const fixture = [
  { id: key, kind: 'movie', title, overview: 'An astronaut explores an abandoned space station.' },
  { id: `${key}-related`, kind: 'movie', title: related, overview: 'A stranded engineer repairs a robot on a space station.' },
];
for (let retry = 0; retry < 2; retry++) {
  command(['run', '--rm', '--no-deps', '-T', 'migrate', 'node', 'deploy/import-catalog.mjs', 'json', '-'], JSON.stringify(fixture));
}
const username = `smoke_${key.slice(0, 8)}`;
const account = command(['run', '--rm', '--no-deps', '-T', 'migrate', 'node', 'deploy/create-profile.mjs', username]);
const password = account.split(' ').at(-1);
assert.match(password, /^[\w-]{32}$/);

const login = await (await get('/profile')).text();
const action = login.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
assert.ok(action, 'Sign-in form action was not rendered');
const credentials = new FormData();
credentials.set(action, '');
credentials.set('username', username);
credentials.set('password', password);
const session = await get('/profile', {
  method: 'POST',
  body: credentials,
  headers: { Origin: new URL(baseUrl).origin },
});
assert.equal(session.status, 303);
const cookie = session.headers.getSetCookie().find(value => value.startsWith('reprise_session='))?.split(';')[0];
assert.ok(cookie, 'Sign-in did not set a session');
const q = `/catalog?q=${encodeURIComponent(title)}`;
const listing = await (await get(q)).text();
assert.ok(listing.includes(title));
const mediaId = listing.match(/href="\/catalog\/([a-f0-9-]{36})"/)?.[1];
assert.ok(mediaId, 'Imported title link is missing');

command(['run', '--rm', '--no-deps', '-T', 'migrate', 'node', 'deploy/index-catalog.mjs']);
const detail = await (await get(`/catalog/${mediaId}`, { headers: { Cookie: cookie } })).text();
assert.ok(detail.includes('Track this title'));
assert.ok(detail.includes(related));
assert.ok(detail.includes('Plot cosine similarity'));
assert.ok(!(await (await get(`/catalog/${mediaId}`)).text()).includes('Track this title'));

async function track(id, kind, timestamp) {
  const path = `/catalog/${id}`;
  const html = await (await get(path, { headers: { Cookie: cookie } })).text();
  const tracking = new FormData();
  const form = html.match(/<form\b[^>]*data-track-title[^>]*>([\s\S]*?)<\/form>/)?.[1];
  assert.ok(form, 'Title tracking form was not rendered');
  for (const input of form.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    const name = input[0].match(/\bname="([^"]+)"/)?.[1];
    if (!name) continue;
    const value = input[0].match(/\bvalue="([^"]*)"/)?.[1] ?? '';
    tracking.set(name, value.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&'));
  }
  assert.ok([...tracking.keys()].some(name => name.startsWith('$ACTION_REF_')));
  tracking.set('kind', kind);
  if (timestamp) tracking.set('timestamp', timestamp);
  const response = await get(path, {
    method: 'POST',
    body: tracking,
    headers: { Origin: new URL(baseUrl).origin, Cookie: cookie },
  });
  assert.ok(response.ok);
}
await track(mediaId, 'watch_completed', '2024-01-01T00:00:00.000Z');
const rewatches = await (await get('/rewatches', { headers: { Cookie: cookie } })).text();
assert.ok(rewatches.includes(title));
assert.ok(rewatches.includes('Ready for another viewing'));
assert.ok(!(await (await get('/rewatches')).text()).includes(title));
assert.ok(!(await (await get('/diary')).text()).includes(title));
assert.equal((await get('/api/profile/export')).status, 401);
const exported = await get('/api/profile/export', { headers: { Cookie: cookie } });
assert.equal(exported.status, 200);
assert.match(exported.headers.get('cache-control'), /no-store/);
const archive = await exported.json();
assert.ok(archive.events.some(event => event.mediaId === mediaId && event.kind === 'watch_completed'));
assert.ok(!JSON.stringify(archive).includes(password));

for (const path of ['/', '/discover', '/library', '/diary', '/watchlist', '/taste', '/statistics', '/settings', '/quick-add']) {
  const page = await get(path, { headers: { Cookie: cookie } });
  assert.equal(page.status, 200, path);
  assert.doesNotMatch(await page.text(), /This page is unavailable/, path);
}
const semantic = await get('/discover?q=abandoned+space+station&mode=semantic', { headers: { Cookie: cookie } });
assert.equal(semantic.status, 200);
assert.match(await semantic.text(), /Search results/);

await track(mediaId, 'favorite_added');
const taste = await (await get('/taste', { headers: { Cookie: cookie } })).text();
assert.ok(taste.includes('Learned from your ratings'));
const relatedListing = await (await get(`/catalog?q=${encodeURIComponent(related)}`)).text();
const relatedId = relatedListing.match(/href="\/catalog\/([a-f0-9-]{36})"/)?.[1];
assert.ok(relatedId);
await track(relatedId, 'item_hidden');
const afterHide = await (await get(`/catalog/${mediaId}`, { headers: { Cookie: cookie } })).text();
assert.ok(!afterHide.includes(related));

command(['restart', 'db', 'recommender', 'web']);
await verifyReady();
assert.ok((await (await get(q)).text()).includes(title));
assert.ok((await (await get(`/catalog/${mediaId}`, { headers: { Cookie: cookie } })).text()).includes('Track this title'));
console.log('Offline HTTP, local sign-in, idempotent import, model inference, pgvector retrieval, private tracking, rewatch explanations, and restart persistence passed.');
