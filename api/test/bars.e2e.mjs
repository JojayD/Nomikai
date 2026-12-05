// Bar search and nearby against the real API/Postgres; local only. Brings its
// own bars (negative OSM ids never exist), so it passes on an empty table.
import assert from 'node:assert/strict';
import postgres from 'postgres';

const { DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
const base = process.env.API_URL ?? 'http://localhost:3101';
for (const url of [DATABASE_URL, SUPABASE_URL, base]) {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'Local targets only');
}
const db = postgres(DATABASE_URL, { prepare: false });

async function auth(path, body, method = 'POST') {
  const r = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method,
    headers: { apikey: SUPABASE_SECRET_KEY, authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.ok(r.ok, `Auth ${path}: ${r.status}`);
  return r.json();
}
let token;
async function api(path, body) {
  const r = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: await r.json() };
}

// One token no real bar name contains. All three sit in the mid-Pacific on one
// meridian, 50 m apart (0.00045 degrees of latitude).
const t = 'zzqxe2e';
const ids = ['node/-1', 'node/-2', 'node/-3'];
const fixtures = [
  { id: ids[0], name: t, lat: 30.0, aliases: ['zzqalias'] },
  { id: ids[1], name: `${t} Tavern`, lat: 30.00045, aliases: [] },
  { id: ids[2], name: `The ${t}%_`, lat: 30.0009, aliases: [] },
].map((bar) => ({ ...bar, city: null, state: 'HI', address: null, lon: -150 }));
const nearby = async (lat) => (await api('/bars/nearby', { lat, lng: -150 })).body.filter((bar) => ids.includes(bar.id));
const found = async (q) => (await api(`/bars?q=${encodeURIComponent(q)}`)).body.map((bar) => bar.id);

let user;
try {
  await db`delete from bars where id in ${db(ids)}`; // left by a crashed run
  await db`insert into bars ${db(fixtures)}`;

  assert.equal((await api('/bars?q=x')).status, 401, 'no token');
  const email = `bars-${crypto.randomUUID()}@example.com`, password = crypto.randomUUID();
  user = await auth('/admin/users', { email, password, email_confirm: true });
  token = (await auth('/token?grant_type=password', { email, password })).access_token;

  assert.deepEqual(await found(` ${t.toUpperCase()} `), ids, 'exact, then prefix, then substring');
  assert.deepEqual(await found('zzqalias'), [ids[0]], 'alias');
  assert.deepEqual(await found(`${t}%_`), [ids[2]], '% and _ are literal');
  assert.deepEqual(await found(`${t}_`), [], '_ is not a wildcard');
  assert.deepEqual(await found(''), [], 'empty query');

  assert.equal((await api('/bars/nearby', { lat: '30', lng: -150 })).status, 400, 'bad lat');
  assert.equal((await api('/bars/node/-99/menu')).status, 404, 'unknown bar');

  // 30 m south of the first: about 30, 80 and 130 m away. Only the 75 m limit
  // keeps the second one from being prefetched.
  let near = await nearby(29.99973);
  assert.deepEqual(near.map((bar) => bar.id), ids, 'nearest first');
  assert.deepEqual(near.map((bar) => bar.prefetch), [true, false, false], 'prefetch stops at 75 m');
  assert.deepEqual(Object.keys(near[0]).sort(), ['address', 'aliases', 'city', 'id', 'lat', 'lon', 'name', 'prefetch', 'state']);

  // Standing in the middle one: all three are within 75 m, so only the
  // two-bar limit keeps the third from being prefetched.
  near = await nearby(30.00045);
  assert.equal(near.length, 3);
  assert.equal(near[0].id, ids[1]);
  assert.equal(near[0].prefetch, true);
  assert.equal(near.filter((bar) => bar.prefetch).length, 2, 'prefetch stops at two bars');

  assert.deepEqual((await api('/bars/nearby', { lat: 30.09, lng: -150 })).body, [], '10 km away');
  console.log('bars e2e passed');
} finally {
  await db`delete from bars where id in ${db(ids)}`;
  if (user) await auth(`/admin/users/${user.id}`, null, 'DELETE');
  await db.end();
}
