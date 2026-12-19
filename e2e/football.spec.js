import { test, expect } from '@playwright/test';
import { dateKeyWAT } from '../src/football-data.js';

function shift(date, days) {
  const [y,m,d] = date.split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10);
}
const today = dateKeyWAT(new Date());
const yesterday = shift(today,-1);
const nowIso = new Date(Date.now() - 30*60*1000).toISOString();
const earlierIso = new Date(Date.now() - 3*60*60*1000).toISOString();
const fixture = (id, home, away, kickoff, status, home_score, away_score, extra={}) => ({
  id, slug: 'match-'+id, url: 'https://sportscore.com/football/match/match-'+id+'/', home, away,
  competition: 'Premier League', kickoff, status, home_score, away_score, ...extra
});
const players = (prefix, n, start=1) => Array.from({length:n}, (_,i) => ({
  starter: i < 11, jersey: String(start+i), athlete: { displayName: prefix+' Player '+(i+1) },
  position: { abbreviation: i===0 ? 'G' : i<5 ? 'CD' : i<8 ? 'CM' : 'F' }
}));
const pub = new Date().toISOString();
const entry = (id, title) => '<entry><yt:videoId>'+id+'</yt:videoId><title>'+title+'</title><published>'+pub+'</published></entry>';
const feed = '<feed>'+entry('noEMB000001','Harbour FC vs Riverside FC | Highlights (blocked)')+entry('badBAD12345','Harbour FC v Riverside FC | Extended Highlights (region)')+entry('abcDEF12345','Harbour FC vs Riverside FC | Extended Highlights')+entry('xyzXYZ98765','Matchday press conference')+'</feed>';

