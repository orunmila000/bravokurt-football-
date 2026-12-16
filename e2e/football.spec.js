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
const feed = '<feed><entry><yt:videoId>abcDEF12345</yt:videoId><title>Harbour FC vs Riverside FC | Extended Highlights</title><published>'+new Date().toISOString()+'</published></entry>'+
  '<entry><yt:videoId>xyzXYZ98765</yt:videoId><title>Matchday press conference</title><published>'+new Date().toISOString()+'</published></entry></feed>';

async function mockFeeds(page, { sportDown=false } = {}) {
  const fixtures = new Map([
    [today, [
      fixture(101,'Bravo City','United Athletic',nowIso,'1H',1,0,{minute:42}),
      fixture(102,'Harbour FC','Riverside FC',earlierIso,'finished',2,1)
    ]],
    [yesterday,[fixture(103,'Yesterday Town','Old Bridge',yesterday+'T15:00:00Z','finished',3,2)]]
  ]);
  await page.route('https://sportscore.com/**', async route => {
    if (sportDown) return route.fulfill({ status: 503, body: 'down' });
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/fixtures/') {
      const day = url.searchParams.get('date');
      const all = [...fixtures.values()].flat().filter(f => (f.kickoff||'').slice(0,10) === day);
      return route.fulfill({ json: { matches: all } });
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
  await expect(page.locator('.row')).toContainText('Yesterday Town');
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

test('match centre shows lineups on a pitch, stat bars, form and an embedded highlight', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('.row-link', { hasText: 'Harbour FC' }).click();
  await expect(page.locator('#matchModal')).toBeVisible();
  await expect(page.locator('.sb')).toContainText('Harbour FC');
  await expect(page.locator('.sb-score')).toContainText('2');
  await page.locator('[data-mctab="lineups"]').click();
  await expect(page.locator('.pitch')).toBeVisible();
  await expect(page.locator('.pitch .p')).toHaveCount(22);
  await expect(page.locator('#mcContent')).toContainText('4-3-3');
  await expect(page.locator('#mcContent')).toContainText('Substitutes');
  await page.locator('[data-mctab="stats"]').click();
  await expect(page.locator('.stat', { hasText: 'Possession' })).toContainText('61');
  await expect(page.locator('.stat .bars').first()).toBeVisible();
  await page.locator('[data-mctab="h2h"]').click();
  await expect(page.locator('#mcContent')).toContainText('Recent form');
  await page.locator('[data-mctab="highlights"]').click();
  const frame = page.locator('#mcVideo iframe');
  await expect(frame).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/abcDEF12345/);
  await expect(page.locator('#mcContent')).toContainText('Extended Highlights');
  await expect(page.locator('#mcContent')).not.toContainText('press conference');
  await page.locator('#closeMatch').click();
  await expect(page.locator('#matchModal')).toBeHidden();
});

test('highlights tab plays official videos inside the app', async ({ page }) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('[data-tab="highlights"]').click();
  await expect(page.locator('#hlGrid .vid')).toHaveCount(1);
  await page.locator('#hlGrid .vid').first().click();
  await expect(page.locator('#videoPlayer')).toBeVisible();
  await expect(page.locator('#videoFrame iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/abcDEF12345\?.*autoplay=1/);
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
  const footer = page.locator('footer');
  await expect(footer).toContainText('A product of WESTIFAKAY TECHNOLOGIES');
  await expect(footer.locator('a[href^="mailto:"], a[href*="wa.me"], a[href^="tel:"]')).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toMatch(/wa\.me|mailto:|tel:/);
  await expect(page.locator('meta[name="google-adsense-account"]')).toHaveAttribute('content', 'ca-pub-6970537642038965');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /onrender\.com/);
  await expect(page.locator('h1')).toHaveCount(1);
});
