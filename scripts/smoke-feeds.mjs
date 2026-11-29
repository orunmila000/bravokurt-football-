import { getMatchRows } from '../src/football-data.js';

const timeout = AbortSignal.timeout(15000);
async function json(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: timeout });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
}

const utcToday = new Date().toISOString().slice(0, 10);
const checks = [
  ['SportScore daily fixtures', async () => {
    const payload = await json(`https://sportscore.com/api/v1/fixtures/?sport=football&date=${utcToday}&limit=100`);
    const rows = getMatchRows(payload);
    if (!Array.isArray(rows)) throw new Error('Daily fixtures response is not a match array');
    return rows.length;
  }],
  ['SportScore live/recent matches', async () => {
    const payload = await json('https://sportscore.com/api/widget/matches/?sport=football&limit=10');
    if (!Array.isArray(payload?.matches)) throw new Error('Live/recent response does not contain a matches array');
    if (payload.matches.length) {
      const sample = payload.matches[0];
      const home = sample.home ?? sample.home_team ?? sample.homeTeam;
      const away = sample.away ?? sample.away_team ?? sample.awayTeam;
      if (!home || !away || sample.status === undefined) throw new Error('Match sample is missing team or status fields');
    }
    return payload.matches.length;
  }],
  ['OpenLigaDB league catalogue', async () => {
    const payload = await json(`https://api.openligadb.de/getavailableleagues/${new Date().getUTCFullYear()}`);
    if (!Array.isArray(payload)) throw new Error('League catalogue response is not an array');
    return payload.length;
  }]
];

let failed = 0;
for (const [name, check] of checks) {
  try {
    const count = await check();
    console.log(`PASS ${name}: ${count} records returned`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}
if (failed) {
  console.error(`${failed} public data feed check(s) failed`);
  process.exitCode = 1;
} else {
  console.log('All public football data feed checks passed.');
}