async function mockFeeds(page, { sportDown=false } = {}) {
  const fixtures = new Map([
    [today, [
      fixture(101,'Bravo City','United Athletic',nowIso,'1H',1,0,{minute:42}),
      fixture(102,'Harbour FC','Riverside FC',earlierIso,'finished',2,1)
    ]],
    [yesterday,[fixture(103,'Yesterday Town','Old Bridge',yesterday+'T15:00:00Z','finished',3,2),
      fixture(104,'Lagos Queens Women','Delta Queens Women',yesterday+'T15:00:00Z','finished',2,0,{competition:"Nigeria Women's Football League",country:'Nigeria',home_slug:'lagos-queens-women',away_slug:'delta-queens-women',competition_slug:'nigeria-womens-football-league'})]]
  ]);
  await page.route('https://sportscore.com/**', async route => {
    if (sportDown) return route.fulfill({ status: 503, body: 'down' });
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/fixtures/') {
      const day = url.searchParams.get('date');
      const all = [...fixtures.values()].flat().filter(f => (f.kickoff||'').slice(0,10) === day);
      return route.fulfill({ json: { matches: all } });
    }
    if (url.pathname === '/api/widget/team/') {
      const slug = url.searchParams.get('slug');
      const row = (time, home, away, hs, as) => ({ time, home, away, home_score: String(hs), away_score: String(as), status: 'finished', competition: "Nigeria Women's Football League" });
      const matches = slug === 'lagos-queens-women'
        ? [row('2026-06-10T15:00:00Z','Lagos Queens Women','Sunshine Queens Women',3,1), row('2026-05-01T15:00:00Z','Delta Queens Women','Lagos Queens Women',0,1), row('2026-04-01T15:00:00Z','Edo Queens Women','Lagos Queens Women',2,0)]
        : slug === 'delta-queens-women'
        ? [row('2026-06-12T15:00:00Z','Delta Queens Women','Abia Angels Women',1,1), row('2026-05-01T15:00:00Z','Delta Queens Women','Lagos Queens Women',0,1)]
        : [];
      return route.fulfill({ json: { team: { slug }, squad: [], count: matches.length, matches } });
    }
    if (url.pathname === '/api/widget/standings/') {
      return route.fulfill({ json: { tables: [{ group: '2020/2021', rows: [{ pos: 1, team: 'Old Champions', p: 1, w: 1, d: 0, l: 0, gd: 3, pts: 3 }] }] } });
    }
    if (url.pathname === '/api/widget/match/' && url.searchParams.get('slug') === 'match-104') {
      return route.fulfill({ json: { match: { id:104, home:'Lagos Queens Women', away:'Delta Queens Women', home_ht_score:1, away_ht_score:0,
        incidents:[{ time:16, type:'Goal', side:'home', player:'' }, { time:89, type:'Goal', side:'home', player:'' }], stats:[{ label:'Ball Possession', home:59, away:41, suffix:'%' }] } } });
    }
    if (url.pathname === '/api/widget/match/') {
      return route.fulfill({ json: { match: {
        id:102, slug:'match-102', home:'Harbour FC', away:'Riverside FC', home_ht_score:1, away_ht_score:0,
        incidents:[{ time:23, type:'Goal', player:'Home Player 11', side:'home' }],
        stats:[{ label:'Shots', home:'8', away:'4' }]
      } } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route('https://thenwfl.com/**', route => {
    const url = new URL(route.request().url());
    const post = { id: 1, date: yesterday+'T09:00:00', link: 'https://thenwfl.com/preview/', title: { rendered: 'NWFL Premiership MD2 Previews' },
      content: { rendered: '<p>LAGOS QUEENS VS DELTA QUEENS</p><p>Lagos Queens welcome Delta Queens in one of the big games of Matchday Two this weekend.</p><p>Other news about Bayelsa Queens and Edo Queens.</p>' } };
    return route.fulfill({ json: url.searchParams.get('_fields')?.includes('content') ? [post] : [post] });
  });
  await page.route('https://site.api.espn.com/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/scoreboard')) {
      const d = url.searchParams.get('dates');
      if (d !== today.replace(/-/g,'')) return route.fulfill({ json: { events: [] } });
      return route.fulfill({ json: { events: [{
        id: '555', date: earlierIso,
        status: { type: { state: 'post', completed: true, name: 'STATUS_FULL_TIME' } },
        competitions: [{ altGameNote: 'English Premier League', competitors: [
          { homeAway:'home', score:'2', team:{ id:'1', displayName:'Harbour FC' } },
          { homeAway:'away', score:'1', team:{ id:'2', displayName:'Riverside FC' } }
        ] }]
      }].concat(sportDown ? [{
        id: '556', date: earlierIso,
        status: { type: { state: 'post', completed: true, name: 'STATUS_FULL_TIME' } },
        competitions: [{ altGameNote: 'Spanish LALIGA', competitors: [
          { homeAway:'home', score:'0', team:{ id:'3', displayName:'Espn Only Club' } },
          { homeAway:'away', score:'0', team:{ id:'4', displayName:'Backup Rovers' } }
        ] }]
      }] : []) } });
    }
    if (url.pathname.endsWith('/summary')) {
      return route.fulfill({ json: {
        header: { competitions: [{ competitors: [{ homeAway:'home', team:{ id:'1' } }, { homeAway:'away', team:{ id:'2' } }] }] },
        rosters: [
          { homeAway:'home', team:{ displayName:'Harbour FC' }, formation:'4-3-3', roster: players('Home', 14) },
          { homeAway:'away', team:{ displayName:'Riverside FC' }, formation:'4-4-2', roster: players('Away', 14, 20) }
        ],
        keyEvents: [{ type:{ type:'goal', text:'Goal' }, clock:{ displayValue:"23'" }, team:{ id:'1' }, participants:[{ athlete:{ displayName:'Home Player 11' } }] }],
        boxscore: { teams: [
          { team:{ id:'1' }, statistics:[{ name:'possessionPct', displayValue:'61' }, { name:'totalShots', displayValue:'14' }] },
          { team:{ id:'2' }, statistics:[{ name:'possessionPct', displayValue:'39' }, { name:'totalShots', displayValue:'6' }] }
        ] },
        lastFiveGames: [{ team:{ displayName:'Harbour FC' }, events:[{ gameResult:'W', score:'3-0', opponent:{ displayName:'Somebody' }, gameDate:'2026-12-01T20:00Z' }] }]
      } });
    }
    if (url.pathname.endsWith('/standings')) {
      return route.fulfill({ json: { children: [{ standings: { entries: [
        { team:{ displayName:'Harbour FC' }, stats:[{ name:'rank', value:1 }, { name:'gamesPlayed', value:15 }, { name:'wins', value:11 }, { name:'ties', value:2 }, { name:'losses', value:2 }, { name:'pointDifferential', value:'+20' }, { name:'points', value:35 }] }
      ] } }] } });
    }
    return route.fulfill({ json: {} });
  });
  await page.route('https://sports.core.api.espn.com/**', route => route.fulfill({ status: 404, json: {} }));
  await page.route('https://api.openligadb.de/**', route => route.fulfill({ json: [] }));

  // Rich match-centre sources (SofaScore first, 365Scores second).
  const sofaPlayers = (prefix, start) => Array.from({ length: 14 }, (_, i) => ({
    player: { id: start + i, name: prefix + ' Player ' + (i + 1), shortName: prefix[0] + '. Player' + (i + 1) },
    shirtNumber: i + 1, position: i === 0 ? 'G' : i < 5 ? 'D' : i < 8 ? 'M' : 'F', substitute: i >= 11, captain: i === 3,
    statistics: i < 12 ? { rating: 6.2 + i / 10, minutesPlayed: 90, goals: (prefix === 'Home' && i === 10) ? 1 : 0, expectedGoals: 0.42, onTargetScoringAttempt: 1, totalPass: 30, accuratePass: 26, touches: 44 } : {}
  }));
  const kickTs = Math.floor(Date.parse(earlierIso) / 1000);
  await page.route('https://api.sofascore.com/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path.startsWith('/sport/football/scheduled-events/')) return route.fulfill({ json: { events: [{ id: 9001, customId: 'abC', homeTeam: { id: 1, name: 'Harbour FC' }, awayTeam: { id: 2, name: 'Riverside FC' }, startTimestamp: kickTs, tournament: { name: 'Premier League', uniqueTournament: { id: 17 } }, season: { id: 61 } }] } });
    if (path === '/event/9001/lineups') return route.fulfill({ json: { confirmed: true, home: { formation: '4-3-3', players: sofaPlayers('Home', 100) }, away: { formation: '4-4-2', players: sofaPlayers('Away', 200) } } });
    if (path === '/event/9001/managers') return route.fulfill({ json: { homeManager: { name: 'Harbour Coach' }, awayManager: { name: 'Riverside Coach' } } });
    if (path === '/event/9001/statistics') return route.fulfill({ json: { statistics: [
      { period: 'ALL', groups: [
        { groupName: 'Match overview', statisticsItems: [{ name: 'Ball possession', home: '61%', away: '39%', homeValue: 61, awayValue: 39 }, { name: 'Expected goals', home: '1.85', away: '0.40', homeValue: 1.85, awayValue: 0.4 }, { name: 'Big chances', home: '3', away: '1', homeValue: 3, awayValue: 1 }] },
        { groupName: 'Shots', statisticsItems: [{ name: 'Total shots', home: '14', away: '6', homeValue: 14, awayValue: 6 }, { name: 'Shots on target', home: '6', away: '2', homeValue: 6, awayValue: 2 }, { name: 'Shots off target', home: '5', away: '3', homeValue: 5, awayValue: 3 }, { name: 'Touches in penalty area', home: '25', away: '9', homeValue: 25, awayValue: 9 }] },
        { groupName: 'Passes', statisticsItems: [{ name: 'Passes', home: '512', away: '301', homeValue: 512, awayValue: 301 }] }
      ] },
      { period: '1ST', groups: [{ groupName: 'Match overview', statisticsItems: [{ name: 'Ball possession', home: '58%', away: '42%', homeValue: 58, awayValue: 42 }] }] }
    ] } });
    if (path === '/event/9001/incidents') return route.fulfill({ json: { incidents: [
      { incidentType: 'card', incidentClass: 'yellow', time: 70, isHome: false, player: { name: 'Away Player 3' } },
      { incidentType: 'goal', incidentClass: 'regular', time: 64, isHome: false, player: { name: 'Away Player 10' }, homeScore: 2, awayScore: 1 },
      { incidentType: 'substitution', time: 60, isHome: true, playerIn: { name: 'Home Player 12' }, playerOut: { name: 'Home Player 8' } },
      { incidentType: 'goal', incidentClass: 'regular', time: 50, isHome: true, player: { name: 'Home Player 11' }, assist1: { name: 'Home Player 9' }, homeScore: 2, awayScore: 0 },
      { incidentType: 'period', text: 'HT', homeScore: 1, awayScore: 0 },
      { incidentType: 'goal', incidentClass: 'penalty', time: 23, isHome: true, player: { name: 'Home Player 10' }, homeScore: 1, awayScore: 0 }
    ] } });
    if (path === '/event/abC/h2h/events') return route.fulfill({ json: { events: [
      { status: { type: 'finished' }, startTimestamp: 1735000000, homeTeam: { name: 'Riverside FC' }, awayTeam: { name: 'Harbour FC' }, homeScore: { current: 0 }, awayScore: { current: 2 }, tournament: { name: 'Premier League' } },
      { status: { type: 'finished' }, startTimestamp: 1720000000, homeTeam: { name: 'Harbour FC' }, awayTeam: { name: 'Riverside FC' }, homeScore: { current: 1 }, awayScore: { current: 1 }, tournament: { name: 'Premier League' } }
    ] } });
    if (path === '/unique-tournament/17/season/61/standings/total') return route.fulfill({ json: { standings: [{ name: 'Premier League', rows: [
      { position: 1, team: { id: 1, name: 'Harbour FC' }, matches: 15, wins: 11, draws: 2, losses: 2, scoresFor: 30, scoresAgainst: 10, points: 35 },
      { position: 2, team: { id: 3, name: 'Someone Else' }, matches: 15, wins: 9, draws: 3, losses: 3, scoresFor: 25, scoresAgainst: 15, points: 30 },
      { position: 3, team: { id: 2, name: 'Riverside FC' }, matches: 15, wins: 8, draws: 3, losses: 4, scoresFor: 20, scoresAgainst: 18, points: 27 }
    ] }] } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route('https://webws.365scores.com/**', route => route.fulfill({ json: { games: [] } }));
  await page.route('https://img.sofascore.com/**', route => route.fulfill({ status: 404, body: '' }));
  // YouTube: oEmbed says which clips may be embedded; a stub IFrame API reports error 150 for a blocked clip.
  await page.route('https://www.youtube.com/oembed**', route => {
    const u = decodeURIComponent(route.request().url());
    return route.fulfill(u.includes('noEMB000001') ? { status: 401, body: 'Unauthorized' } : { json: { title: 'ok' } });
  });
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({ contentType: 'text/javascript', body:
    "window.YT={Player:function(el,o){var f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+o.videoId+'?playsinline=1&rel=0';f.setAttribute('data-vid',o.videoId);el.replaceWith(f);this.destroy=function(){f.remove()};if(o.videoId==='badBAD12345')setTimeout(function(){o.events.onError({data:150})},50);}};setTimeout(function(){window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady()},0);" }));
  await page.route('**/yt/**', route => route.fulfill({ contentType: 'application/xml', body: feed }));
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: '<html><body style="background:#000;color:#fff">player</body></html>' }));
  await page.route('https://i.ytimg.com/**', route => route.fulfill({ status: 404, body: '' }));
  await page.route('https://pagead2.googlesyndication.com/**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
}

test.use({ viewport: { width: 390, height: 844 } });

test('scores load grouped by league with a pulsing live minute', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page.locator('.row')).toHaveCount(2);
  await expect(page.locator('.lg-head').first()).toContainText('Premier League');
  await expect(page.locator('.row', { hasText: 'Bravo City' }).locator('.st')).toContainText('42');
  await expect(page.locator('.row', { hasText: 'Bravo City' }).locator('.tick')).toHaveCount(1);
  await expect(page.locator('#liveCount')).toHaveText('1');
  await expect(page.locator('#matchSummary')).toContainText('2 matches');
  // filters and search
  await page.locator('[data-filter="live"]').click();
  await expect(page.locator('.row')).toHaveCount(1);
  await page.locator('[data-filter="all"]').click();
  await page.locator('#matchSearch').fill('harbour');
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row')).toContainText('Riverside FC');
});

