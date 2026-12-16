import { test, expect } from '@playwright/test';
import { dateKeyWAT, utcDatesForWATDate } from '../src/football-data.js';

function shift(date, days) {
  const [y,m,d] = date.split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10);
}
const today = dateKeyWAT(new Date());
const yesterday = shift(today,-1);
const tomorrow = shift(today,1);
const fixture = (id, home, away, date, status, home_score, away_score, extra={}) => ({
  id, slug: `match-${id}`, home, away, competition: 'Premier League',
  kickoff: `${date}T12:00:00Z`, status, home_score, away_score, ...extra
});

async function mockFeeds(page) {
  const fixtures = new Map([
    [today, [
      fixture(101,'Bravo City','United Athletic',today,'1H',1,0,{minute:42}),
      fixture(102,'Harbour FC','Riverside FC',today,'finished',2,1)
    ]],
    [yesterday,[fixture(103,'Yesterday Town','Old Bridge',yesterday,'finished',3,2)]],
    [tomorrow,[fixture(104,'Tomorrow FC','Future United',tomorrow,'upcoming',null,null)]]
  ]);

  await page.route('https://sportscore.com/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/fixtures/') {
      const day = url.searchParams.get('date');
      return route.fulfill({json:{matches:fixtures.get(day)||[]}});
    }
    if (url.pathname === '/api/widget/match/') {
      return route.fulfill({json:{match:{
        id:102,slug:'match-102',home:'Harbour FC',away:'Riverside FC',
        competition:'Premier League',kickoff:`${today}T12:00:00Z`,
        status:'finished',home_score:2,away_score:1,
        events:[{minute:23,type:'goal',player_name:'Sample Striker',team:'Harbour FC'}],
        lineups:{home:{players:[{number:9,name:'Sample Striker',position:'Forward'}]},away:{players:[{number:1,name:'Sample Keeper',position:'Goalkeeper'}]}},
        statistics:[{name:'Shots',home:8,away:4}]
      }}});
    }
    if (url.pathname.includes('/standings/')) return route.fulfill({json:{standings:[]}});
    if (url.pathname.includes('/topscorers/')) return route.fulfill({json:{topscorers:[]}});
    return route.fulfill({json:{matches:[]}});
  });

  // ESPN is a supplementary source; keep browser tests deterministic and offline from it.
  await page.route('https://site.api.espn.com/**', route => route.fulfill({json:{events:[],children:[]}}));
  await page.route('https://sports.core.api.espn.com/**', route => route.fulfill({status:404,json:{}}));

  await page.route('https://api.openligadb.de/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/getavailableleagues/')) {
      return route.fulfill({json:[{sport:{sportName:'Football'},leagueName:'Premier League',leagueShortcut:'pl'}]});
    }
    if (url.pathname === '/getmatchdata/pl/2025') {
      return route.fulfill({json:[{
        matchID:205,matchDateTime:'2026-01-01T17:00:00',
        matchDateTimeUTC:'2026-01-01T16:00:00Z',
        team1:{teamName:'Archive Athletic'},team2:{teamName:'Archive United'},
        leagueName:'Premier League',matchIsFinished:true,
        matchResults:[{resultTypeID:2,resultOrderID:2,pointsTeam1:1,pointsTeam2:0,resultName:'Endergebnis'}]
      }]});
    }
    return route.fulfill({json:[]});
  });
}

test('today scores, filters and match centre work with verified-shaped feeds', async ({page}) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(2);
  await expect(page.locator('#liveCount')).toContainText('1 LIVE');
  await expect(page.locator('.match-card').filter({hasText:'Bravo City'})).toContainText('1 – 0');
  await expect(page.locator('.match-card').filter({hasText:'Harbour FC'})).toContainText('2 – 1');

  await page.locator('[data-filter="live"]').click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Bravo City');

  await page.locator('[data-filter="finished"]').click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await page.locator('.match-card').click();
  await expect(page.locator('#matchModal')).toBeVisible();
  await expect(page.locator('#matchDetail')).toContainText('Sample Striker');
  await expect(page.locator('#matchDetail')).toContainText('Shots');
  await page.locator('#closeMatch').click();
  await expect(page.locator('#matchModal')).toBeHidden();
});

