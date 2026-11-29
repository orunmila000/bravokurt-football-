import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMatch,getMatchRows,utcDatesForWATDate,dateKeyWAT} from '../src/football-data.js';

test('SportScore names, finished status and genuine 0-0',()=>{
 const m=normalizeMatch({id:42,slug:'alpha-v-beta',home:'Alpha FC',away:'Beta FC',home_score:0,away_score:0,competition:'Test League',kickoff:'2026-11-29T16:00:00Z',status:'finished'});
 assert.equal(m._home,'Alpha FC');assert.equal(m._away,'Beta FC');assert.equal(m._hs,0);assert.equal(m._as,0);assert.equal(m._league,'Test League');assert.equal(m._finished,true);
});
test('OpenLigaDB UTC kickoff and full-time score take precedence',()=>{
 const m=normalizeMatch({matchID:7,matchDateTime:'2026-01-01T18:00:00',matchDateTimeUTC:'2026-01-01T17:00:00Z',team1:{teamName:'North FC',teamIconUrl:'https://example.com/north.png'},team2:{teamName:'South FC'},leagueName:'Sample League',matchIsFinished:true,matchResults:[{resultTypeID:1,resultOrderID:1,pointsTeam1:1,pointsTeam2:0,resultName:'Halbzeit'},{resultTypeID:2,resultOrderID:2,pointsTeam1:2,pointsTeam2:1,resultName:'Endergebnis'}]},'OpenLigaDB');
 assert.equal(m._date,'2026-01-01T17:00:00Z');assert.equal(m._home,'North FC');assert.equal(m._away,'South FC');assert.equal(m._hs,2);assert.equal(m._as,1);assert.equal(m._finished,true);assert.equal(m._homeLogo,'https://example.com/north.png');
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