test('day strip opens yesterday and cached day shows instantly on return', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page.locator('.row')).toHaveCount(2);
  await page.locator('.day[data-date="'+yesterday+'"]').click();
  await expect(page.locator('.row', { hasText: 'Yesterday Town' })).toHaveCount(1);
  const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('bk3:day:')).length);
  expect(stored).toBeGreaterThan(0);
});

test('favourite star keeps a match in the Favourites tab', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('.row', { hasText: 'Harbour FC' }).locator('.star[data-star]').click();
  await page.locator('[data-tab="favourites"]').click();
  await expect(page.locator('.row:visible')).toHaveCount(1);
  await expect(page.locator('.row:visible')).toContainText('Harbour FC');
});

test('match centre: summary by half, pitch with photos and ratings, grouped stats, player stats, H2H and table', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('.row-link', { hasText: 'Harbour FC' }).click();
  await expect(page.locator('#matchModal')).toBeVisible();
  await expect(page.locator('.sb')).toContainText('Harbour FC');
  // Summary split by half with player names
  await expect(page.locator('.half')).toHaveCount(2);
  await expect(page.locator('.half').first()).toContainText('1st half');
  await expect(page.locator('.half').first()).toContainText('Home Player 10');
  await expect(page.locator('.half').nth(1)).toContainText('Assist: Home Player 9');
  await expect(page.locator('.half').nth(1)).toContainText('Out: Home Player 8');
  await expect(page.locator('.sb small')).toContainText('HT 1 – 0');
  await expect(page.locator('#mcSource')).toContainText('SofaScore');
  // Lineups pitch
  await page.locator('[data-mctab="lineups"]').click();
  await expect(page.locator('.pitch .pp')).toHaveCount(22);
  await expect(page.locator('.pitch .pp .rt').first()).toBeVisible();
  await expect(page.locator('.pitch-label').first()).toContainText('4-3-3');
  await expect(page.locator('.benches')).toContainText('Harbour Coach');
  await expect(page.locator('.benches .b-list li')).toHaveCount(6);
  // Stats groups, shots graphic and halves
  await page.locator('[data-mctab="stats"]').click();
  await expect(page.locator('.st-group h3')).toHaveText(['Top stats', 'Shots', 'Passes']);
  await expect(page.locator('.shots')).toContainText('xG');
  await expect(page.locator('.stat', { hasText: 'Touches in penalty area' })).toContainText('25');
  await page.locator('[data-statp="1ST"]').click();
  await expect(page.locator('.stat', { hasText: 'Ball possession' })).toContainText('58%');
  // Player stats
  await page.locator('[data-mctab="players"]').click();
  await expect(page.locator('.pl-table tbody tr')).toHaveCount(24);
  await expect(page.locator('.pl-table thead')).toContainText('xG');
  await page.locator('[data-pside="away"]').click();
  await expect(page.locator('.pl-table tbody tr')).toHaveCount(12);
  // H2H and standings
  await page.locator('[data-mctab="h2h"]').click();
  await expect(page.locator('.h2h-list li')).toHaveCount(2);
  await expect(page.locator('.h2h-sum')).toContainText('1');
  await page.locator('[data-mctab="table"]').click();
  await expect(page.locator('.league-table tr.mark')).toHaveCount(2);
  await page.locator('#closeMatch').click();
  await expect(page.locator('#matchModal')).toBeHidden();
});