test('exact historical date uses OpenLigaDB UTC time and WAT date selection', async ({page}) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('#dateInput').fill('2026-01-01');
  await expect(page.locator('#todayLabel')).toContainText('1 January 2026');
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Archive Athletic');
  await expect(page.locator('.match-card')).toContainText('1 – 0');
});

test('yesterday and tomorrow shortcuts load their own fixtures', async ({page}) => {
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('[data-date-offset="-1"]').click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Yesterday Town');
  await page.locator('[data-date-offset="1"]').click();
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Tomorrow FC');
});

test('mobile navigation opens and WAT clock renders', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await mockFeeds(page);
  await page.goto('/');
  await page.locator('#menuBtn').click();
  await expect(page.locator('.desktop-nav')).toHaveClass(/nav-open/);
  await expect(page.locator('#watClock')).toContainText('WAT');
});

test('real SportScore list rows expose match centre, live minute and postponed labels', async ({page}) => {
  await mockFeeds(page);
  await page.route('https://sportscore.com/api/v1/fixtures/**', route => {
    const day = new URL(route.request().url()).searchParams.get('date');
    if (day !== today) return route.fulfill({json:{matches:[]}});
    return route.fulfill({json:{matches:[
      {home:'Richards Bay',away:'Orlando Pirates',home_score:'0',away_score:'1',status:'live',status_text:'2nd half',live_minute:'88',time:today+'T13:30:00+00:00',competition:'South Africa Premier Soccer League',url:'/football/match/richards-bay-vs-orlando-pirates/l7oqdehgp30kr51/'},
      {home:'Delayed Town',away:'Waiting FC',home_score:null,away_score:null,status:'upcoming',status_text:'Postponed',live_minute:null,time:today+'T18:00:00+00:00',competition:'Test League',url:'/football/match/delayed-town-vs-waiting-fc/abc123/'}
    ]}});
  });
  let requestedSlug = '';
  await page.route('https://sportscore.com/api/widget/match/**', route => {
    requestedSlug = new URL(route.request().url()).searchParams.get('slug') || '';
    return route.fulfill({json:{match:{home:'Richards Bay',away:'Orlando Pirates',home_score:'0',away_score:'1',status:'live',status_text:'2nd half',live_minute:'88',time:today+'T13:30:00+00:00',competition:'South Africa Premier Soccer League',venue:'Richards Bay Stadium',incidents:[{time:51,type:'Goal',side:'away',player:'Sample Scorer'}],lineups:{home_xi:[{name:'Home Keeper',number:1,position:'G'}],away_xi:[]},stats:[]}}});
  });
  await page.goto('/');
  const live = page.locator('.match-card').filter({hasText:'Richards Bay'});
  await expect(live).toContainText('2H · 88′');
  await expect(page.locator('#liveCount')).toContainText('1 LIVE');
  await expect(page.locator('.match-card').filter({hasText:'Delayed Town'})).toContainText('PPD');
  await expect(page.locator('.match-card:disabled')).toHaveCount(0);
  await live.click();
  await expect(page.locator('#matchDetail')).toContainText('Sample Scorer');
  await expect(page.locator('#matchDetail')).toContainText('Home Keeper');
  await expect(page.locator('#matchDetail')).toContainText('Richards Bay Stadium');
  expect(requestedSlug).toBe('richards-bay-vs-orlando-pirates');
});

test('team search filters the match list', async ({page}) => {
  await mockFeeds(page);
  await page.goto('/');
  await expect(page.locator('.match-card')).toHaveCount(2);
  await page.locator('#matchSearch').fill('harbour');
  await expect(page.locator('.match-card')).toHaveCount(1);
  await expect(page.locator('.match-card')).toContainText('Harbour FC');
});
