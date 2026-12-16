import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureScore,findSofaEvent,find365Game,halfOfMinute,linesFromFormation,sofaLineupsToDetail,sofaStatisticsToDetail,sofaIncidentsToDetail,sofaH2HToDetail,sofaStandingsToDetail,s365GameToDetail,s365StatsToDetail,s365H2HToDetail,s365StandingsToDetail,mergeDetails,s365Date} from '../src/rich-sources.js';

const match={_home:'Nasarawa Amazons Women',_away:'Heartland Queens Women',_date:'2026-12-16T15:00:00.000Z'};
const kick=Date.parse(match._date)/1000;

test('events are matched by team names and kickoff time',()=>{
 const events=[
  {id:1,homeTeam:{name:'Nasarawa Amazons'},awayTeam:{name:'Heartland Queens'},startTimestamp:kick+86400},
  {id:2,homeTeam:{name:'Nasarawa Amazons'},awayTeam:{name:'Heartland Queens'},startTimestamp:kick},
  {id:3,homeTeam:{name:'Rivers Angels'},awayTeam:{name:'Adamawa Queens'},startTimestamp:kick}
 ];
 assert.equal(findSofaEvent(match,events).id,2);
 assert.equal(fixtureScore(match,'Heartland Queens','Nasarawa Amazons',kick*1000),1);
 assert.equal(find365Game(match,[{id:7,homeCompetitor:{name:'Nasarawa Amazons (W)'},awayCompetitor:{name:'Heartland Queens (W)'},startTime:'2026-12-16T16:00:00+01:00'}]).id,7);
 assert.equal(find365Game(match,[{id:8,homeCompetitor:{name:'Other'},awayCompetitor:{name:'Team'},startTime:'2026-12-16T16:00:00+01:00'}]),null);
 assert.equal(s365Date('2026-12-16'),'16/12/2026');
});
test('halves and formations',()=>{
 assert.equal(halfOfMinute('45',2),1);assert.equal(halfOfMinute('46'),2);assert.equal(halfOfMinute('90+4'),2);assert.equal(halfOfMinute('105'),3);
 const xi=Array.from({length:11},(_,i)=>({n:i+1}));
 assert.deepEqual(linesFromFormation(xi,'4-2-3-1').map(l=>l.length),[1,4,2,3,1]);
 assert.equal(linesFromFormation(xi.slice(0,10),'4-4-2'),null);
});
const sofaPlayers=(prefix,start)=>Array.from({length:14},(_,i)=>({player:{id:start+i,name:prefix+' Player '+(i+1),shortName:prefix[0]+'. P'+(i+1)},shirtNumber:i+1,position:i===0?'G':i<5?'D':i<8?'M':'F',substitute:i>=11,captain:i===4,statistics:i<12?{rating:6+i/10,minutesPlayed:90,goals:i===10?1:0,expectedGoals:0.3,onTargetScoringAttempt:1,shotOffTarget:1,totalPass:30,accuratePass:25,touches:40}:{}}));
test('SofaScore lineups give formation, photos, numbers, ratings and player stats',()=>{
 const d=sofaLineupsToDetail({confirmed:true,home:{formation:'4-3-3',players:sofaPlayers('Home',100)},away:{formation:'4-4-2',players:sofaPlayers('Away',200)}},{homeManager:{name:'Coach Home'},awayManager:{name:'Coach Away'}});
 const h=d.lineups.home;
 assert.equal(h.formation,'4-3-3');assert.equal(h.coach,'Coach Home');assert.equal(h.xi.length,11);assert.equal(h.subs.length,3);
 assert.deepEqual(h.lines.map(l=>l.length),[1,4,3,3]);
 assert.equal(h.xi[0].photo,'https://img.sofascore.com/api/v1/player/100/image');
 assert.equal(h.xi[10].goals,1);assert.equal(h.xi[4].captain,true);assert.equal(h.xi[0].rating,6);
 assert.equal(h.xi[3].shots,2);assert.equal(h.xi[3].xg,0.3);
 assert.ok(d.playerStats.length>=22);
 assert.equal(sofaLineupsToDetail({home:{players:[]},away:{players:[]}}),null);
});
test('SofaScore statistics keep groups and periods',()=>{
 const d=sofaStatisticsToDetail({statistics:[
  {period:'ALL',groups:[{groupName:'Match overview',statisticsItems:[{name:'Ball possession',home:'61%',away:'39%',homeValue:61,awayValue:39},{name:'Expected goals',home:'1.85',away:'0.40',homeValue:1.85,awayValue:0.4}]},{groupName:'Shots',statisticsItems:[{name:'Shots on target',home:'6',away:'2',homeValue:6,awayValue:2}]}]},
  {period:'1ST',groups:[{groupName:'Match overview',statisticsItems:[{name:'Ball possession',home:'55%',away:'45%',homeValue:55,awayValue:45}]}]}
 ]});
 assert.deepEqual(d.statGroups.map(g=>g.name),['Top stats','Shots']);
 assert.equal(d.statGroups[0].items[1].home,1.85);assert.equal(d.statGroups[0].items[0].ht,'61%');
 assert.ok(d.statPeriods['1ST']);
 assert.equal(sofaStatisticsToDetail({statistics:[]}),null);
});
test('SofaScore incidents become a timeline with names, halves and scores',()=>{
 const d=sofaIncidentsToDetail({incidents:[
  {incidentType:'period',text:'FT',homeScore:2,awayScore:1},
  {incidentType:'card',incidentClass:'yellow',time:70,isHome:false,player:{name:'Away Defender'}},
  {incidentType:'substitution',time:60,isHome:true,playerIn:{name:'Fresh Legs'},playerOut:{name:'Tired Legs'}},
  {incidentType:'goal',incidentClass:'regular',time:52,isHome:false,player:{name:'Away Striker'},homeScore:1,awayScore:1},
  {incidentType:'period',text:'HT',homeScore:1,awayScore:0},
  {incidentType:'goal',incidentClass:'penalty',time:45,addedTime:2,isHome:true,player:{name:'Home Captain'},assist1:{name:'Winger'},homeScore:1,awayScore:0}
 ]});
 assert.equal(d.ht,'1 – 0');
 assert.equal(d.events.length,4);
 assert.deepEqual(d.events.map(e=>e.kind),['goal','goal','sub','yellow']);
 assert.equal(d.events[0].half,1);assert.equal(d.events[0].added,2);assert.equal(d.events[0].label,'Penalty');assert.equal(d.events[0].extra,'Winger');assert.equal(d.events[0].score,'1-0');
 assert.equal(d.events[1].side,'away');assert.equal(d.events[1].half,2);
 assert.equal(d.events[2].player,'Fresh Legs');assert.equal(d.events[2].extra,'Tired Legs');
});
test('SofaScore H2H and standings',()=>{
 const h=sofaH2HToDetail({events:[
  {status:{type:'finished'},startTimestamp:1700000000,homeTeam:{name:'A'},awayTeam:{name:'B'},homeScore:{current:2},awayScore:{current:0},tournament:{name:'League'}},
  {status:{type:'notstarted'},startTimestamp:1800000000,homeTeam:{name:'B'},awayTeam:{name:'A'},homeScore:{},awayScore:{}}
 ]});
 assert.equal(h.h2h.length,1);assert.equal(h.h2h[0].score,'2-0');assert.equal(h.h2h[0].league,'League');
 const s=sofaStandingsToDetail({standings:[{name:'NWFL Premiership',rows:[{position:1,team:{id:5,name:'Rivers Angels'},matches:10,wins:8,draws:1,losses:1,scoresFor:20,scoresAgainst:5,points:25}]}]});
 assert.equal(s.table.name,'NWFL Premiership');assert.equal(s.table.rows[0].gd,15);assert.equal(s.table.rows[0].pts,25);
});
const game365={game:{id:99,competitionId:552,hasStandings:true,homeCompetitor:{id:1,name:'Home FC',imageVersion:2,lineups:{formation:'4-4-2',status:1,members:[
  {id:11,status:1,position:{name:'Goalkeeper'},yardFormation:{line:1,fieldSide:50},ranking:7.1,stats:[{name:'Minutes',value:"90'"},{name:'Goalkeeper Saves',value:'4'}]},
  {id:12,status:1,position:{name:'Attacker'},yardFormation:{line:2,fieldSide:70},ranking:8.4,stats:[{name:'Total Shots',value:'4'},{name:'Expected Goals',value:'0.9'},{name:'Passes Completed',value:'20/25 (80%)'}]},
  {id:13,status:1,position:{name:'Attacker'},yardFormation:{line:2,fieldSide:30},ranking:6.5,stats:[]},
  {id:14,status:2,position:{name:'Midfielder'},ranking:6.8,stats:[]},
  {id:15,status:4}
 ]}},awayCompetitor:{id:2,name:'Away FC',lineups:{members:[]}},
 members:[{id:11,name:'Keeper One',jerseyNumber:1,athleteId:501,imageVersion:3},{id:12,name:'Striker Nine',shortName:'Nine',jerseyNumber:9,athleteId:502},{id:13,name:'Forward Ten',jerseyNumber:10},{id:14,name:'Sub Fourteen',jerseyNumber:14},{id:15,name:'Boss Coach'}],
 events:[{competitorId:1,stageId:7,gameTime:30,addedTime:0,playerId:12,extraPlayers:[13],eventType:{name:'Goal',subTypeName:'Field Goal'}},{competitorId:1,stageId:9,gameTime:70,playerId:14,extraPlayers:[13],eventType:{name:'Substitution'}},{competitorId:2,stageId:9,gameTime:80,playerId:99,eventType:{name:'Yellow Card'}}],
 stages:[{id:7,isEnded:true,homeCompetitorScore:1,awayCompetitorScore:0}],venue:{name:'Big Park',attendance:12000},officials:[{name:'Ref Man'}]}};