test('match video plays in the app and skips clips that cannot be embedded', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('.row-link', { hasText: 'Harbour FC' }).click();
  await page.locator('[data-mctab="highlights"]').click();
  const frame = page.locator('#mcVideo iframe');
  await expect(frame).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/abcDEF12345\?.*playsinline=1/);
  await expect(page.locator('#mcVideoCap')).toContainText('Extended Highlights');
  await expect(page.locator('#mcContent')).not.toContainText('press conference');
  expect(await page.locator('a[href*="youtube.com/watch"], a[href*="youtu.be"]').count()).toBe(0);
  expect(await page.content()).not.toContain('Open on YouTube');
});

test('highlights tab plays official videos inside the app', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('[data-tab="highlights"]').click();
  await expect(page.locator('#hlGrid .vid')).toHaveCount(2);
  await page.locator('#hlGrid .vid', { hasText: 'Extended Highlights' }).last().click();
  await expect(page.locator('#videoPlayer')).toBeVisible();
  await expect(page.locator('#videoFrame iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/abcDEF12345/);
  await page.locator('#closeVideo').click();
  await expect(page.locator('#videoPlayer')).toBeHidden();
});

test('league table falls back to ESPN when SportScore has none', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('[data-tab="tables"]').click();
  await expect(page.locator('#standingsPanel')).toContainText('Harbour FC');
  await expect(page.locator('#standingsPanel')).toContainText('35');
});

