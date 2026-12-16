import test from 'node:test';
import assert from 'node:assert/strict';
import { sideOf, ssTeamToHistory, historyBefore, resultFor, h2hFromHistory, sameClub, ssStandingsToTable, s365CupRounds, s365SquadsToInfo, nwflPostsToArticles, autoReport, formOf, s365RecentToHistory } from '../src/extra-sources.js';

const ss = { matches: [
  { time:'2026-12-16T15:00:00+00:00', status:'live', home:'Nasarawa Amazons Women', away:'Heartland Queens Women', home_score:'0', away_score:'0', competition:'NWFL' },
  { time:'2026-06-24T15:00:00+00:00', status:'finished', home:'Sunshine Queens Women', away:'Nasarawa Amazons Women', home_score:'1', away_score:'2', competition:'NWFL' },
  { time:'2025-02-19T15:00:00+00:00', status:'finished', home:'Nasarawa Amazons Women', away:'Heartland Queens Women', home_score:'2', away_score:'0', competition:'NWFL' }
]};

test('SportScore team widget becomes a finished-only history with W/D/L', () => {
  const h = historyBefore(ssTeamToHistory(ss), '2026-12-16T15:00:00Z');
  assert.equal(h.length, 2);
  assert.equal(resultFor(h[0], 'Nasarawa Amazons Women'), 'W');
  assert.deepEqual(formOf(h, 'Nasarawa Amazons Women'), ['W','W']);
});

test('head-to-head from history ignores clubs that only share words like Queens', () => {
  assert.equal(sameClub('Sunshine Queens Women', 'Heartland Queens Women'), false);
  assert.equal(sameClub('Manchester City', 'Manchester United'), false);
  assert.equal(sideOf('Atromitos Athinon', 'Atromitos Athens', 'AEK Athens'), 'home');
  assert.equal(sideOf('AEK Athens', 'Atromitos Athens', 'AEK Athens'), 'away');
  assert.equal(sameClub('Al Mokawloon Al Arab', 'El Mokawloon El Arab'), true);
  const h2h = h2hFromHistory([ssTeamToHistory(ss)], 'Nasarawa Amazons Women', 'Heartland Queens Women');
  assert.equal(h2h.length, 1);
  assert.equal(h2h[0].score, '2-0');
});

test('stale SportScore tables are rejected, current ones kept', () => {
  const rows = [1,2,3,4].map(i => ({ pos:i, team:'T'+i, p:1, w:1, d:0, l:0, gd:1, pts:3 }));
  assert.equal(ssStandingsToTable({ tables:[{ group:'2020/2021', rows }] }, new Date('2026-12-16')), null);
  assert.equal(ssStandingsToTable({ competition:'L', tables:[{ group:'2026/2027', rows }] }, new Date('2026-12-16')).rows.length, 4);
});

test('365Scores recent games, squads and cup rounds', () => {
  const hist = s365RecentToHistory({ recentGames:[{ startTime:'2026-11-19T18:00:00+00:00', statusGroup:4, competitionDisplayName:'Cup', homeCompetitor:{ id:1, name:'A', score:1, isWinner:true }, awayCompetitor:{ id:2, name:'B', score:1 } }] });
  assert.equal(resultFor(hist[0], 'A'), 'W');
  const sq = s365SquadsToInfo({ squads:[{ athletes:[{ id:7, age:26, height:193, nationalityId:27, formationPosition:{ name:'Centre Forward' } }] }], countries:[{ id:27, name:'Norway' }] });
  assert.deepEqual(sq[7], { age:26, height:193, birthdate:undefined, pos:'Centre Forward', nation:'Norway' });
  const cup = s365CupRounds({ games:[
    { stageNum:5, stageName:'4th Round', startTime:'2026-10-28T20:00:00+00:00', statusGroup:4, homeCompetitor:{ id:1, name:'A', score:3 }, awayCompetitor:{ id:2, name:'B', score:0 } },
    { stageNum:6, stageName:'Quarter Finals', startTime:'2026-12-16T20:30:00+00:00', statusGroup:2, homeCompetitor:{ id:3, name:'C', score:-1 }, awayCompetitor:{ id:4, name:'D', score:-1 } }
  ] });
  assert.equal(cup[0].name, 'Quarter Finals');
  assert.equal(cup[0].games[0].hs, null);
  assert.equal(cup[1].games[0].hs, 3);
});

test('NWFL articles: only posts about both clubs, with the fixture paragraphs', () => {
  const posts = [
    { date:'2026-12-14T22:00:00', link:'x', title:{ rendered:'MD2 Previews' }, content:{ rendered:'<p>NASARAWA AMAZONS VS HEARTLAND QUEENS</p><p>Nasarawa Amazons welcome Heartland Queens this weekend in a big game.</p>' } },
    { date:'2026-12-14T22:00:00', link:'y', title:{ rendered:'Other' }, content:{ rendered:'<p>Bayelsa Queens and Edo Queens met in a long paragraph here.</p>' } }
  ];
  const a = nwflPostsToArticles(posts, 'Nasarawa Amazons Women', 'Heartland Queens Women', '2026-12-16T15:00:00Z');
  assert.equal(a.length, 1);
  assert.equal(a[0].kind, 'Preview');
  assert.match(a[0].paras.join(' '), /welcome Heartland Queens/);
});

test('auto report uses only published facts', () => {
  const t = autoReport({ _home:'A', _away:'B', _hs:2, _as:0, _finished:true }, { ht:'1 – 0', events:[{ kind:'goal', side:'home', minute:'16' }, { kind:'goal', side:'home', minute:'89' }, { kind:'red', side:'away', minute:'22', player:'Z' }] });
  assert.match(t, /A beat B 2–0/);
  assert.match(t, /16th and 89th minutes/);
  assert.match(t, /22nd minute/);
});
