// Shared night outs against the real API and Postgres; disposable local users only.
// NIGHT_LOG=<file> also writes every request, check and table snapshot there.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';

const { DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, NIGHT_LOG } = process.env;
const base = process.env.API_URL ?? 'http://localhost:3101';
for (const url of [DATABASE_URL, SUPABASE_URL, base]) {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'Local targets only');
}
const db = postgres(DATABASE_URL, { prepare: false, connection: { application_name: 'night-test' } });
const users = [];
const failures = [];
const log = [];
const names = new Map(); // uuid -> readable name, for the log
let checks = 0;

const readable = (text) => text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => names.get(id) ?? id.slice(0, 8));
const section = (title) => log.push(`\n## ${title}\n`);
function check(actual, expected, label) {
  checks++;
  try {
    assert.deepEqual(actual, expected, label);
    log.push(`- PASS ${label}`);
  } catch {
    failures.push(`${label}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
    log.push(`- **FAIL** ${label}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
  }
}
async function auth(path, body, method = 'POST') {
  const r = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method,
    headers: { apikey: SUPABASE_SECRET_KEY, authorization: `Bearer ${SUPABASE_SECRET_KEY}`, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.ok(r.ok, `Auth ${path}: ${r.status}`);
  return r.json();
}

// The API limits each write handler per IP (30/min; comments 15/min), and every
// user here shares one address. Wait instead of tripping a 429.
const sent = new Map();
async function pace(method, path) {
  if (method === 'GET') return;
  const key = `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`;
  const limit = key.endsWith('/comments') ? 12 : 25;
  const times = (sent.get(key) ?? []).filter((t) => Date.now() - t < 61_000);
  if (times.length >= limit) {
    const wait = 61_000 - (Date.now() - times[0]);
    console.log(`  (waiting ${Math.ceil(wait / 1000)}s for the ${key} rate limit)`);
    await delay(wait);
    times.length = 0;
  }
  times.push(Date.now());
  sent.set(key, times);
}
async function api(user, path, method = 'GET', body, quiet = false) {
  await pace(method, path);
  const r = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${user.token}`, 'content-type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  const parsed = text ? JSON.parse(text) : null;
  if (!quiet && method !== 'GET') {
    const note = r.status >= 400 ? parsed?.message : parsed?.status ?? '';
    log.push(`      ${user.name.padEnd(4)} ${method.padEnd(6)} ${readable(path).padEnd(44)} -> ${r.status} ${note ?? ''}`);
  }
  return { status: r.status, body: parsed };
}
async function makeUser(name) {
  const email = `night-${crypto.randomUUID()}@example.com`, password = crypto.randomUUID();
  const u = await auth('/admin/users', { email, password, email_confirm: true });
  users.push(u);
  u.name = name;
  names.set(u.id, name);
  u.token = (await auth('/token?grant_type=password', { email, password })).access_token;
  const r = await api(u, '/me', 'POST', { username: `n_${u.id.replaceAll('-', '').slice(0, 15)}`, timezone: 'UTC' }, true);
  assert.equal(r.status, 201);
  return u;
}
const befriend = (a, b) => db`insert into friendships (requester_id, addressee_id, status, accepted_at)
  values (${a.id}, ${b.id}, 'accepted', now())`;
const unfriend = (a, b) => db`delete from friendships where requester_id in (${a.id}, ${b.id}) and addressee_id in (${a.id}, ${b.id})`;
const drink = (name, night = null, extra = {}) => ({ drink_id: null, custom_drink_name: name, night_out_id: night,
  logged_at: new Date().toISOString(), location: null, note: null, rating: null, ...extra });
const log_drink = async (user, name, night) => (await api(user, '/entries', 'POST', drink(name, night)));
const authors = async (viewer, night) => {
  const r = await api(viewer, `/night-outs/${night}/entries`);
  return r.status === 200 ? [...new Set(r.body.map((e) => names.get(e.user_id)))].sort().join('') : r.status;
};
const role = async (viewer, night) => {
  const r = await api(viewer, `/night-outs/${night}`);
  return r.status === 200 ? r.body.role : r.status;
};
const memberList = async (viewer, night) => {
  const r = await api(viewer, `/night-outs/${night}`);
  return r.body.members.map((m) => `${names.get(m.user_id)}:${m.status}`).sort().join(' ');
};
async function snapshot(title, night) {
  const members = await db`select user_id, status from night_out_members where night_out_id = ${night} order by created_at`;
  const tally = await db`select user_id, count(*)::int as drinks from entries where night_out_id = ${night} group by 1`;
  const [n] = await db`select started_at, ended_at, coalesce(ended_at, started_at + interval '8 hours') as closes_at,
    now() < coalesce(ended_at, started_at + interval '8 hours') as live from night_outs where id = ${night}`;
  const count = (id) => tally.find((t) => t.user_id === id)?.drinks ?? 0;
  log.push(`\n**Snapshot: ${title}**\n`);
  if (!n) { log.push('night row: gone\n'); return; }
  log.push(`night: ${n.live ? 'live' : 'closed'}, ended_at ${n.ended_at ? 'set' : 'null'}, total drinks ${tally.reduce((s, t) => s + t.drinks, 0)}\n`);
  log.push('| person | status | drinks in night |', '| --- | --- | --- |');
  log.push(`| ${names.get((await db`select user_id from night_outs where id = ${night}`)[0].user_id)} | host | ${count((await db`select user_id from night_outs where id = ${night}`)[0].user_id)} |`);
  for (const m of members) log.push(`| ${names.get(m.user_id)} | ${m.status} | ${count(m.user_id)} |`);
  log.push('');
}
/** Resolves once a statement from the API is blocked on a row lock. */
async function untilBlocked() {
  for (let i = 0; i < 150; i++) {
    const rows = await db`select pid from pg_stat_activity where datname = current_database()
      and wait_event_type = 'Lock' and application_name <> 'night-test'`;
    if (rows.length) return true;
    await delay(20);
  }
  return false;
}
// The check to run on production after shipping: nobody's drink sits in a night they are not in.
const strays = async () => (await db`select count(*)::int as n from entries e join night_outs n on n.id = e.night_out_id
  where e.user_id <> n.user_id and not exists (select 1 from night_out_members m
    where m.night_out_id = n.id and m.user_id = e.user_id and m.status in ('joined', 'left'))`)[0].n;

try {
  // H hosts. A and B join and are not friends with each other. I declines, then
  // joins after all. R gets removed. X joins and is in a block pair with A.
  // F is a friend of H and A who is never invited. O knows nobody.
  const [H, A, B, I, R, X, F, O] = await Promise.all(['H', 'A', 'B', 'I', 'R', 'X', 'F', 'O'].map(makeUser));
  for (const friend of [A, B, I, R, X, F]) await befriend(H, friend);
  await befriend(A, F);
  await db`insert into blocks (blocker_id, blocked_id) values (${A.id}, ${X.id})`;

  section('1. Create');
  check((await api(H, '/night-outs', 'POST', { name: 42 })).status, 400, 'a name that is not text is refused');
  check((await api(H, '/night-outs', 'POST', { name: '' })).status, 400, 'an empty name is refused');
  check((await api(H, '/night-outs', 'POST', { name: 'x'.repeat(81) })).status, 400, 'an 81 character name is refused');
  const made = await api(H, '/night-outs', 'POST', { name: 'Friday', location: 'The Anchor', started_at: '2030-01-01T00:00:00Z' });
  check(made.status, 201, 'host creates a night');
  const N = made.body.id;
  names.set(N, 'Friday');
  const fresh = (await api(H, `/night-outs/${N}`)).body;
  check(Math.abs(Date.now() - Date.parse(fresh.started_at)) < 60_000, true, 'a started_at in the body is ignored: the night starts now');
  check([fresh.phase, fresh.can_log, fresh.role], ['live', true, 'host'], 'a new night is live and the host can log');
  check(Math.round((Date.parse(fresh.closes_at) - Date.parse(fresh.started_at)) / 3_600_000), 8, 'it closes 8 hours after the start');

  section('2. Invite');
  for (const guest of [A, B, I, R, X]) {
    check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: guest.id })).status, 201, `host invites ${guest.name}`);
  }
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: A.id })).status, 409, 'inviting someone twice is refused');
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: O.id })).status, 403, 'the host cannot invite a non-friend');
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: H.id.toUpperCase() })).status, 400, 'the host cannot invite themselves');
  check((await api(H, `/night-outs/${N}/members`, 'POST', {})).status, 400, 'an invite needs a user_id');
  check((await api(A, `/night-outs/${N}/members`, 'POST', { user_id: F.id })).status, 403, 'a guest cannot invite');
  check((await api(O, `/night-outs/${N}/members`, 'POST', { user_id: F.id })).status, 403, 'an outsider cannot invite');
  check((await api(H, `/night-outs/${crypto.randomUUID()}/members`, 'POST', { user_id: A.id })).status, 404, 'inviting into a night that does not exist is 404');
  const invite = (await api(I, '/night-outs/invites')).body;
  check([invite.length, invite[0]?.id, invite[0]?.host_username], [1, N, (await api(H, '/me')).body.username], 'the invite shows on the guest\'s list with the host\'s name');
  check((await api(F, '/night-outs/invites')).body.length, 0, 'someone who was not invited has no invites');
  check(await role(A, N), 'invited', 'an invited person sees the night as invited');
  check((await log_drink(A, 'too early', N)).status, 403, 'an invited person cannot log to the night before accepting');
  await snapshot('after invites', N);

  section('3. Accept, decline, and who may join');
  for (const guest of [A, B, R, X]) {
    check((await api(guest, `/night-outs/${N}/join`, 'POST')).body.status, 'joined', `${guest.name} accepts`);
  }
  check((await api(A, `/night-outs/${N}/join`, 'POST')).status, 404, 'joining twice changes nothing');
  check((await api(F, `/night-outs/${N}/join`, 'POST')).status, 404, 'a friend of the host who was not invited cannot join');
  check((await api(O, `/night-outs/${N}/join`, 'POST')).status, 403, 'an outsider cannot join');
  check((await api(I, `/night-outs/${N}/leave`, 'POST')).body.status, 'declined', 'I declines');
  check((await api(I, '/night-outs/invites')).body.length, 0, 'a declined invite leaves the list');
  check(await role(I, N), 'declined', 'the person who declined can still open the night');
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: I.id })).status, 409, 'the host cannot re-invite someone who declined');
  check((await api(F, `/night-outs/${N}/leave`, 'POST')).status, 404, 'leaving a night you are not in is 404');

  section('4. Logging');
  const entry = {};
  for (const person of [H, A, B, R, X]) {
    const r = await log_drink(person, `${person.name}'s beer`, N);
    check(r.status, 201, `${person.name} logs a drink to the night`);
    entry[person.name] = r.body.id;
    names.set(r.body.id, `${person.name}-drink`);
  }
  for (const person of [I, F, O]) {
    check((await log_drink(person, 'gatecrash', N)).status, 403, `${person.name} (not in the night) cannot log to it`);
  }
  check((await api(O, '/entries', 'POST', { ...drink('sneaky'), new_night_out: { id: N, name: 'mine', location: null } })).status, 403,
    'new_night_out carrying someone else\'s night id is refused');
  check((await log_drink(A, 'ghost', crypto.randomUUID())).status, 403, 'logging to a night that does not exist is refused');
  const own = (await log_drink(F, 'F at home', null)).body.id;
  check((await api(F, `/entries/${own}`, 'PATCH', drink('F at home', N))).status, 403, 'an outsider cannot move an existing drink into the night');
  await snapshot('everyone has logged', N);

  section('5. Who sees what (role matrix)');
  check(await Promise.all([H, A, B, X, R, I, F, O].map((p) => role(p, N))), ['host', 'joined', 'joined', 'joined', 'joined', 'declined', 'friend', 403], 'roles: H A B X R I F O');
  check(await authors(H, N), 'ABHRX', 'the host sees everyone\'s drinks');
  check(await authors(B, N), 'ABHRX', 'B sees A\'s drinks though they are not friends');
  check(await authors(A, N), 'ABHR', 'A does not see X (block pair)');
  check(await authors(X, N), 'BHRX', 'X does not see A (block pair)');
  check(await authors(F, N), 'AH', 'the host\'s friend outside the night sees only their own friends\' drinks');
  check(await authors(I, N), 'H', 'the person who declined gets only their own friends\' drinks');
  check(await authors(O, N), 403, 'an outsider gets nothing');
  check(await memberList(H, N), 'A:joined B:joined I:declined R:joined X:joined', 'the host sees every member and status');
  check(await memberList(B, N), 'A:joined B:joined R:joined X:joined', 'a member sees who is in, not who declined');
  check(await memberList(A, N), 'A:joined B:joined R:joined', 'A\'s member list leaves out X (block pair)');
  check(await memberList(I, N), 'A:joined B:joined R:joined X:joined', 'an invitee sees who is in');
  check(await memberList(F, N), '', 'the host\'s friend outside the night gets no member list');
  check((await api(A, '/night-outs')).body.some((n) => n.id === N && n.can_log), true, 'the night is in a member\'s own list');
  check((await api(A, '/night-outs')).body.find((n) => n.id === N).hosted, false, 'where it is not marked as hosted by them');
  check((await api(H, '/night-outs')).body.find((n) => n.id === N).hosted, true, 'and it is marked as hosted in the host\'s list');
  const p1 = (await api(H, '/night-outs?limit=1')).body;
  const p2 = (await api(H, `/night-outs?limit=1&before_started_at=${encodeURIComponent(p1[0].started_at)}&before_id=${p1[0].id}`)).body;
  check([p1.length, p2.some((n) => n.id === p1[0].id)], [1, false], 'the list pages: the next page starts after the last night of this one');
  check((await api(H, '/night-outs?limit=0')).status, 400, 'a page size of 0 is refused');
  check((await api(I, '/night-outs')).body.some((n) => n.id === N), false, 'it is not in the list of someone who declined');

  section('6. Reactions and comments inside the night');
  check((await api(B, `/entries/${entry.A}/reaction`, 'PUT')).status, 200, 'B reacts to A\'s drink (not friends, same night)');
  check((await api(B, `/entries/${entry.A}/comments`, 'POST', { body: 'cheers' })).status, 201, 'B comments on A\'s drink');
  check((await api(A, `/entries/${entry.A}/comments`)).body.map((c) => c.body), ['cheers'], 'A reads B\'s comment');
  check((await api(X, `/entries/${entry.A}/reaction`, 'PUT')).status, 403, 'X cannot react to A\'s drink (block pair)');
  check((await api(A, `/entries/${entry.X}/comments`, 'POST', { body: 'hi' })).status, 403, 'A cannot comment on X\'s drink (block pair)');
  check((await api(X, `/entries/${entry.B}/comments`, 'POST', { body: 'from X' })).status, 201, 'X comments on B\'s drink');
  check((await api(A, `/entries/${entry.B}/comments`)).body.map((c) => c.body), [], 'A does not see X\'s comment on B\'s drink');
  check((await api(B, `/entries/${entry.B}/comments`)).body.map((c) => c.body), ['from X'], 'B does see it');
  check((await api(F, `/entries/${entry.A}/reaction`, 'PUT')).status, 200, 'F reacts to friend A\'s drink, as today');
  check((await api(F, `/entries/${entry.B}/reaction`, 'PUT')).status, 403, 'F cannot react to B\'s drink (not a friend, not in the night)');
  check((await api(I, `/entries/${entry.B}/comments`)).status, 403, 'the person who declined cannot read comments on a non-friend\'s drink');
  check((await api(O, `/entries/${entry.H}/reaction`, 'PUT')).status, 403, 'an outsider cannot react');
  check((await api(O, `/entries/${crypto.randomUUID()}/reaction`, 'PUT')).status, 404, 'a missing drink is 404');

  section('7. The night opens nothing else');
  check((await api(A, `/entries?user_id=${B.id}`)).status, 403, 'A cannot read B\'s history');
  check((await api(A, `/profiles/${B.id}/stats`)).status, 403, 'A cannot read B\'s stats');
  check((await api(A, `/profiles/${B.id}/achievements`)).status, 403, 'A cannot read B\'s achievements');
  check((await api(A, '/feed')).body.some((e) => e.user_id === B.id), false, 'B\'s drinks are not in A\'s feed');
  check((await api(B, '/feed')).body.some((e) => e.user_id === A.id), false, 'A\'s drinks are not in B\'s feed');

  section('8. Leaving ("I went home") and coming back');
  check((await api(B, `/night-outs/${N}/leave`, 'POST')).body.status, 'left', 'B leaves');
  check((await log_drink(B, 'one more', N)).status, 403, 'someone who left cannot log a new drink to the night');
  check((await api(B, `/entries/${entry.B}`, 'PATCH', drink('B\'s beer', N, { note: 'typo fixed' }))).status, 200, 'they can still edit the drink they logged there');
  const elsewhere = (await log_drink(B, 'at home', null)).body.id;
  check((await api(B, `/entries/${elsewhere}`, 'PATCH', drink('at home', N))).status, 403, 'they cannot move another drink into the night');
  check((await api(B, `/entries/${elsewhere}`, 'PATCH', { ...drink('at home'), new_night_out: { id: N, name: 'x', location: null } })).status, 403,
    'nor through new_night_out with the night\'s id');
  const late = (await log_drink(A, 'A after B left', N)).body.id;
  check(await authors(B, N), 'ABHRX', 'they still see the night, including drinks logged after they left');
  check((await api(B, `/entries/${late}/reaction`, 'PUT')).status, 200, 'and can react to a drink logged after they left');
  check((await api(B, `/entries/${late}/comments`, 'POST', { body: 'wish I stayed' })).status, 201, 'and comment on it');
  check((await api(H, `/night-outs/${N}`)).body.members.find((m) => m.user_id === B.id).status, 'left', 'the host sees B as left');
  await snapshot('B went home: drinks stay in the tally', N);
  await unfriend(H, B);
  check((await api(B, `/night-outs/${N}/join`, 'POST')).status, 404, 'someone who left cannot rejoin after unfriending the host');
  await befriend(H, B);
  check((await api(B, `/night-outs/${N}/join`, 'POST')).body.status, 'joined', 'B rejoins');
  check((await api(B, `/entries/${elsewhere}`, 'PATCH', drink('at home', null))).status, 200, 'editing a drink outside any night is unaffected');
  check((await api(B, `/entries/${entry.B}`, 'PATCH', drink('B\'s beer', null))).status, 200, 'a member can take their drink off the night');
  check((await api(B, `/entries/${entry.B}`, 'PATCH', drink('B\'s beer', N))).status, 200, 'and, while joined, put it back');

  section('9. Declining is not final');
  check((await api(I, `/night-outs/${N}/join`, 'POST')).body.status, 'joined', 'I joins after declining');
  check((await log_drink(I, 'I made it', N)).status, 201, 'and can log');
  await unfriend(H, I);
  check(await role(I, N), 'joined', 'a joined member who unfriends the host stays in the night');
  await befriend(H, I);

  section('10. Removing someone');
  check((await api(A, `/night-outs/${N}/members/${B.id}`, 'DELETE')).status, 403, 'a guest cannot remove anyone');
  check((await api(H, `/night-outs/${N}/members/${F.id}`, 'DELETE')).status, 404, 'removing someone who is not in the night is 404');
  check((await api(H, `/night-outs/${N}/members/${R.id}`, 'DELETE')).body.status, 'removed', 'host removes R');
  check((await db`select night_out_id from entries where id = ${entry.R}`)[0], { night_out_id: null }, 'R\'s drink is off the night and still exists');
  check(await authors(H, N), 'ABHIX', 'R is gone from the timeline');
  check(await role(R, N), 'friend', 'R sees the night as any friend of the host does');
  check((await api(R, `/night-outs/${N}/join`, 'POST')).status, 404, 'R cannot rejoin alone');
  check((await log_drink(R, 'sneak back', N)).status, 403, 'R cannot log to the night');
  check((await api(R, `/entries/${entry.R}`, 'PATCH', drink('R\'s beer', N))).status, 403, 'R cannot put the drink back');
  check(await memberList(H, N), 'A:joined B:joined I:joined R:removed X:joined', 'the host sees R as removed');
  check(await memberList(A, N), 'A:joined B:joined I:joined', 'other members no longer see R');
  await snapshot('R removed: their drink left the tally', N);
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: R.id })).status, 201, 'the host can invite R again');
  check((await api(R, `/night-outs/${N}/join`, 'POST')).body.status, 'joined', 'R accepts and is back');

  section('11. Races between a removal and a drink being saved');
  // Removal first: hold the member row as the removal does, start a save, then finish the removal.
  let pending;
  await db.begin(async (tx) => {
    await tx`select 1 from night_out_members where night_out_id = ${N} and user_id = ${R.id} for update`;
    pending = log_drink(R, 'racing the removal', N);
    check(await untilBlocked(), true, 'the save waits on the member row while a removal is in flight');
    await tx`update night_out_members set status = 'removed' where night_out_id = ${N} and user_id = ${R.id}`;
    await tx`update entries set night_out_id = null where night_out_id = ${N} and user_id = ${R.id}`;
  });
  check((await pending).status, 403, 'once the removal commits, the waiting save is refused');
  check((await db`select count(*)::int as n from entries where night_out_id = ${N} and user_id = ${R.id}`)[0].n, 0, 'no drink of R\'s is left in the night');
  // Save first: hold the row as a save does, with the drink written but not committed.
  await api(H, `/night-outs/${N}/members`, 'POST', { user_id: R.id });
  await api(R, `/night-outs/${N}/join`, 'POST');
  await db.begin(async (tx) => {
    await tx`select 1 from night_out_members where night_out_id = ${N} and user_id = ${R.id} for share`;
    await tx`insert into entries (user_id, custom_drink_name, night_out_id, normalized_drink_name)
      values (${R.id}, 'in flight', ${N}, '')`;
    pending = api(H, `/night-outs/${N}/members/${R.id}`, 'DELETE');
    check(await untilBlocked(), true, 'the removal waits on the member row while a save is in flight');
  });
  check((await pending).body.status, 'removed', 'the removal goes through after the save commits');
  check((await db`select count(*)::int as n from entries where night_out_id = ${N} and user_id = ${R.id}`)[0].n, 0, 'and it took the just-saved drink off the night too');
  // Same thing with real concurrent requests, including a drink being moved in by PATCH.
  for (let round = 1; round <= 4; round++) {
    await api(H, `/night-outs/${N}/members`, 'POST', { user_id: R.id }, true);
    await api(R, `/night-outs/${N}/join`, 'POST', undefined, true);
    const [, saved] = await Promise.all([
      api(H, `/night-outs/${N}/members/${R.id}`, 'DELETE', undefined, true),
      round % 2 ? api(R, '/entries', 'POST', drink(`race ${round}`, N), true)
        : api(R, `/entries/${entry.R}`, 'PATCH', drink('R\'s beer', N), true),
    ]);
    const left = (await db`select count(*)::int as n from entries where night_out_id = ${N} and user_id = ${R.id}`)[0].n;
    check(left, 0, `concurrent round ${round} (${round % 2 ? 'POST' : 'PATCH'} answered ${saved.status}): no drink of a removed person stays in the night`);
  }
  check(await strays(), 0, 'database-wide: no drink sits in a night its author is not in');

  section('12. A block with the host');
  check((await api(X, '/blocks', 'POST', { blocked_id: H.id })).status, 201, 'X blocks the host');
  check(await role(X, N), 403, 'X loses the night');
  check((await log_drink(X, 'blocked', N)).status, 403, 'X cannot log to it');
  check((await api(X, `/entries/${entry.B}/reaction`, 'PUT')).status, 403, 'X cannot react to another member\'s drink by id');
  check((await api(X, `/entries/${entry.B}/comments`)).status, 403, 'X cannot read comments on another member\'s drink by id');
  check((await api(X, `/night-outs/${N}/join`, 'POST')).status, 403, 'X cannot rejoin');
  check((await api(X, '/night-outs')).body.some((n) => n.id === N), false, 'the night is gone from X\'s list');
  check(await authors(H, N), 'ABHI', 'the host no longer sees X\'s drinks');
  check((await memberList(H, N)).includes('X'), false, 'nor X in the member list');
  check(await authors(B, N), 'ABHIX', 'members without a block still see X\'s drinks');

  section('13. Timing: closing, late drinks, ending early');
  const move = (id, startedAgo, endedAgo = null) => db`update night_outs set
    started_at = now() - ${startedAgo}::interval, ended_at = now() - ${endedAgo}::interval where id = ${id}`;
  await api(B, `/night-outs/${N}/leave`, 'POST');
  await move(N, '9 hours');
  log.push('      (clock: the night started 9 hours ago, so it closed 1 hour ago)');
  let view = (await api(A, `/night-outs/${N}`)).body;
  check([view.phase, view.can_log], ['closed', true], 'after 8 hours it is closed, and a member can still add a late drink');
  check((await api(B, `/night-outs/${N}`)).body.can_log, false, 'someone who left cannot');
  check((await api(B, `/night-outs/${N}/join`, 'POST')).status, 409, 'nobody can join a closed night');
  check((await api(H, `/night-outs/${N}/members`, 'POST', { user_id: F.id })).status, 409, 'the host cannot invite into a closed night');
  check((await api(H, `/night-outs/${N}/end`, 'POST')).status, 409, 'a closed night cannot be ended again');
  check((await log_drink(A, 'forgot this one', N)).status, 201, 'a late drink is accepted within 8 hours of closing');
  check((await api(B, `/entries/${entry.A}/reaction`, 'DELETE')).status, 200, 'reactions still work on a closed night');
  check((await api(A, `/entries/${entry.A}/comments`, 'POST', { body: 'good night' })).status, 201, 'and comments');
  await move(N, '17 hours');
  log.push('      (clock: the night started 17 hours ago: the late window is over)');
  view = (await api(A, `/night-outs/${N}`)).body;
  check([view.phase, view.can_log], ['closed', false], '16 hours after the start the late window is over');
  const tooLate = await log_drink(A, 'too late', N);
  check([tooLate.status, tooLate.body.message], [403, 'This night out is closed.'], 'a drink is refused with a clear message');
  check((await log_drink(H, 'host too late', N)).status, 403, 'for the host too');
  check((await api(A, `/entries/${entry.A}`, 'PATCH', drink('A\'s beer', N, { note: 'still editable' }))).status, 200, 'old drinks can still be edited');
  check(await authors(A, N), 'ABHI', 'and the night can still be looked back on');
  await move(N, '1 hour');
  check((await api(A, `/night-outs/${N}/end`, 'POST')).status, 403, 'a guest cannot end the night');
  const ended = await api(H, `/night-outs/${N}/end`, 'POST');
  check([ended.status, typeof ended.body.ended_at], [201, 'string'], 'the host ends it early');
  check((await api(H, `/night-outs/${N}/end`, 'POST')).status, 409, 'ending works once');
  view = (await api(A, `/night-outs/${N}`)).body;
  check([view.phase, view.can_log], ['closed', true], 'ended early: closed at once, late drinks still open');
  await move(N, '10 hours', '9 hours');
  check((await log_drink(A, 'long after', N)).status, 403, 'the late window counts from when the host ended it');
  await snapshot('closed for good', N);

  const [solo] = await db`insert into night_outs (user_id, name, started_at) values (${H.id}, 'Last weekend', now() - interval '5 days') returning id`;
  names.set(solo.id, 'solo');
  check((await log_drink(H, 'added later', solo.id)).status, 201, 'a solo night from 5 days ago still takes a drink (no clock)');
  check((await api(H, `/night-outs/${solo.id}/members`, 'POST', { user_id: A.id })).status, 409, 'but nobody can be invited into it now');
  check((await log_drink(A, 'not mine', solo.id)).status, 403, 'and it stays the host\'s alone');
  const [oldPath] = await db`insert into entries (user_id, custom_drink_name, night_out_id, normalized_drink_name)
    values (${H.id}, 'old code path', ${solo.id}, '') returning night_out_id`;
  check(oldPath.night_out_id, solo.id, 'the write the old API makes (own night, then drink) still works');

  section('13b. Time edge cases');
  const nextYear = new Date(Date.now() + 365 * 86_400_000).toISOString();
  const future = await api(B, '/entries', 'POST', drink('from the future', null, { logged_at: nextYear }));
  check([future.status, future.body.message], [400, 'logged_at must be a time.'], 'a drink dated a year ahead is refused');
  check((await api(B, `/entries/${elsewhere}`, 'PATCH', drink('at home', null, { logged_at: nextYear }))).status, 400, 'and so is moving a drink there');
  check((await api(B, `/entries/${elsewhere}`, 'PATCH', drink('at home', null))).status, 200, 'a time of now still saves');

  /** A night H hosts with B joined; ended unless told otherwise. */
  const nightWithB = async (name, end = true) => {
    const made = await api(H, '/night-outs', 'POST', { name }, true);
    const id = made.body?.id;
    names.set(id, name);
    const steps = [made.status,
      (await api(H, `/night-outs/${id}/members`, 'POST', { user_id: B.id }, true)).status,
      (await api(B, `/night-outs/${id}/join`, 'POST', undefined, true)).status];
    if (end) steps.push((await api(H, `/night-outs/${id}/end`, 'POST', undefined, true)).status);
    assert.deepEqual(steps, steps.map(() => 201), `Setting up night "${name}": ${steps}`);
    return id;
  };
  const tied = await nightWithB('Tie', false);
  const sameMinute = new Date().toISOString();
  const tieFirst = await api(H, '/entries', 'POST', drink('tie 1', tied, { logged_at: sameMinute }));
  const tieSecondSaved = await api(B, '/entries', 'POST', drink('tie 2', tied, { logged_at: sameMinute }));
  assert.deepEqual([tieFirst.status, tieSecondSaved.status], [201, 201], 'Logging the two tied drinks');
  const tieSecond = tieSecondSaved.body.id;
  // created_at decides, not where the row sits: the same row is moved to either side of the other one
  const tieOrders = async () => {
    const orders = [];
    for (let i = 0; i < 3; i++) orders.push((await api(H, `/night-outs/${tied}/entries`)).body.map((e) => e.drink_name).join());
    return orders;
  };
  await db`update entries set created_at = created_at - interval '1 hour' where id = ${tieSecond}`;
  check(await tieOrders(), Array(3).fill('tie 2,tie 1'), 'drinks logged at the same time are ordered by when they were created');
  await db`update entries set created_at = created_at + interval '2 hours' where id = ${tieSecond}`;
  check(await tieOrders(), Array(3).fill('tie 1,tie 2'), 'and the other way round when the creation order is');

  const closed = await nightWithB('Closed');
  const stay = await api(B, `/night-outs/${closed}/leave`, 'POST');
  check([stay.status, stay.body.message], [409, 'This night out is closed.'], 'a member cannot leave a closed night');
  check(await role(B, closed), 'joined', 'so they are still in it');
  check((await log_drink(B, 'late one', closed)).status, 201, 'and can still add a late drink');
  check((await api(F, `/night-outs/${closed}/leave`, 'POST')).status, 404, 'leaving a closed night you are not in is still 404');

  // Delete night first: hold the night as the delete does, start a late drink, then finish the delete.
  let deleted;
  try {
    await db.begin(async (tx) => {
      await tx`select 1 from night_outs where id = ${closed} for update`;
      pending = log_drink(B, 'racing the delete', closed);
      check(await untilBlocked(), true, 'a late drink waits while the night is being deleted');
      await tx`delete from entries where night_out_id = ${closed}`;
      await tx`delete from night_outs where id = ${closed}`;
    });
    deleted = 'deleted';
  } catch (e) {
    deleted = e.message;
  }
  check(deleted, 'deleted', 'the delete finishes without a deadlock');
  const refused = await pending;
  check([refused.status, refused.body.message], [403, 'You are not in this night out.'], 'and the waiting late drink is refused');
  // The same with real concurrent requests, from a guest and from the host.
  for (let round = 1; round <= 5; round++) {
    const night = await nightWithB(`Race ${round}`);
    const who = round % 2 ? B : H;
    const [gone, saved] = await Promise.all([
      api(H, `/night-outs/${night}`, 'DELETE', undefined, true),
      api(who, '/entries', 'POST', drink(`late ${round}`, night), true),
    ]);
    const left = (await db`select count(*)::int as n from entries where night_out_id = ${night}`)[0].n;
    check([gone.status, [201, 403].includes(saved.status), left], [200, true, 0],
      `delete race ${round} (${who.name}'s late drink answered ${saved.status}): no error, and no drink outlives the night`);
  }

  section('14. Deleting a closed night wipes it; deleting accounts keeps others\' drinks');
  const second = (await api(H, '/night-outs', 'POST', { name: 'Saturday' })).body.id;
  names.set(second, 'Saturday');
  await api(H, `/night-outs/${second}/members`, 'POST', { user_id: B.id });
  await api(B, `/night-outs/${second}/join`, 'POST');
  const kept = (await log_drink(B, 'B on Saturday', second)).body.id;
  check((await api(B, `/night-outs/${second}`, 'DELETE')).status, 403, 'a guest cannot delete the night');
  check((await api(H, `/night-outs/${second}`, 'DELETE')).status, 409, 'the host cannot delete a live night');
  check((await db`select count(*)::int as n from entries where id = ${kept}`)[0].n, 1, 'and the refused delete touched nothing');
  check((await api(H, `/night-outs/${second}/end`, 'POST')).status, 201, 'the host ends it');
  check((await api(H, `/night-outs/${second}`, 'DELETE')).status, 200, 'then the host deletes it');
  check((await api(B, `/night-outs/${second}`)).status, 404, 'the night is gone');
  check((await db`select count(*)::int as n from entries where id = ${kept}`)[0].n, 0, 'the guest\'s drink went with it');
  check((await db`select count(*)::int as n from night_out_members where night_out_id = ${second}`)[0].n, 0, 'its member rows are gone');
  const before = (await db`select count(*)::int as n from entries where user_id = ${B.id}`)[0].n;
  check((await api(A, '/me', 'DELETE')).status, 200, 'member A deletes their account');
  check((await db`select count(*)::int as n from night_out_members where user_id = ${A.id}`)[0].n, 0, 'A\'s membership is gone');
  check(await authors(H, N), 'BHI', 'A\'s drinks left the night; the others\' stayed');
  check((await api(H, '/me', 'DELETE')).status, 200, 'the host deletes their account');
  check((await db`select count(*)::int as n from night_outs where id = ${N}`)[0].n, 0, 'the night went with the host');
  check((await db`select count(*)::int as n from entries where user_id = ${B.id}`)[0].n, before, 'every one of B\'s drinks is still there');
  check((await db`select count(*)::int as n from entries where user_id = ${B.id} and night_out_id is not null`)[0].n, 0, 'and none points at a dead night');
  check(await strays(), 0, 'database-wide: no drink sits in a night its author is not in');
} finally {
  for (const u of users) {
    if ((await db`select id from auth.users where id = ${u.id}`).length) await auth(`/admin/users/${u.id}`, null, 'DELETE');
  }
  await db.end();
}
const summary = `${checks - failures.length}/${checks} night out assertions passed`;
if (NIGHT_LOG) {
  writeFileSync(NIGHT_LOG, `# Shared night outs: test log\n\n${summary}. Run ${new Date().toISOString()} against the local stack.\n\n` +
    'People: H hosts. A, B join (not friends with each other). I declines, then joins. R gets removed. ' +
    'X joins and is in a block pair with A. F is a friend of H and A, never invited. O knows nobody.\n\n' +
    'Indented lines are the API writes as sent: who, request, status and result.\n' + log.join('\n') + '\n');
}
console.log(summary);
assert.equal(failures.length, 0, failures.join('\n'));
