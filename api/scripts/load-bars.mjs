// Fills the bars table from OpenStreetMap: 50 states + DC, one Overpass
// request per state, each saved to api/.bars-cache/ so a rerun resumes.
// Run:     npm run bars:load            (local database only)
//          npm run bars:load -- --hosted [--force] [--retries <n>]
// Refresh: delete api/.bars-cache/ and rerun.
// Data: © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
// Restaurants are kept only when named like a bar (Labyrinth and SJBG are
// tagged as restaurants in OSM). Missing city/address tags stay null.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';

const states =
  'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(
    ' ',
  );
const words =
  'bar|pub|tavern|saloon|lounge|taproom|brewery|brewing|beer garden|cantina|izakaya';
const barName = new RegExp(`\\b(${words})\\b`, 'i');
// Search aliases by OSM id, so they survive every refresh.
const aliasesById = { 'node/3634866122': ['SJBG'] };

const args = process.argv.slice(2);
const retriesAt = args.indexOf('--retries');
const retries = retriesAt < 0 ? 10 : Number(args[retriesAt + 1]);
if (!(retries >= 1)) throw new Error('--retries takes a number, 1 or more');

const url = new URL(process.env.DATABASE_URL);
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) &&
  !args.includes('--hosted')
) {
  throw new Error(`Refusing to write to ${url.hostname} without --hosted`);
}

const cache = new URL('../.bars-cache/', import.meta.url);
await mkdir(cache, { recursive: true });
const readState = async (state) => {
  try {
    return JSON.parse(await readFile(new URL(`US-${state}.json`, cache)));
  } catch {
    return null;
  }
};

async function fetchState(state) {
  const query = `[out:json][timeout:300];area["ISO3166-2"="US-${state}"]["admin_level"="4"]->.a;(
  nwr["amenity"~"^(bar|pub|nightclub|biergarten)$"](area.a);
  nwr["amenity"="restaurant"]["name"~"${words}",i](area.a);
);out center tags;`;
  for (let attempt = 1, wait = 30_000; ; attempt++, wait *= 2) {
    let problem;
    try {
      const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'User-Agent': 'Nomikai-bar-snapshot/1.0' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(330_000),
      });
      if (response.ok) {
        const text = await response.text();
        const source = JSON.parse(text);
        // Overpass can return HTTP 200 with a timeout and incomplete elements.
        if (!source.remark && Array.isArray(source.elements)) {
          const file = new URL(`US-${state}.json`, cache);
          await writeFile(`${file.pathname}.tmp`, text);
          await rename(`${file.pathname}.tmp`, file);
          return source.elements.length;
        }
        problem = source.remark || 'invalid response';
      } else {
        problem = `HTTP ${response.status}`;
      }
    } catch (error) {
      // No network at all: retrying every state for half an hour helps nobody.
      const code = error.cause?.code;
      if (
        ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH'].includes(code)
      ) {
        throw new Error(`Cannot reach Overpass (${code})`);
      }
      problem = error.name === 'SyntaxError' ? 'cut-off response' : error.name;
    }
    console.log(`  US-${state} attempt ${attempt}/${retries}: ${problem}`);
    if (attempt >= retries) return null;
    await delay(Math.min(wait, 300_000));
  }
}

let failedInARow = 0;
for (const state of states) {
  if (await readState(state)) continue;
  let count = null;
  try {
    count = await fetchState(state);
  } catch (error) {
    console.error(error.message);
    break;
  }
  if (count === null) {
    if (++failedInARow === 3) {
      console.error('Three states in a row failed; stopping the fetch.');
      break;
    }
    continue;
  }
  failedInARow = 0;
  console.log(`Fetched US-${state}: ${count} elements`);
  await delay(10_000);
}

const bars = new Map();
const perState = {};
const missing = [];
for (const state of states) {
  const source = await readState(state);
  if (!source) {
    missing.push(state);
    continue;
  }
  perState[state] = 0;
  for (const { type, id, lat, lon, center, tags = {} } of source.elements) {
    const name = tags.name?.trim();
    if (!name) continue;
    if (
      !['bar', 'pub', 'nightclub', 'biergarten'].includes(tags.amenity) &&
      !(tags.amenity === 'restaurant' && barName.test(name))
    )
      continue;
    // nodes carry lat/lon; ways and relations get a centre from `out center`
    const bar = {
      id: `${type}/${id}`,
      name,
      city: tags['addr:city']?.trim() || null,
      state,
      address:
        [tags['addr:housenumber'], tags['addr:street']]
          .filter(Boolean)
          .join(' ') || null,
      lat: lat ?? center?.lat,
      lon: lon ?? center?.lon,
      aliases: aliasesById[`${type}/${id}`] ?? [],
    };
    // a bar on a state line is in both areas; the first state keeps it
    if (bar.lat == null || bar.lon == null || bars.has(bar.id)) continue;
    bars.set(bar.id, bar);
    perState[state]++;
  }
}
if (missing.length) {
  console.error(
    `Not loaded, the database is untouched. Missing ${missing.length} states: ${missing.join(' ')}. Rerun to resume.`,
  );
  process.exit(1);
}
const empty = states.filter((state) => !perState[state]);
if (empty.length) {
  console.error(
    `Not loaded: no bars for ${empty.join(' ')}. Delete those cache files and rerun.`,
  );
  process.exit(1);
}

const rows = [...bars.values()];
console.log(`Loading ${rows.length} bars into ${url.hostname}`);
const db = postgres(process.env.DATABASE_URL, { prepare: false });
try {
  const [{ count }] = await db`select count(*)::int from bars`;
  if (rows.length < count * 0.9 && !args.includes('--force')) {
    throw new Error(
      `Refusing: ${rows.length} new rows against ${count} loaded. Pass --force if that is right.`,
    );
  }
  // One transaction: readers see the old rows until commit.
  await db.begin(async (tx) => {
    await tx`delete from bars`;
    for (let i = 0; i < rows.length; i += 1000) {
      await tx`insert into bars ${tx(rows.slice(i, i + 1000))}`;
    }
  });
  const [{ orphans }] = await db`select count(*)::int as orphans
    from bar_menus m left join bars b on b.id = m.bar_id where b.id is null`;
  console.log(states.map((state) => `${state} ${perState[state]}`).join(', '));
  console.log(
    `Loaded ${rows.length} bars. bar_menus rows with no bar: ${orphans}`,
  );
} finally {
  await db.end();
}
