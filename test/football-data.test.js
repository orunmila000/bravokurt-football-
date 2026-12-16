import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMatch,getMatchRows,utcDatesForWATDate,dateKeyWAT,slugFromSportScoreUrl,espnEventToMatch,matchKey,espnStandingsRows} from '../src/football-data.js';

test('SportScore names, finished status and genuine 0-0',()=>{
 const m=normalizeMatch({id:42,slug:'alpha-v-beta',home:'Alpha FC',away:'Beta FC',home_score:0,away_score:0,competition:'Test League',kickoff:'2026-11-29T16:00:00Z',status:'finished'});
 assert.equal(m._home,'Alpha FC');assert.equal(m._away,'Beta FC');assert.equal(m._hs,0);assert.equal(m._as,0);assert.equal(m._league,'Test League');assert.equal(m._finished,true);
});
test('OpenLigaDB UTC kickoff and full-time score take precedence',()=>{
 const m=normalizeMatch({matchID:7,matchDateTime:'2026-01-01T18:00:00',matchDateTimeUTC:'2026-01-01T17:00:00Z',team1:{teamName:'North FC',teamIconUrl:'https://example.com/north.png'},team2:{teamName:'South FC'},leagueName:'Sample League',matchIsFinished:true,matchResults:[{resultTypeID:1,resultOrderID:1,pointsTeam1:1,pointsTeam2:0,resultName:'Halbzeit'},{resultTypeID:2,resultOrderID:2,pointsTeam1:2,pointsTeam2:1,resultName:'Endergebnis'}]},'OpenLigaDB');
 assert.equal(m._date,'2026-01-01T17:00:00.000Z');assert.equal(m._home,'North FC');assert.equal(m._away,'South FC');assert.equal(m._hs,2);assert.equal(m._as,1);assert.equal(m._finished,true);assert.equal(m._homeLogo,'https://example.com/north.png');
});
test('handles supported API response envelopes',()=>{
 const row={id:1};assert.deepEqual(getMatchRows({matches:[row]}),[row]);assert.deepEqual(getMatchRows({fixtures:[row]}),[row]);assert.deepEqual(getMatchRows({data:{matches:[row]}}),[row]);assert.deepEqual(getMatchRows([row]),[row]);assert.deepEqual(getMatchRows({error:'offline'}),[]);
});
test('WAT date maps to both overlapping UTC calendar days',()=>{
 assert.deepEqual(utcDatesForWATDate('2026-01-01'),['2025-12-31','2026-01-01']);assert.deepEqual(utcDatesForWATDate('2026-11-29'),['2026-11-28','2026-11-29']);
});
test('UTC timestamps are assigned to the correct Nigerian date',()=>{
 assert.equal(dateKeyWAT('2025-12-31T23:30:00Z'),'2026-01-01');assert.equal(dateKeyWAT('2026-01-01T22:30:00Z'),'2026-01-01');
});
test('live and half-time states are recognized; upcoming is not live',()=>{
 assert.equal(normalizeMatch({status:'1H'})._live,true);assert.equal(normalizeMatch({status:'HT'})._halfTime,true);assert.equal(normalizeMatch({status:'finished'})._finished,true);assert.equal(normalizeMatch({status:'upcoming'})._live,false);
});

test('SportScore list rows derive the detail slug from the url and read live_minute',()=>{
 const m=normalizeMatch({home:'Richards Bay',away:'Orlando Pirates',status:'live',status_text:'2nd half',live_minute:'88',time:'2026-12-16T13:30:00+00:00',url:'/football/match/richards-bay-vs-orlando-pirates/l7oqdehgp30kr51/'});
 assert.equal(m._slug,'richards-bay-vs-orlando-pirates');assert.equal(m._minute,'88');assert.equal(m._live,true);assert.equal(m._rawStatus,'2nd half');
 assert.equal(slugFromSportScoreUrl(undefined),undefined);
});
test('postponed matches are not live, finished or upcoming',()=>{
 const m=normalizeMatch({home:'A',away:'B',status:'upcoming',status_text:'Postponed'});
 assert.equal(m._postponed,true);assert.equal(m._live,false);
 const ht=normalizeMatch({home:'A',away:'B',status:'live',status_text:'Half time'});
 assert.equal(ht._halfTime,true);assert.equal(ht._live,true);
});
test('ESPN events map to live, finished and scheduled matches',()=>{
 const ev=(state,name,description,hs,as)=>({id:'1',date:'2026-12-16T14:30Z',status:{displayClock:"45'+4'",type:{state,name,description}},competitions:[{altGameNote:'Saudi Pro League, Regular Season',competitors:[{homeAway:'home',score:hs,team:{displayName:'Al Fateh'}},{homeAway:'away',score:as,team:{displayName:'Al Kholood'}}]}]});
 const live=espnEventToMatch(ev('in','STATUS_FIRST_HALF','First Half','1','0'));
 assert.equal(live._source,'ESPN');assert.equal(live._live,true);assert.equal(live._home,'Al Fateh');assert.equal(live._hs,'1');assert.equal(live._league,'Saudi Pro League');assert.equal(live._minute,'45+4');assert.equal(live._id,'espn-1');
 const ft=espnEventToMatch(ev('post','STATUS_FULL_TIME','Full Time','2','2'));
 assert.equal(ft._finished,true);assert.equal(ft._live,false);
 const pre=espnEventToMatch(ev('pre','STATUS_SCHEDULED','Scheduled','0','0'));
 assert.equal(pre._live,false);assert.equal(pre._finished,false);assert.equal(pre._hs??null,null);
});
test('team names from different providers match for de-duplication',()=>{
 assert.equal(matchKey({_home:'Arsenal FC',_away:'Chelsea'}),'arsenal|chelsea');
 assert.equal(matchKey({_home:'Atlético Madrid',_away:'Sevilla FC'}),matchKey({_home:'Atletico Madrid',_away:'Sevilla'}));
});
test('ESPN standings rows are normalized and sorted by rank',()=>{
 const rows=espnStandingsRows({children:[{standings:{entries:[
  {team:{displayName:'B',logos:[{href:'b.png'}]},stats:[{name:'rank',displayValue:'2'},{name:'points',displayValue:'10'}]},
  {team:{displayName:'A'},stats:[{name:'rank',displayValue:'1'},{name:'points',displayValue:'12'}]}]}}]});
 assert.deepEqual(rows.map(r=>r.team.name),['A','B']);assert.equal(rows[1].team.logo,'b.png');assert.equal(rows[0].points,'12');
});
