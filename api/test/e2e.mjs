// End-to-end check against a real Supabase project: creates two throwaway
// users, drives every endpoint through the running API, and deletes the users
// (cascading their rows) at the end.
//
//   node test/e2e.mjs            # expects `npm run start:dev` on $API
import 'dotenv/config';
import { readFileSync } from 'node:fs';

const API = process.env.API ?? 'http://localhost:3001';
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;

let passed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  }
}

async function admin(path, init) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      'content-type': 'application/json',
      ...init?.headers,
    },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Creates a confirmed user and returns { id, token, email, password }. */
async function makeUser(tag) {
  const email = `e2e-${tag}-${crypto.randomUUID()}@example.com`;
  const password = crypto.randomUUID();
  const user = await admin('/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const session = await admin('/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return { id: user.id, token: session.access_token, email };
}

/** One API call. Returns { status, body }. */
async function api(user, method, path, body) {
  const init = { method, headers: {} };
  if (user) init.headers.authorization = `Bearer ${user.token}`;
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, init);
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

const a = await makeUser('a');
const b = await makeUser('b');
const nameA = `e2e_${a.id.replace(/-/g, '').slice(0, 12)}`;
const nameB = `e2e_${b.id.replace(/-/g, '').slice(0, 12)}`;
let entryId;

try {
  console.log('\n— auth —');
  check('no token → 401', (await api(null, 'GET', '/me')).status === 401);
  check(
    'garbage token → 401',
    (await api({ token: 'nope.nope.nope' }, 'GET', '/me')).status === 401,
  );

  console.log('\n— profiles —');
  let r = await api(a, 'GET', '/me');
  check('GET /me before onboarding → null', r.status === 200 && r.body === null, r);

  r = await api(a, 'POST', '/me', { username: nameA, timezone: 'America/Los_Angeles' });
  check('POST /me creates profile', r.status === 201 && r.body.username === nameA, r);
  const codeA = r.body.user_code;

  r = await api(b, 'POST', '/me', { username: nameB, timezone: 'Asia/Tokyo' });
  check('POST /me creates second profile', r.status === 201, r);

  r = await api(b, 'POST', '/me', { username: nameA, timezone: 'Asia/Tokyo' });
  check('duplicate username → 409 / 23505', r.status === 409 && r.body.code === '23505', r);

  r = await api(a, 'POST', '/me', { username: 'NO', timezone: 'UTC' });
  check('bad username → 4xx from the check constraint', r.status >= 400 && r.status < 500, r);

  r = await api(a, 'GET', '/me');
  check('GET /me returns profile + email', r.body?.username === nameA && r.body.email === a.email, r);

  r = await api(a, 'PATCH', '/me', { timezone: 'Europe/Berlin' });
  check('PATCH /me updates timezone', r.body?.timezone === 'Europe/Berlin', r);

  r = await api(a, 'PATCH', '/me', { timezone: 'America/Los_Angeles' });
  check('PATCH /me restores timezone', r.body?.timezone === 'America/Los_Angeles', r);

  r = await api(b, 'GET', `/profiles/${nameA}`);
  check('GET /profiles/:username finds A', r.body?.id === a.id, r);

  r = await api(b, 'GET', '/profiles/no_such_user_xx');
  check('GET /profiles/:username unknown → 404', r.status === 404, r);

  r = await api(b, 'GET', `/invite/${codeA}`);
  check('GET /invite/:code resolves username', r.body?.username === nameA, r);

  r = await api(b, 'GET', '/invite/zzzzzzzzzz');
  check('GET /invite/:code unknown → 404', r.status === 404, r);

  console.log('\n— drinks —');
  r = await api(a, 'GET', '/drinks');
  check('GET /drinks returns the curated list', Array.isArray(r.body) && r.body.length > 100, r.body?.length);
  check('GET /drinks is name-ordered', r.body[0].name.localeCompare(r.body[1].name) <= 0, [r.body?.[0], r.body?.[1]]);
  const lager = r.body.find((d) => d.normalized_name === 'lager');
  check('GET /drinks includes Lager', !!lager && lager.is_alcoholic === true, lager);

  console.log('\n— entries —');
  r = await api(a, 'GET', `/profiles/${a.id}/achievements`);
  check('GET /profiles/:id/achievements starts at all zeros',
    r.status === 200 && ['drinks', 'places', 'nights', 'weeks', 'friends', 'rated'].every((k) => r.body[k] === 0), r);

  r = await api(a, 'POST', '/entries', {
    drink_id: lager.id,
    custom_drink_name: null,
    night_out_id: null,
    logged_at: new Date().toISOString(),
    location: 'Test Bar',
    note: 'e2e',
    rating: 3,
    new_night_out: { name: 'E2E Night', location: 'Testville' },
  });
  check('POST /entries with a new night out', r.status === 201 && !!r.body.id, r);
  entryId = r.body.id;

  r = await api(a, 'GET', `/profiles/${a.id}/achievements`);
  check('achievements count the first entry',
    r.body?.drinks === 1 && r.body.places === 1 && r.body.rated === 1 && r.body.friends === 0, r);

  r = await api(a, 'POST', '/entries', {
    drink_id: lager.id,
    custom_drink_name: 'Also this',
    night_out_id: null,
    logged_at: new Date().toISOString(),
    location: null,
    note: null,
    rating: null,
  });
  check('POST /entries with both drink sources → 400 / 23514', r.status === 400 && r.body.code === '23514', r);

  for (const bad of [0, 4, 2.5, 99999]) {
    r = await api(a, 'POST', '/entries', {
      drink_id: null, custom_drink_name: 'Bad rating', night_out_id: null,
      logged_at: new Date().toISOString(), location: null, note: null, rating: bad,
    });
    check(`rating ${bad} → 400`, r.status === 400, r);
  }

  r = await api(a, 'GET', `/entries/${entryId}`);
  check('GET /entries/:id seeds the edit form', r.body?.drink_name === 'Lager' && r.body.night_out_name === 'E2E Night', r);
  const nightId = r.body.night_out_id;
  check('POST /entries created the night out', !!nightId, r.body);

  r = await api(b, 'GET', `/entries/${entryId}`);
  check("GET /entries/:id hides another user's entry → 404", r.status === 404, r);

  r = await api(a, 'GET', '/entries/history');
  check('GET /entries/history returns own normalized names', r.body?.some((h) => h.normalized_drink_name === 'lager'), r);

  const form = new FormData();
  form.append('file', new Blob([readFileSync(new URL('./fixtures/photo.jpg', import.meta.url))], { type: 'image/jpeg' }), 'p.jpg');
  r = await api(a, 'POST', `/entries/${entryId}/photo`, form);
  const photoPath = r.body?.photo_path;
  check('POST /entries/:id/photo stores a versioned path under the owner folder', r.status === 201 && photoPath?.startsWith(`${a.id}/${entryId}-`) && photoPath.endsWith('.jpg'), r);

  r = await api(a, 'GET', `/entries?user_id=${a.id}`);
  check('GET /entries returns own history', r.body?.length === 1 && r.body[0].id === entryId, r);
  check('GET /entries signs the photo', typeof r.body[0].photo_url === 'string' && r.body[0].photo_url.includes('token='), r.body?.[0]?.photo_url);
  check('GET /entries carries the night out label', r.body[0].night_out_name === 'E2E Night', r.body?.[0]);
  r = await api(a, 'GET', `/entries?user_id=${a.id}&q=lager`);
  check('search matches curated drink name', r.status === 200 && r.body?.length === 1 && r.body[0].id === entryId, r);

  console.log('\n— visibility before friendship —');
  r = await api(null, 'GET', `/entries?user_id=${a.id}&q=Lager`);
  check('filtered history requires a token → 401', r.status === 401, r);
  r = await api(b, 'GET', `/entries?user_id=${a.id}`);
  check("GET /entries for a stranger → 403", r.status === 403, r);
  r = await api(b, 'GET', `/entries?user_id=${a.id}&q=Lager&recommended=true`);
  check('filtered history is also friend-gated → 403', r.status === 403, r);
  r = await api(b, 'GET', `/entries?user_id=${a.id}&photos=true`);
  check('photo grid for a stranger → 403', r.status === 403, r);
  r = await api(b, 'GET', `/profiles/${a.id}/stats`);
  check('GET /profiles/:id/stats for a stranger → 403', r.status === 403, r);
  r = await api(b, 'GET', `/profiles/${a.id}/achievements`);
  check('GET /profiles/:id/achievements for a stranger → 403', r.status === 403, r);
  r = await api(b, 'GET', `/night-outs/${nightId}`);
  check('GET /night-outs/:id for a stranger → 403', r.status === 403, r);
  r = await api(b, 'GET', '/feed');
  check("stranger's feed excludes A", !r.body?.some((e) => e.user_id === a.id), r.body?.length);
  r = await api(b, 'PUT', `/entries/${entryId}/reaction`);
  check("stranger cannot react → 403", r.status === 403, r);

  console.log('\n— friendships —');
  r = await api(a, 'GET', `/friendships/with/${b.id}`);
  check('GET /friendships/with/:id → null when none', r.status === 200 && r.body === null, r);

  r = await api(a, 'POST', '/friendships', { username: nameB });
  check('POST /friendships by username', r.status === 201 && !!r.body.id, r);
  const friendshipId = r.body.id;

  r = await api(a, 'POST', '/friendships', { username: nameB });
  check('POST /friendships duplicate → 409 / 23505', r.status === 409 && r.body.code === '23505', r);

  r = await api(a, 'POST', '/friendships', { username: 'no_such_user_xx' });
  check('POST /friendships unknown username → 404', r.status === 404, r);

  r = await api(a, 'POST', '/friendships', { addressee_id: a.id });
  check('POST /friendships to self → 400 / 23514', r.status === 400 && r.body.code === '23514', r);

  r = await api(b, 'GET', '/friendships');
  check('GET /friendships shows the incoming request with usernames',
    r.body?.[0]?.status === 'pending' && r.body[0].requester.username === nameA, r);

  r = await api(b, 'GET', `/entries?user_id=${a.id}&photos=true`);
  check('photo grid while the request is pending → 403', r.status === 403, r);

  r = await api(a, 'PATCH', `/friendships/${friendshipId}`);
  check('requester cannot accept → 404', r.status === 404, r);

  r = await api(b, 'PATCH', `/friendships/${friendshipId}`);
  check('addressee accepts', r.status === 200 && r.body.id === friendshipId, r);

  r = await api(b, 'PATCH', `/friendships/${friendshipId}`);
  check('accepting twice → 404', r.status === 404, r);

  r = await api(b, 'GET', `/friendships/with/${a.id}`);
  check('GET /friendships/with/:id → accepted row', r.body?.status === 'accepted', r);

  console.log('\n— visibility after friendship —');
  r = await api(b, 'GET', `/entries?user_id=${a.id}`);
  check("friend sees A's entries", r.status === 200 && r.body.length === 1, r);

  r = await api(b, 'GET', `/profiles/${a.id}/stats`);
  check('friend sees stats', r.body?.total_entries === 1 && r.body.unique_drinks === 1 && r.body.nights_out === 1, r);

  r = await api(b, 'GET', `/profiles/${a.id}/achievements`);
  check('friend sees achievements, with the friendship counted', r.status === 200 && r.body.friends === 1, r);

  r = await api(b, 'GET', '/feed');
  const mine = r.body?.find((e) => e.user_id === a.id);
  check("friend's feed includes A's pre-acceptance entry", !!mine, r.body?.length);
  check('feed row carries drink, night, and signed photo',
    mine?.drink_name === 'Lager' && mine.night_out_name === 'E2E Night' && !!mine.photo_url, mine);

  r = await api(b, 'GET', `/feed?limit=1&before_logged_at=${encodeURIComponent(mine.logged_at)}&before_id=${mine.id}`);
  check('feed cursor excludes the row it points at', !r.body?.some((e) => e.id === mine.id), r.body);

  console.log('\n— night outs —');
  r = await api(a, 'GET', '/night-outs');
  check('GET /night-outs lists own sessions', r.body?.some((n) => n.id === nightId), r);

  r = await api(a, 'GET', `/night-outs?since=${new Date(Date.now() + 86400000).toISOString()}`);
  check('GET /night-outs?since filters by start time', r.body?.length === 0, r);

  r = await api(b, 'GET', `/night-outs/${nightId}`);
  check('friend reads the night out', r.body?.name === 'E2E Night', r);

  r = await api(b, 'GET', `/night-outs/${nightId}/entries`);
  check('friend reads the night out entries', r.body?.length === 1 && r.body[0].id === entryId, r);

  r = await api(a, 'GET', `/night-outs/${crypto.randomUUID()}`);
  check('GET /night-outs/:id unknown → 404', r.status === 404, r);

  console.log('\n— reactions —');
  r = await api(b, 'PUT', `/entries/${entryId}/reaction`);
  check('PUT /entries/:id/reaction', r.status === 200 && r.body.reacted === true, r);

  r = await api(b, 'PUT', `/entries/${entryId}/reaction`);
  check('PUT reaction is idempotent', r.status === 200 && r.body.reacted === true, r);

  r = await api(b, 'GET', '/feed');
  let reacted = r.body?.find((e) => e.id === entryId);
  check('feed carries reaction_count and reacted_by_me',
    reacted?.reaction_count === 1 && reacted.reacted_by_me === true, reacted);

  r = await api(a, 'GET', `/entries?user_id=${a.id}`);
  check("owner sees the count but not b's state",
    r.body?.[0]?.reaction_count === 1 && r.body[0].reacted_by_me === false, r.body?.[0]);

  console.log('\n— comments —');
  r = await api(b, 'POST', `/entries/${entryId}/comments`, { body: '  nice one  ' });
  check('POST /entries/:id/comments', r.status === 201 && !!r.body?.id, r);
  const commentId = r.body?.id;

  for (const bad of ['   ', 'x'.repeat(281), 5, undefined]) {
    r = await api(b, 'POST', `/entries/${entryId}/comments`, { body: bad });
    check(`comment ${JSON.stringify(bad)?.slice(0, 12)} → 400`, r.status === 400, r);
  }

  r = await api(a, 'GET', `/entries/${entryId}/comments`);
  check('GET comments, trimmed, with the author',
    r.body?.length === 1 && r.body[0].body === 'nice one' && r.body[0].username === nameB, r.body);

  r = await api(a, 'GET', '/feed');
  check('feed carries comment_count',
    r.body?.find((e) => e.id === entryId)?.comment_count === 1, r.body);

  r = await api(a, 'POST', `/entries/${entryId}/comments`, { body: 'mine' });
  r = await api(b, 'DELETE', `/entries/${entryId}/comments/${r.body?.id}`);
  check("b cannot delete a's comment on a's entry", r.status === 404, r);

  r = await api(a, 'DELETE', `/entries/${entryId}/comments/${commentId}`);
  check("entry owner deletes b's comment", r.status === 200, r);

  console.log('\n— leaderboard —');
  r = await api(a, 'GET', '/leaderboard');
  check('GET /leaderboard has both members, A first',
    r.body?.length === 2 && r.body[0].username === nameA
      && r.body[0].unique_drinks === 1 && r.body[0].nights_out === 1
      && r.body[1].unique_drinks === 0, r.body);

  r = await api(a, 'GET', '/leaderboard?window=month');
  check('GET /leaderboard?window=month works', r.body?.length === 2, r.body);

  r = await api(b, 'PATCH', '/me', { leaderboard_opt_in: false });
  check('PATCH /me leaderboard_opt_in', r.status === 200, r);

  r = await api(a, 'GET', '/leaderboard');
  check("opted-out B leaves A's board", r.body?.length === 1 && r.body[0].username === nameA, r.body);

  r = await api(b, 'GET', '/leaderboard');
  check('opted-out B sees only themself', r.body?.length === 1 && r.body[0].username === nameB, r.body);

  r = await api(b, 'PATCH', '/me', { leaderboard_opt_in: true });
  check('opting back in restores B', r.status === 200 && (await api(a, 'GET', '/leaderboard')).body.length === 2, r);

  console.log('\n— recap —');
  r = await api(a, 'GET', '/recap');
  check('GET /recap counts the week', r.body?.total_entries === 1 && r.body.unique_drinks === 1 && r.body.nights_out === 1, r.body);
  check('GET /recap names the most reacted drink',
    r.body?.most_reacted?.drink_name === 'Lager' && r.body.most_reacted.reactions === 1, r.body?.most_reacted);
  check('GET /recap carries username and period_start', r.body?.username === nameA && !!r.body.period_start, r.body);
  check('GET /recap has no year extras', r.body?.top_drink === undefined, r.body);
  r = await api(a, 'GET', '/recap?period=year');
  check('GET /recap?period=year adds top drink, busiest night and new drinks',
    r.body?.total_entries >= 1 && r.body.top_drink?.name === 'Lager' && r.body.busiest_night?.count >= 1 && r.body.new_drinks >= 1, r.body);

  r = await api(b, 'DELETE', `/entries/${entryId}/reaction`);
  check('DELETE /entries/:id/reaction', r.status === 200 && r.body.reacted === false, r);

  r = await api(b, 'GET', '/feed');
  reacted = r.body?.find((e) => e.id === entryId);
  check('unreact drops the count', reacted?.reaction_count === 0 && reacted.reacted_by_me === false, reacted);

  console.log('\n— updates and deletes —');
  r = await api(a, 'PATCH', `/entries/${entryId}`, {
    drink_id: null,
    custom_drink_name: 'Homemade Punch',
    night_out_id: nightId,
    logged_at: new Date().toISOString(),
    location: 'Kitchen',
    note: 'edited',
    rating: 1,
  });
  check('PATCH /entries/:id', r.status === 200, r);

  r = await api(a, 'GET', `/entries/${entryId}`);
  check('PATCH switched to a custom drink', r.body?.custom_drink_name === 'Homemade Punch' && r.body.drink_id === null, r);
  check('PATCH kept the photo', r.body?.photo_path === photoPath, r.body);

  r = await api(a, 'GET', '/entries/history');
  check('the normalized-name trigger reran on update',
    r.body?.some((h) => h.normalized_drink_name === 'homemade punch'), r);

  r = await api(b, 'PATCH', `/entries/${entryId}`, {
    drink_id: null, custom_drink_name: 'Hijacked', night_out_id: null,
    logged_at: new Date().toISOString(), location: null, note: null, rating: null,
  });
  check("friend cannot edit A's entry → 404", r.status === 404, r);

  r = await api(b, 'DELETE', `/entries/${entryId}`);
  check("friend cannot delete A's entry → 404", r.status === 404, r);

  r = await api(a, 'DELETE', `/entries/${entryId}/photo`);
  check('DELETE /entries/:id/photo clears the path', r.body?.photo_path === null, r);

  r = await api(a, 'GET', `/entries?user_id=${a.id}`);
  check('cleared photo drops the signed url', r.body?.[0]?.photo_url === null, r.body?.[0]);

  const fakeAvatar = new FormData();
  fakeAvatar.append('file', new Blob([Buffer.from('avatar-bytes')], { type: 'image/jpeg' }), 'a.jpg');
  r = await api(a, 'POST', '/me/avatar', fakeAvatar);
  check('POST /me/avatar rejects non-JPEG bytes → 400', r.status === 400, r);

  const avatarForm = new FormData();
  avatarForm.append('file', new Blob([readFileSync(new URL('./fixtures/photo.jpg', import.meta.url))], { type: 'image/jpeg' }), 'a.jpg');
  r = await api(a, 'POST', '/me/avatar', avatarForm);
  check('POST /me/avatar stores under the owner folder', r.body?.avatar_url === `${a.id}/avatar.jpg`, r);

  r = await api(b, 'GET', '/feed');
  check('feed signs the avatar', typeof r.body?.find((e) => e.user_id === a.id)?.avatar_src === 'string', r.body?.[0]);

  r = await api(a, 'GET', '/me');
  check('GET /me signs the avatar', typeof r.body?.avatar_src === 'string' && r.body.avatar_src.includes('token='), r.body);

  r = await api(b, 'GET', `/profiles/${nameA}`);
  check('GET /profiles/:username signs the avatar', typeof r.body?.avatar_src === 'string', r.body);

  r = await api(a, 'DELETE', `/entries/${entryId}`);
  check('DELETE /entries/:id', r.body?.deleted === true, r);

  r = await api(a, 'GET', `/entries/${entryId}`);
  check('deleted entry is gone → 404', r.status === 404, r);

  console.log('\n— searchable history —');
  const searchEntry = async (fields) => {
    const { minutesAgo, ...entryFields } = fields;
    const created = await api(a, 'POST', '/entries', {
      drink_id: null,
      custom_drink_name: 'Soda',
      night_out_id: null,
      logged_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      location: null,
      note: null,
      rating: null,
      ...entryFields,
    });
    check(`create search fixture ${fields.custom_drink_name}`, created.status === 201 && !!created.body?.id, created);
    return created.body?.id;
  };
  const cafeId = await searchEntry({ custom_drink_name: 'Café 100%_', rating: 3, minutesAgo: 4 });
  const moonId = await searchEntry({ custom_drink_name: 'Ginger Ale', location: 'Moon%_ Bar', note: "A comet passed by O'Brien\\Lounge", rating: 1, minutesAgo: 3 });
  const firstNightId = await searchEntry({ custom_drink_name: 'Soda', note: 'Quiet café corner', new_night_out: { name: 'Golden Hour', location: null }, minutesAgo: 2 });
  r = await api(a, 'GET', `/entries/${firstNightId}`);
  const searchNightId = r.body?.night_out_id;
  check('search fixture has a night out', !!searchNightId, r);
  const lastNightId = await searchEntry({ custom_drink_name: 'Tonic', night_out_id: searchNightId, rating: 3, minutesAgo: 1 });

  const history = (user, params) => api(user, 'GET', `/entries?${new URLSearchParams({ user_id: a.id, ...params })}`);
  r = await history(a, {});
  const unfilteredIds = r.body?.map((e) => e.id);
  const whitespace = await history(a, { q: '  ' });
  check('whitespace-only search equals unfiltered history', r.status === 200 && whitespace.status === 200 && JSON.stringify(whitespace.body?.map((e) => e.id)) === JSON.stringify(unfilteredIds), whitespace);
  r = await history(a, { q: 'CAFÉ' });
  check('case-insensitive Unicode search matches drink and note', r.status === 200 && r.body?.length === 2 && r.body.some((e) => e.id === cafeId) && r.body.some((e) => e.id === firstNightId), r);
  r = await history(a, { q: 'Moon' });
  check('search matches location', r.status === 200 && r.body?.length === 1 && r.body[0].id === moonId, r);
  r = await history(a, { q: 'comet' });
  check('search matches note', r.status === 200 && r.body?.length === 1 && r.body[0].id === moonId, r);
  r = await history(a, { q: "O'Brien\\Lounge" });
  check('apostrophe and backslash are literal search text', r.status === 200 && r.body?.length === 1 && r.body[0].id === moonId, r);
  r = await history(a, { q: 'Golden Hour' });
  check('search matches night label', r.status === 200 && r.body?.length === 2 && r.body[0].id === lastNightId && r.body[1].id === firstNightId, r);
  r = await history(a, { q: '%_', limit: '1', offset: '0' });
  check('literal wildcard search filters before first page', r.status === 200 && r.body?.length === 1 && r.body[0].id === moonId, r);
  r = await history(a, { q: '%_', limit: '1', offset: '1' });
  check('literal wildcard search filters before second page', r.status === 200 && r.body?.length === 1 && r.body[0].id === cafeId, r);
  r = await history(a, { q: '  %_  ', recommended: 'true' });
  check('trimmed search and recommended-only match true rows', r.status === 200 && r.body?.length === 1 && r.body[0].id === cafeId, r);
  r = await history(a, { recommended: 'true' });
  check('recommended-only excludes false and null', r.status === 200 && r.body?.length === 2 && r.body[0].id === lastNightId && r.body[1].id === cafeId, r);
  r = await history(a, { q: "' OR 1=1 --" });
  check('search text cannot change the SQL predicate', r.status === 200 && r.body?.length === 0, r);
  r = await history(a, { q: '🫧'.repeat(120) });
  check('search accepts exactly 120 Unicode characters', r.status === 200 && r.body?.length === 0, r);
  r = await history(a, { q: '🫧'.repeat(121) });
  check('search over 120 Unicode characters → 400', r.status === 400, r);
  r = await api(a, 'GET', `/entries?user_id=${a.id}&q=x&q=y`);
  check('repeated q values → 400', r.status === 400, r);
  r = await history(a, { recommended: 'false' });
  check('unsupported recommended value → 400', r.status === 400, r);
  r = await api(a, 'GET', `/entries?user_id=${a.id}&recommended=true&recommended=true`);
  check('repeated recommended values → 400', r.status === 400, r);
  r = await history(b, { q: '%_', recommended: 'true' });
  check('friend can search recommended history', r.status === 200 && r.body?.length === 1 && r.body[0].id === cafeId, r);

  for (const id of [cafeId, lastNightId]) {
    const gridForm = new FormData();
    gridForm.append('file', new Blob([readFileSync(new URL('./fixtures/photo.jpg', import.meta.url))], { type: 'image/jpeg' }), 'p.jpg');
    r = await api(a, 'POST', `/entries/${id}/photo`, gridForm);
    check('upload photo grid fixture', r.status === 201, r);
  }
  const isGrid = (res) => res.status === 200 &&
    JSON.stringify(res.body?.map((e) => e.id)) === JSON.stringify([lastNightId, cafeId]) &&
    res.body.every((e) => e.photo_url?.includes('token='));
  r = await history(a, { photos: 'true' });
  check('photos=true returns only entries with a photo, newest first, signed', isGrid(r), r);
  for (const [offset, id] of [lastNightId, cafeId, undefined].entries()) {
    r = await history(a, { photos: 'true', limit: '1', offset: String(offset) });
    check(`photos=true filters before paging, offset ${offset}`, r.status === 200 && r.body?.length === (id ? 1 : 0) && r.body[0]?.id === id, r);
  }
  r = await history(b, { photos: 'true' });
  check('friend gets the same photo grid', isGrid(r), r);
  r = await history(a, { photos: 'false' });
  check('unsupported photos value → 400', r.status === 400, r);
  r = await api(a, 'GET', `/entries?user_id=${a.id}&photos=true&photos=true`);
  check('repeated photos values → 400', r.status === 400, r);

  r = await api(b, 'DELETE', `/friendships/${friendshipId}`);
  check('DELETE /friendships/:id (unfriend)', r.body?.deleted === true, r);

  r = await api(b, 'GET', `/entries?user_id=${a.id}`);
  check('unfriending revokes visibility immediately → 403', r.status === 403, r);
  r = await history(b, { q: 'Golden Hour' });
  check('unfriending revokes filtered history → 403', r.status === 403, r);

  r = await api(b, 'DELETE', `/friendships/${friendshipId}`);
  check('DELETE /friendships/:id twice → 404', r.status === 404, r);

  console.log('\n— blocks —');
  r = await api(a, 'POST', '/friendships', { username: nameB });
  const refriendId = r.body?.id;
  check('re-friending after unfriend works', r.status === 201 && !!refriendId, r);
  r = await api(b, 'PATCH', `/friendships/${refriendId}`);
  check('B accepts again', r.status === 200, r);

  r = await api(b, 'GET', '/friendships');
  const refriend = r.body?.find((x) => x.id === refriendId);
  check('GET /friendships signs the requester avatar', typeof refriend?.requester?.avatar_src === 'string' && refriend.requester.avatar_src.includes('token='), refriend);
  check('GET /friendships leaves avatar_src null for a user without one', refriend?.addressee?.avatar_src === null, refriend);

  r = await api(a, 'POST', '/blocks', { blocked_id: b.id });
  check('POST /blocks', r.status === 201 && r.body.blocked === true, r);

  r = await api(b, 'GET', `/friendships/with/${a.id}`);
  check('blocking dissolved the friendship', r.status === 200 && r.body === null, r);

  r = await api(b, 'GET', `/entries?user_id=${a.id}`);
  check("blocked B cannot see A's entries → 403", r.status === 403, r);
  r = await history(b, { q: 'Golden Hour' });
  check('blocked B cannot search A’s history → 403', r.status === 403, r);
  r = await history(b, { photos: 'true' });
  check('blocked B cannot see A’s photo grid → 403', r.status === 403, r);

  r = await api(b, 'POST', '/friendships', { username: nameA });
  check('blocked B cannot re-friend → 403', r.status === 403, r);

  r = await api(a, 'POST', '/friendships', { username: nameB });
  check('blocker cannot re-friend either → 403', r.status === 403, r);

  r = await api(a, 'GET', '/blocks');
  check('GET /blocks lists B with username', r.body?.length === 1 && r.body[0].username === nameB, r);

  r = await api(b, 'GET', '/blocks');
  check("B's own block list is empty", r.body?.length === 0, r);

  r = await api(a, 'POST', '/blocks', { blocked_id: a.id });
  check('blocking yourself → 400 / 23514', r.status === 400 && r.body.code === '23514', r);

  r = await api(a, 'DELETE', `/blocks/${b.id}`);
  check('DELETE /blocks/:id (unblock)', r.body?.blocked === false, r);

  r = await api(a, 'DELETE', `/blocks/${b.id}`);
  check('unblocking twice → 404', r.status === 404, r);

  r = await api(b, 'POST', '/friendships', { username: nameA });
  check('after unblock, requests flow again', r.status === 201, r);

  console.log('\n— bingo —');
  r = await api(null, 'GET', '/bingo');
  check('GET /bingo without a token → 401', r.status === 401, r);
  const catalogIds = new Set((await api(a, 'GET', '/drinks')).body.map((d) => d.id));
  const bingo = async (user) => (await api(user, 'GET', '/bingo')).body;
  const idSet = (card) => JSON.stringify(card?.squares?.map((s) => s.id).sort((x, y) => x - y));
  const cardA = await bingo(a);
  check('GET /bingo has a month and 16 unique catalog drinks',
    /^\d{4}-\d{2}$/.test(cardA?.month) && cardA.squares.length === 16 &&
    new Set(cardA.squares.map((s) => s.id)).size === 16 && cardA.squares.every((s) => catalogIds.has(s.id)), cardA);
  check('GET /bingo is the same on a second call', JSON.stringify(await bingo(a)) === JSON.stringify(cardA), cardA);
  check("B's card differs from A's", idSet(await bingo(b)) !== idSet(cardA), cardA);

  console.log('\n— bar passport —');
  const atBar = (bar_id, location) => ({
    drink_id: null, custom_drink_name: 'Passport drink', night_out_id: null,
    logged_at: new Date().toISOString(), location, note: null, rating: null, bar_id,
  });
  const barEntries = [];
  for (const [id, place] of [['node/1', 'Old Name'], ['node/1', 'First Bar'], ['node/2', 'Second Bar'], [null, 'A friend’s house']]) {
    r = await api(a, 'POST', '/entries', atBar(id, place));
    check(`POST /entries at ${id ?? 'a typed place'}`, r.status === 201, r);
    barEntries.push(r.body.id);
  }
  r = await api(a, 'GET', '/collection/passport/bars');
  const byBar = Object.fromEntries((r.body ?? []).map((bar) => [bar.bar_id, bar]));
  check('GET /collection/passport/bars groups by bar id: counts 2 and 1',
    r.status === 200 && r.body.length === 2 && byBar['node/1']?.drinks === 2 && byBar['node/2']?.drinks === 1, r);
  check('a bar is named by its latest location', byBar['node/1']?.name === 'First Bar', r);
  check('a bar has first and last visits',
    new Date(byBar['node/1']?.first_visit_at) <= new Date(byBar['node/1']?.last_visit_at), r);
  r = await api(b, 'GET', '/collection/passport/bars');
  check('the bar passport is private', r.status === 200 && r.body.length === 0, r);
  r = await api(a, 'GET', `/entries/${barEntries[2]}`);
  check('GET /entries/:id carries bar_id', r.body?.bar_id === 'node/2', r);
  r = await api(a, 'PATCH', `/entries/${barEntries[2]}`, atBar(null, 'Typed over'));
  check('PATCH /entries/:id clears bar_id', r.status === 200, r);
  r = await api(a, 'GET', '/collection/passport/bars');
  check('a typed-over bar leaves the passport', r.body?.length === 1 && r.body[0].bar_id === 'node/1', r);
  r = await api(a, 'POST', '/entries', atBar('node/3', null));
  check('bar_id without a location → 400 / 23514', r.status === 400 && r.body.code === '23514', r);

  console.log('\n— account deletion —');
  r = await api(a, 'DELETE', '/me');
  check('DELETE /me', r.body?.deleted === true, r);

  r = await api(b, 'GET', `/profiles/${nameA}`);
  check('deleting the auth user cascades the profile → 404', r.status === 404, r);
} finally {
  // Belt and braces: A is usually gone via DELETE /me already.
  for (const u of [a, b]) {
    await admin(`/admin/users/${u.id}`, { method: 'DELETE' }).catch(() => {});
  }
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => `  - ${f}`).join('\n'));
  process.exit(1);
}