test('365Scores game: lineups on pitch lines, coach, events, player stats',()=>{
 const d=s365GameToDetail(game365);
 const h=d.lineups.home;
 assert.equal(h.formation,'4-4-2');assert.equal(h.coach,'Boss Coach');
 assert.deepEqual(h.lines.map(l=>l.map(p=>p.number)),[[1],[10,9]]);
 assert.match(h.xi[0].photo,/Athletes\/501$/);
 const nine=h.xi.find(p=>p.number===9);
 assert.equal(nine.goals,1);assert.equal(nine.rating,8.4);assert.equal(nine.xg,0.9);assert.equal(nine.passes,25);assert.equal(nine.passesOk,20);
 assert.equal(h.xi.find(p=>p.number===10).subOut,'70');assert.equal(h.subs[0].subIn,'70');
 assert.equal(d.lineups.away,null);
 assert.deepEqual(d.events.map(e=>[e.kind,e.half,e.side]),[['goal',1,'home'],['sub',2,'home'],['yellow',2,'away']]);
 assert.equal(d.events[0].extra,'Forward Ten');
 assert.equal(d.ht,'1 – 0');assert.equal(d.venue,'Big Park');assert.equal(d.referee,'Ref Man');
 assert.ok(d.playerStats.length>=3);
});
test('365Scores stats, H2H and standings',()=>{
 const s=s365StatsToDetail({statistics:[
  {name:'Possession',categoryName:null,value:'60%',competitorId:1},{name:'Expected Goals',categoryName:'Shots',value:'1.2',competitorId:1},
  {name:'Possession',categoryName:null,value:'40%',competitorId:2},{name:'Expected Goals',categoryName:'Shots',value:'0.4',competitorId:2}]},1);
 assert.deepEqual(s.statGroups.map(g=>g.name),['Top stats','Shots']);
 assert.equal(s.statGroups[1].items[0].home,1.2);assert.equal(s.statGroups[0].items[0].ht,'60%');
 const h=s365H2HToDetail({game:{h2hGames:[{startTime:'2025-05-01T18:00:00+01:00',homeCompetitor:{name:'Home FC',score:2},awayCompetitor:{name:'Away FC',score:2},competitionDisplayName:'League'},{startTime:'2027-01-01T18:00:00+01:00',homeCompetitor:{name:'Away FC',score:-1},awayCompetitor:{name:'Home FC',score:-1}}]}});
 assert.equal(h.h2h.length,1);assert.equal(h.h2h[0].score,'2-2');
 const t=s365StandingsToDetail({standings:[{displayName:'League',rows:[{position:1,competitor:{id:1,name:'Home FC'},gamePlayed:5,gamesWon:4,gamesEven:1,gamesLost:0,for:10,against:2,points:13,groupNum:1},{position:1,competitor:{id:7,name:'Other'},gamePlayed:5,gamesWon:1,gamesEven:1,gamesLost:3,for:3,against:8,points:4,groupNum:2}]}]},[1,2]);
 assert.equal(t.table.rows.length,1);assert.equal(t.table.rows[0].gd,8);
});
test('mergeDetails picks the best source per section and keeps honest gaps',()=>{
 const sofa={source:'SofaScore',lineups:{home:{xi:[],subs:[]},away:null},events:[]};
 const s365=s365GameToDetail(game365);
 const espn={source:'ESPN',stats:[{label:'Shots',home:5,away:3}],form:[{team:'Home FC',results:[]}],events:[{minute:'12',kind:'goal',side:'home',player:'X'}]};
 const m=mergeDetails([sofa,s365,espn,null]);
 assert.equal(m.lineups.home.formation,'4-4-2');
 assert.equal(m.events[0].player,'Striker Nine');
 assert.equal(m.statGroups[0].name,'Match stats');
 assert.equal(m.table,null);
 assert.match(m.source,/365Scores/);
 assert.equal(mergeDetails([null,null]),null);
});
