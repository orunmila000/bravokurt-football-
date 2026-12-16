// Rich match-centre sources: SofaScore and 365Scores public JSON (both send CORS "*").
// Every parser returns the shared "detail" shape used by the match centre; every field is optional
// and the app only shows what a source really published.
import { teamsSimilar, safeISODate } from './football-data.js';

const arr=v=>Array.isArray(v)?v:[];
const num=v=>{if(v===null||v===undefined)return null;const n=parseFloat(String(v).replace(',','.').replace('%',''));return Number.isFinite(n)?n:null};
const str=v=>v===null||v===undefined?'':String(v);

// ---------------------------------------------------------------------------
// Matching a list match to a provider event (team names + kickoff within 3 hours)
// ---------------------------------------------------------------------------
export function fixtureScore(match,home,away,kickoffMs){
 const k=Date.parse(match?._date);
 if(!Number.isNaN(k)&&Number.isFinite(kickoffMs)&&Math.abs(k-kickoffMs)>3*3600e3)return 0;
 const h=teamsSimilar(match._home,home),a=teamsSimilar(match._away,away);
 if(h&&a)return 2;
 // Some providers list home/away the other way round for neutral venues.
 if(teamsSimilar(match._home,away)&&teamsSimilar(match._away,home))return 1;
 return 0;
}
function bestBy(list,scoreFn){
 let best=null,bs=0;
 for(const x of list){const s=scoreFn(x);if(s>bs){bs=s;best=x}}
 return best;
}
export function findSofaEvent(match,events){
 return bestBy(arr(events),e=>fixtureScore(match,e?.homeTeam?.name||e?.homeTeam?.shortName,e?.awayTeam?.name||e?.awayTeam?.shortName,Number(e?.startTimestamp)*1000));
}
export function find365Game(match,games){
 return bestBy(arr(games),g=>fixtureScore(match,g?.homeCompetitor?.name,g?.awayCompetitor?.name,Date.parse(g?.startTime)));
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
export function halfOfMinute(minute,added){
 const m=num(String(minute??'').split('+')[0]);
 if(m===null)return 1;
 if(m<=45)return 1;
 if(m<=90)return 2;
 if(m<=120)return 3;
 return 4;
}
// Splits a formation like "4-2-3-1" into pitch lines (goalkeeper first) from an ordered starting XI.
export function linesFromFormation(xi,formation){
 const parts=String(formation||'').split('-').map(Number).filter(n=>n>0);
 const total=parts.reduce((a,b)=>a+b,0);
 if(!parts.length||total+1!==xi.length)return null;
 const out=[xi.slice(0,1)];let i=1;
 for(const n of parts){out.push(xi.slice(i,i+n));i+=n}
 return out;
}
const STAT_GROUP_NAMES={'match overview':'Top stats','top':'Top stats','shots':'Shots','attack':'Attack','passes':'Passes','duels':'Duels','defending':'Defence','defense':'Defence','goalkeeping':'Goalkeeping','discipline':'Discipline'};
function groupName(n){const k=String(n||'').toLowerCase();return STAT_GROUP_NAMES[k]||(n?String(n):'Top stats')}

// ---------------------------------------------------------------------------
// SofaScore
// ---------------------------------------------------------------------------
export const SOFA_API='https://api.sofascore.com/api/v1';
export const sofaPlayerImage=id=>'https://img.sofascore.com/api/v1/player/'+encodeURIComponent(id)+'/image';
export const sofaTeamImage=id=>'https://img.sofascore.com/api/v1/team/'+encodeURIComponent(id)+'/image';

function sofaPlayer(p){
 const s=p?.statistics||{};
 const shots=[s.onTargetScoringAttempt,s.shotOffTarget,s.blockedScoringAttempt,s.hitWoodwork].map(num).filter(x=>x!==null);
 return {
  id:p?.player?.id,name:p?.player?.name||p?.player?.shortName,short:p?.player?.shortName,
  number:p?.shirtNumber??p?.jerseyNumber??p?.player?.jerseyNumber,pos:p?.position||p?.player?.position,
  photo:p?.player?.id?sofaPlayerImage(p.player.id):undefined,captain:!!p?.captain,
  rating:num(s.rating),min:num(s.minutesPlayed),goals:num(s.goals)||0,assists:num(s.goalAssist)||0,
  shots:shots.length?shots.reduce((a,b)=>a+b,0):null,shotsOn:num(s.onTargetScoringAttempt),xg:num(s.expectedGoals),xa:num(s.expectedAssists),
  passes:num(s.totalPass),passesOk:num(s.accuratePass),touches:num(s.touches),tackles:num(s.totalTackle),saves:num(s.saves)
 };
}
export function sofaLineupsToDetail(json,managers){
 const team=(side)=>{
  const t=json?.[side];if(!t||!arr(t.players).length)return null;
  const players=t.players.map(sofaPlayer);
  const xi=players.filter((p,i)=>!t.players[i].substitute),subs=players.filter((p,i)=>t.players[i].substitute);
  if(!xi.length)return null;
  const coach=managers?.[side+'Manager']?.name;
  return {formation:t.formation||null,coach:coach||null,xi,subs,lines:linesFromFormation(xi,t.formation),confirmed:json?.confirmed!==false};
 };
 const home=team('home'),away=team('away');
 if(!home&&!away)return null;
 const playerStats=[];
 for(const [side,t] of [['home',home],['away',away]])if(t)for(const p of [...t.xi,...t.subs])if(p.rating!==null||p.min)playerStats.push({side,...p});
 return {source:'SofaScore',lineups:{home,away},playerStats};
}
export function sofaStatisticsToDetail(json){
 const periods={};
 for(const per of arr(json?.statistics)){
  const groups=arr(per.groups).map(g=>({name:groupName(g.groupName),items:arr(g.statisticsItems).map(it=>({label:it.name,ht:str(it.home),at:str(it.away),home:num(it.homeValue??it.home)??0,away:num(it.awayValue??it.away)??0}))})).filter(g=>g.items.length);
  if(groups.length)periods[per.period||'ALL']=groups;
 }
 const all=periods.ALL||Object.values(periods)[0];
 if(!all)return null;
 return {source:'SofaScore',statGroups:all,statPeriods:periods};
}
const SOFA_CARD={yellow:'yellow',red:'red',yellowRed:'red'};
export function sofaIncidentsToDetail(json){
 const list=arr(json?.incidents).slice().reverse();
 const events=[];
 let ht=null;
 for(const i of list){
  const side=i.isHome===true?'home':i.isHome===false?'away':null;
  const minute=str(i.time),added=i.addedTime&&i.addedTime!==999?Number(i.addedTime):0;
  const base={minute,added,half:halfOfMinute(i.time),side};
  const name=x=>x?.name||x?.shortName||undefined;
  if(i.incidentType==='period'){if(i.text==='HT'&&i.homeScore!==undefined)ht=i.homeScore+' – '+i.awayScore;continue}
  if(i.incidentType==='goal')events.push({...base,kind:i.incidentClass==='ownGoal'?'own-goal':'goal',label:i.incidentClass==='penalty'?'Penalty':i.incidentClass==='ownGoal'?'Own goal':'Goal',player:name(i.player)||i.playerName,extra:name(i.assist1),score:i.homeScore!==undefined?i.homeScore+'-'+i.awayScore:undefined});
  else if(i.incidentType==='card')events.push({...base,kind:SOFA_CARD[i.incidentClass]||'yellow',label:i.incidentClass==='yellowRed'?'Second yellow':i.incidentClass==='red'?'Red card':'Yellow card',player:name(i.player)||i.playerName,extra:i.reason||undefined});
  else if(i.incidentType==='substitution')events.push({...base,kind:'sub',label:'Substitution',player:name(i.playerIn),extra:name(i.playerOut)});
  else if(i.incidentType==='varDecision')events.push({...base,kind:'var',label:'VAR',player:name(i.player),extra:i.incidentClass?String(i.incidentClass).replace(/([A-Z])/g,' $1').toLowerCase():undefined});
  else if(i.incidentType==='inGamePenalty'&&/miss|saved/i.test(str(i.incidentClass)))events.push({...base,kind:'pen-miss',label:'Penalty missed',player:name(i.player)});
 }
 if(!events.length&&!ht)return null;
 return {source:'SofaScore',events,ht};
}
export function sofaH2HToDetail(json){
 const games=arr(json?.events).filter(e=>e?.status?.type==='finished').sort((a,b)=>b.startTimestamp-a.startTimestamp).slice(0,10)
  .map(e=>({date:safeISODate(e.startTimestamp),home:e.homeTeam?.name,away:e.awayTeam?.name,score:str(e.homeScore?.current??e.homeScore?.display)+'-'+str(e.awayScore?.current??e.awayScore?.display),league:e.tournament?.name}));
 return games.length?{source:'SofaScore',h2h:games}:null;
}
export function sofaStandingsToDetail(json){
 const groups=arr(json?.standings);
 if(!groups.length)return null;
 const g=groups[0];
 const rows=arr(g.rows).map(r=>({pos:r.position,team:r.team?.name,id:String(r.team?.id??''),logo:r.team?.id?sofaTeamImage(r.team.id):undefined,p:r.matches,w:r.wins,d:r.draws,l:r.losses,gd:(num(r.scoresFor)??0)-(num(r.scoresAgainst)??0),pts:r.points}));
 return rows.length?{source:'SofaScore',table:{name:g.name||g.tournament?.name||'',rows,groups:groups.length>1?groups.map(x=>x.name):undefined}}:null;
}

// ---------------------------------------------------------------------------
// 365Scores
// ---------------------------------------------------------------------------
export const S365_API='https://webws.365scores.com/web';
export const S365_QUERY='appTypeId=5&langId=1&timezoneName=Africa/Lagos&userCountryId=-1';
export const s365PlayerImage=(athleteId,v)=>'https://imagecache.365scores.com/image/upload/f_webp,w_80,h_80,c_limit,q_auto:eco,dpr_2,d_Athletes:default.png,r_max,c_thumb,g_face,z_0.65/v'+(v||1)+'/Athletes/'+encodeURIComponent(athleteId);
export const s365TeamImage=(id,v)=>'https://imagecache.365scores.com/image/upload/f_webp,w_48,h_48,c_limit,q_auto:eco,dpr_2,d_Competitors:default1.png/v'+(v||1)+'/Competitors/'+encodeURIComponent(id);
export function s365Date(isoDate){const [y,m,d]=String(isoDate).split('-');return d+'/'+m+'/'+y}
const S365_STAGE_HALF={7:1,9:2,10:3,11:3,12:4,13:4};
function s365Kind(t){
 const n=String(t?.name||'').toLowerCase(),sub=String(t?.subTypeName||'').toLowerCase();
 if(n==='goal')return /own/.test(sub)?'own-goal':'goal';
 if(/missed penalty|penalty miss/.test(n))return 'pen-miss';
 if(/second yellow|red/.test(n))return 'red';
 if(/yellow/.test(n))return 'yellow';
 if(/substitution/.test(n))return 'sub';
 if(/var/.test(n))return 'var';
 return null;
}
const statVal=(stats,name)=>{const s=arr(stats).find(x=>x.name===name);return s?s.value:undefined};
export function s365GameToDetail(json){
 const g=json?.game;if(!g)return null;
 const homeId=g.homeCompetitor?.id,awayId=g.awayCompetitor?.id;
 const members=new Map(arr(g.members).map(m=>[m.id,m]));
 const pname=id=>members.get(id)?.name;
 const events=[];const perPlayer=new Map();
 const bump=(id,k,v=1)=>{if(id===undefined||id===null)return;const o=perPlayer.get(id)||{};o[k]=(o[k]||0)+v;perPlayer.set(id,o)};
 for(const e of arr(g.events)){
  const kind=s365Kind(e.eventType);if(!kind)continue;
  const side=e.competitorId===homeId?'home':e.competitorId===awayId?'away':null;
  const minute=str(Math.floor(num(e.gameTime)??0)),added=num(e.addedTime)||0;
  const half=S365_STAGE_HALF[e.stageId]||halfOfMinute(minute);
  const extraId=arr(e.extraPlayers)[0];
  events.push({minute,added,half,side,kind,label:e.eventType?.subTypeName&&e.eventType.subTypeName!=='Field Goal'?e.eventType.subTypeName:e.eventType?.name,player:pname(e.playerId),extra:pname(extraId)});
  if(kind==='goal')bump(e.playerId,'goals'),bump(extraId,'assists');
  if(kind==='yellow')bump(e.playerId,'yellow');
  if(kind==='red')bump(e.playerId,'red');
  if(kind==='sub'){const o=perPlayer.get(e.playerId)||{};o.subIn=minute;perPlayer.set(e.playerId,o);const p=perPlayer.get(extraId)||{};p.subOut=minute;perPlayer.set(extraId,p)}
 }
 const playerStats=[];
 const team=(c,side)=>{
  const lu=c?.lineups;const list=arr(lu?.members);
  if(!list.length)return null;
  const toP=lm=>{const m=members.get(lm.id)||{};const ev=perPlayer.get(lm.id)||{};const s=lm.stats;
   const passes=String(statVal(s,'Passes Completed')||'').match(/(\d+)\/(\d+)/);
   return {id:lm.id,aid:m.athleteId,name:m.name,short:m.shortName,number:m.jerseyNumber,pos:lm.position?.name||lm.formation?.shortName,photo:m.athleteId?s365PlayerImage(m.athleteId,m.imageVersion):undefined,
    rating:num(lm.ranking),min:num(statVal(s,'Minutes')),goals:ev.goals||num(statVal(s,'Goals'))||0,assists:ev.assists||num(statVal(s,'Assists'))||0,yellow:ev.yellow||0,red:ev.red||0,
    subIn:ev.subIn,subOut:ev.subOut,shots:num(statVal(s,'Total Shots')),xg:num(statVal(s,'Expected Goals')),xa:num(statVal(s,'Expected Assists')),
    passes:passes?Number(passes[2]):null,passesOk:passes?Number(passes[1]):null,touches:num(statVal(s,'Touches')),saves:num(statVal(s,'Goalkeeper Saves')),
    _line:lm.yardFormation?.line,_side:lm.yardFormation?.fieldSide}};
  const xi=list.filter(m=>m.status===1).map(toP),subs=list.filter(m=>m.status===2).map(toP);
  const coachM=list.find(m=>m.status===4);
  if(!xi.length&&!subs.length)return null;
  let lines=null;
  if(xi.length&&xi.every(p=>p._line!==undefined)){
   const by=new Map();for(const p of xi){if(!by.has(p._line))by.set(p._line,[]);by.get(p._line).push(p)}
   lines=[...by.keys()].sort((a,b)=>a-b).map(k=>by.get(k).sort((a,b)=>(a._side??50)-(b._side??50)));
  }
  for(const p of [...xi,...subs])if(p.rating!==null||p.min)playerStats.push({side,...p});
  return {formation:lu.formation||null,coach:coachM?members.get(coachM.id)?.name||null:null,xi,subs,lines,confirmed:!(lu.status===2||/not|predict|probable|expected/i.test(String(lu.status??''))||/not|predict|probable|expected/i.test(String(g.lineupsStatusText??'')))};
 };
 const home=team(g.homeCompetitor,'home'),away=team(g.awayCompetitor,'away');
 const htStage=arr(g.stages).find(s=>s.id===7&&s.isEnded);
 return {source:'365Scores',events,lineups:(home||away)?{home,away}:null,playerStats,
  venue:g.venue?.name,capacity:g.venue?.capacity||undefined,attendance:g.attendance||g.venue?.attendance||undefined,
  stage:g.stageName||(String(g.competitionDisplayName||'').includes(' - ')?String(g.competitionDisplayName).split(' - ').pop():undefined),referee:arr(g.officials).map(o=>o.name).filter(Boolean)[0],
  ht:htStage?htStage.homeCompetitorScore+' – '+htStage.awayCompetitorScore:undefined,
  ids:{competition:g.competitionId,home:homeId,away:awayId,stage:g.stageNum},hasStandings:!!g.hasStandings,
  logos:{home:homeId?s365TeamImage(homeId,g.homeCompetitor?.imageVersion):undefined,away:awayId?s365TeamImage(awayId,g.awayCompetitor?.imageVersion):undefined}};
}
const S365_GROUP={null:'Top stats',undefined:'Top stats','':'Top stats',Shots:'Shots',Passes:'Passes',Defense:'Defence',Duels:'Duels',Discipline:'Discipline',Attack:'Attack'};
export function s365StatsToDetail(json,homeId){
 const stats=arr(json?.statistics);
 if(!stats.length)return null;
 const awayStats=new Map(),homeStats=[];
 for(const s of stats){if(String(s.competitorId)===String(homeId))homeStats.push(s);else awayStats.set(s.name,s)}
 const groups=new Map();
 for(const h of homeStats){
  const a=awayStats.get(h.name);if(!a)continue;
  const gname=S365_GROUP[h.categoryName]||h.categoryName||'Top stats';
  if(!groups.has(gname))groups.set(gname,[]);
  groups.get(gname).push({label:h.name,ht:str(h.value),at:str(a.value),home:num(h.value)??0,away:num(a.value)??0});
 }
 const order=['Top stats','Shots','Attack','Passes','Duels','Defence','Discipline'];
 const statGroups=[...groups.entries()].sort((x,y)=>(order.indexOf(x[0])+99)%99-(order.indexOf(y[0])+99)%99).map(([name,items])=>({name,items}));
 return statGroups.length?{source:'365Scores',statGroups}:null;
}
export function s365H2HToDetail(json){
 const games=arr(json?.game?.h2hGames).filter(g=>num(g.homeCompetitor?.score)>=0).slice(0,10)
  .map(g=>({date:safeISODate(g.startTime),home:g.homeCompetitor?.name,away:g.awayCompetitor?.name,score:num(g.homeCompetitor.score)+'-'+num(g.awayCompetitor?.score),league:g.competitionDisplayName}));
 return games.length?{source:'365Scores',h2h:games}:null;
}
export function s365StandingsToDetail(json,teamIds=[]){
 const tables=arr(json?.standings);
 if(!tables.length)return null;
 // Group stages come as several tables in "rows" with groupNum; keep the group that holds the teams.
 const t=tables[0];
 let rows=arr(t.rows);
 const groupNums=[...new Set(rows.map(r=>r.groupNum).filter(x=>x!==undefined))];
 if(groupNums.length>1){const hit=rows.find(r=>teamIds.map(String).includes(String(r.competitor?.id)));if(hit)rows=rows.filter(r=>r.groupNum===hit.groupNum)}
 const out=rows.map(r=>({pos:r.position,team:r.competitor?.name,id:String(r.competitor?.id??''),logo:r.competitor?.id?s365TeamImage(r.competitor.id,r.competitor.imageVersion):undefined,p:r.gamePlayed,w:r.gamesWon,d:r.gamesEven,l:r.gamesLost,gd:(num(r.for)??0)-(num(r.against)??0),pts:num(r.points),form:arr(r.recentForm)}));
 return out.length?{source:'365Scores',table:{name:t.displayName||'',rows:out}}:null;
}

// ---------------------------------------------------------------------------
// Combining sources: first source (in priority order) that really has a section wins it.
// ---------------------------------------------------------------------------
const hasXI=t=>t&&arr(t.xi).length>0;
export function mergeDetails(list){
 const ds=arr(list).filter(Boolean);
 if(!ds.length)return null;
 const pick=f=>{for(const d of ds){const v=f(d);if(v!==undefined&&v!==null&&v!==''&&!(Array.isArray(v)&&!v.length))return v}return undefined};
 const used=new Set();
 const pickSrc=(f)=>{for(const d of ds){const v=f(d);if(v!==undefined&&v!==null&&v!==''&&!(Array.isArray(v)&&!v.length)){if(d.source)used.add(d.source);return v}}return undefined};
 const lineTeam=side=>pickSrc(d=>hasXI(d.lineups?.[side])?d.lineups[side]:undefined)||pick(d=>d.lineups?.[side]&&arr(d.lineups[side].subs).length?d.lineups[side]:undefined)||null;
 const home=lineTeam('home'),away=lineTeam('away');
 let statGroups=pickSrc(d=>d.statGroups);
 if(!statGroups){const flat=pickSrc(d=>d.stats);if(flat)statGroups=[{name:'Match stats',items:flat.map(s=>({label:s.label,home:Number(s.home)||0,away:Number(s.away)||0,ht:str(s.home)+str(s.suffix||''),at:str(s.away)+str(s.suffix||'')}))}]}
 const events=pickSrc(d=>arr(d.events).length?d.events.map(e=>({...e,half:e.half||halfOfMinute(e.minute)})):undefined)||[];
 return {
  source:[...used].join(' + ')||ds.map(d=>d.source).filter(Boolean).join(' + '),
  events,
  lineups:(home||away)?{home,away}:null,
  statGroups:statGroups||[],
  statPeriods:pick(d=>d.statPeriods),
  stats:pick(d=>d.stats)||[],
  playerStats:pickSrc(d=>d.playerStats)||[],
  h2h:pickSrc(d=>d.h2h)||[],
  form:pickSrc(d=>d.form)||[],
  table:pickSrc(d=>d.table&&arr(d.table.rows).length?d.table:undefined)||null,
  venue:pick(d=>d.venue),capacity:pick(d=>d.capacity),stage:pick(d=>d.stage),ids:pick(d=>d.ids),referee:pick(d=>d.referee),attendance:pick(d=>d.attendance),ht:pick(d=>d.ht),
  logos:pick(d=>d.logos),teamIds:pick(d=>d.teamIds)
 };
}