test('ESPN keeps scores working when SportScore is down', async ({ page }) => {
  await mockFeeds(page, { sportDown: true });
  await page.goto('/');
  await expect(page.locator('.row', { hasText: 'Espn Only Club' })).toHaveCount(1);
  await expect(page.locator('.row', { hasText: 'Harbour FC' })).toHaveCount(1);
});

test('footer shows only the company credit, AdSense and SEO tags stay', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/BravoScore/);
  await expect(page.locator('.brand-name')).toContainText('BravoScore');
  const footer = page.locator('footer');
  await expect(footer).toContainText('BravoScore');
  await expect(footer).toContainText('A product of WESTIFAKAY TECHNOLOGIES');
  await expect(footer.locator('a[href^="mailto:"], a[href*="wa.me"], a[href^="tel:"]')).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toMatch(/wa\.me|mailto:|tel:/);
  expect(html).not.toMatch(/BravoKurt/);
  await expect(page.locator('meta[name="google-adsense-account"]')).toHaveAttribute('content', 'ca-pub-6970537642038965');
  await expect(page.locator('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]')).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /onrender\.com/);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('h1')).toHaveCount(1);
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBeTruthy();
  const data = await manifest.json();
  expect(data.name).toBe('BravoScore');
  expect(data.short_name).toBe('BravoScore');
  expect(data.icons.some(icon => icon.src === '/icon-512.png')).toBeTruthy();
});

test('Live tab shows only live games and the Finished chip shows only finished ones', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page.locator('.row')).toHaveCount(2);
  await page.locator('[data-tab="live"]').click();
  await expect(page.locator('#listTitle')).toHaveText('Live matches');
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row')).toContainText('Bravo City');
  await page.locator('[data-filter="finished"]').click();
  await expect(page.locator('#listTitle')).toHaveText('Finished matches');
  await expect(page.locator('.tab.active')).toHaveText('Scores');
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row')).toContainText('Harbour FC');
  await expect(page.locator('.row.is-live')).toHaveCount(0);
  await expect(page.locator('#matchSummary')).toContainText('1 finished match');
  await page.locator('[data-filter="upcoming"]').click();
  await expect(page.locator('#listTitle')).toHaveText('Upcoming matches');
  await expect(page.locator('.empty')).toContainText('No more matches');
});

test('small league: last matches, derived head-to-head and the official NWFL preview instead of empty boxes', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('.day[data-date="'+yesterday+'"]').click();
  await page.locator('.row-link', { hasText: 'Lagos Queens Women' }).click();
  await expect(page.locator('.report')).toContainText('Lagos Queens Women beat Delta Queens Women 2–0');
  await expect(page.locator('.report')).toContainText('16th and 89th minutes');
  await expect(page.locator('.report .art')).toContainText('Lagos Queens welcome Delta Queens');
  await expect(page.locator('[data-mctab="table"]')).toHaveCount(0);
  await expect(page.locator('[data-mctab="players"]')).toHaveCount(0);
  await page.locator('[data-mctab="h2h"]').click();
  await expect(page.locator('.h2h-sec').first()).toContainText('Last matches: Lagos Queens Women');
  await expect(page.locator('.h2h-sec').first().locator('.wdl').first()).toHaveText('W');
  await expect(page.locator('.h2h-sec').nth(2)).toContainText('Head-to-head matches');
  await expect(page.locator('.h2h-sec').nth(2).locator('li')).toHaveCount(1);
  await page.locator('[data-h2hv="away"]').click();
  await expect(page.locator('.h2h-sec').first()).toContainText('Last matches: Delta Queens Women (away)');
});
