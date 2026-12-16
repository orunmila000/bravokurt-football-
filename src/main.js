import './style.css';
import { normalizeMatch as normalize, getMatchRows, utcDatesForWATDate, espnEventToMatch, matchKey, espnStandingsRows } from './football-data.js';

const SPORT='https://sportscore.com/api/widget';
const OPEN='https://api.openligadb.de';
const state={date:new Date(),filter:'all',query:'',matches:[],selected:null,refreshing:false,lastRefresh:0,hasLoaded:false,loadedDate:null,requestId:0};
const MATCH_CACHE_KEY='bravokurt-football:matches:v2';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateKey=d=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(d)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const fmt=(d,o={weekday:'long',day:'numeric',month:'long',year:'numeric'})=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',...o}).format(new Date(d));
const time=d=>fmt(d,{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
const arr=v=>Array.isArray(v)?v:[];
const first=(...v)=>v.find(x=>x!==undefined&&x!==null&&x!=='');
async function getJSON(url){const r=await fetch(url,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}
async function getCachedJSON(url,ttl=30*60*1000){
 const key='bravokurt-football:api-cache:'+url;
 try{
  const cached=JSON.parse(localStorage.getItem(key)||'null');
  if(cached&&Date.now()-cached.savedAt<ttl)return cached.data;
 }catch(e){console.warn('API cache read failed',e)}
 const data=await getJSON(url);
 try{localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),data}))}catch(e){console.warn('API cache write failed',e)}
 return data;
}
function getSportMatches(data){return getMatchRows(data).map(m=>normalize(m,'SportScore'));}
async function loadLive(){try{
 const data=await getJSON(SPORT+'/matches/?sport=football&limit=50');
 return getSportMatches(data).filter(m=>m._live);
}catch(e){console.warn('Live feed unavailable',e);return null}}

async function loadSportDate(date){
 // The daily fixtures endpoint is the correct source for exact historical and future matchdays.
 // WAT runs from 23:00 UTC on the previous date through 22:59 UTC on the selected date.
 const dayKeys=utcDatesForWATDate(date);
 const ttl=dateKey(new Date())===date?60000:(new Date(date+'T12:00:00Z')<new Date(Date.now()-7*86400000)?24*60*60*1000:5*60*1000);
 const responses=await Promise.allSettled(dayKeys.map(dayKey=>getCachedJSON('https://sportscore.com/api/v1/fixtures/?sport=football&date='+dayKey+'&limit=500',ttl)));
 const successful=responses.filter(r=>r.status==='fulfilled');
 if(!successful.length)throw new Error('SportScore daily fixtures endpoint failed for both UTC dates');
 const rows=successful.flatMap(r=>getSportMatches(r.value));
 const unique=new Map();
 for(const match of rows){
  if(!match._date||dateKey(match._date)!==date)continue;
  const key=[match._home,match._away,match._league,dateKey(match._date)].map(v=>String(v||'').trim().toLowerCase()).join('|');
  if(!unique.has(key)||match._source==='SportScore')unique.set(key,match);
 }
 return [...unique.values()];
}
async function loadOpenDate(date){
 const year=new Date(date+'T12:00:00Z').getUTCFullYear();
 const season=new Date(date+'T12:00:00Z').getUTCMonth()<6?year-1:year;
 const catalog=await getCachedJSON(OPEN+'/getavailableleagues/'+season,6*60*60*1000);
 const leagues=arr(catalog).filter(l=>/football|fußball|soccer/i.test(String(l.sport?.sportName||'')));
 const selected=leagues.filter(l=>/premier|bundesliga|la liga|serie a|ligue 1|champions league|europa league|eredivisie|primeira|mls|afcon|world cup|fa cup|copa|ligue|super league/i.test(l.leagueName||''));
 const unique=[...new Map(selected.filter(l=>l.leagueShortcut).map(l=>[l.leagueShortcut,l])).values()].slice(0,24);
 if(!unique.length)return [];
 const groups=[];let failures=0;
 for(let i=0;i<unique.length;i+=6){
  const batch=await Promise.all(unique.slice(i,i+6).map(async l=>{
   try{return await getCachedJSON(OPEN+'/getmatchdata/'+encodeURIComponent(l.leagueShortcut)+'/'+season, date<dateKey(new Date(Date.now()-7*86400000))?7*24*60*60*1000:30*60*1000)}
   catch(e){failures++;console.warn('OpenLigaDB league unavailable',l.leagueShortcut,e);return []}
  }));
  groups.push(...batch);
 }
 if(failures===unique.length)throw new Error('OpenLigaDB archive requests all failed');
 return groups.flat().filter(m=>m&&typeof m==='object'&&(m.matchDateTimeUTC||m.matchDateTime)).map(m=>normalize(m,'OpenLigaDB')).filter(m=>m._date&&dateKey(m._date)===date);
}

const ESPN='https://site.api.espn.com/apis/site/v2/sports/soccer/all';
// ESPN dates are US Eastern calendar days, so request the day before through the day after and filter by WAT date.
function shiftDay(date,n){const [y,m,d]=date.split('-').map(Number);return new Date(Date.UTC(y,m-1,d+n,12)).toISOString().slice(0,10)}
async function loadEspnDate(date){
 const today=dateKey(new Date());
 const ttl=date===today?60000:(date<today?6*60*60*1000:30*60*1000);
 const days=[shiftDay(date,-1),date,shiftDay(date,1)].map(d=>d.replace(/-/g,''));
 const responses=await Promise.allSettled(days.map(d=>getCachedJSON(ESPN+'/scoreboard?dates='+d+'&limit=1000',ttl)));
 const ok=responses.filter(r=>r.status==='fulfilled');
 if(!ok.length)throw new Error('ESPN scoreboard unavailable');
 const seen=new Set(),rows=[];
 for(const r of ok)for(const e of arr(r.value?.events)){
  if(!e||!e.id||seen.has(e.id))continue;seen.add(e.id);
  const m=espnEventToMatch(e);
  if(m._home&&m._away&&m._date&&dateKey(m._date)===date)rows.push(m);
 }
 return rows;
}

function minuteLabel(value){
 if(value===undefined||value===null||value==='')return '';
 if(typeof value==='object')return String(first(value.display,value.minute,value.elapsed,value.time,''));
 const s=String(value).trim();
 if(/^\d{1,3}$/.test(s))return s+'′';
 return s.replace(/minutes?/i,'′').replace(/mins?/i,'′');
}
function status(m){
 const s=String(m._rawStatus||'').toLowerCase();
 if(m._halfTime||/half.?time|halftime|\bht\b|break/.test(s))return 'HT';
 if(/penalty.shootout|penalties|\bpens\b|\bpen\b/.test(s))return 'PEN';
 if(/extra.?time.*(first|1st|half)|\bet1\b/.test(s))return 'ET 1H';
 if(/extra.?time.*(second|2nd|2)|\bet2\b/.test(s))return 'ET 2H';
 if(/extra.?time/.test(s))return 'ET';
 if(m._postponed)return /cancel/.test(s)?'CANC':'PPD';
 if(m._finished)return /penalt/.test(s)?'FT (P)':/extra/.test(s)?'AET':'FT';
 if(m._live){
  if(/2nd[ _-]?half|second[ _-]?half|\b2h\b/.test(s))return '2H';
  if(/1st[ _-]?half|first[ _-]?half|\b1h\b/.test(s))return '1H';
  return 'LIVE';
 }
 if(m._date&&new Date(m._date)>Date.now())return time(m._date);
 if(m._delayed)return 'Delayed';
 if(m._date&&new Date(m._date)<=Date.now())return '—';
 return 'TBC';
}
function score(m){if(m._postponed)return 'vs';if(m._hs!==undefined&&m._hs!==null&&m._as!==undefined&&m._as!==null)return esc(m._hs)+' – '+esc(m._as);return '— : —'}
function crest(src,name){return src?'<img class="team-crest" src="'+esc(src)+'" alt="" loading="lazy" onerror="this.outerHTML=\'<span class=&quot;team-badge&quot;>'+esc(String(name||'FC').slice(0,2).toUpperCase())+'</span>\'">':'<span class="team-badge">'+esc(String(name||'FC').slice(0,2).toUpperCase())+'</span>'}
function statusClass(m){return m._postponed?'postponed':m._live?'live':m._finished?'finished':m._date&&new Date(m._date)>Date.now()?'upcoming':'unconfirmed'}
function relativeDateLabel(d){
 const target=new Date(dateKey(d)+'T12:00:00Z'),now=new Date(dateKey(new Date())+'T12:00:00Z');
 const diff=Math.round((target-now)/86400000);
 if(diff===0)return 'TODAY'; if(diff===-1)return 'YESTERDAY'; if(diff===1)return 'TOMORROW';
 if(diff<=-7&&diff>-14)return 'LAST WEEK'; if(diff>=7&&diff<14)return 'NEXT WEEK';
 return diff<0?'PAST RESULTS':'UPCOMING FIXTURES';
}
function dateUI(){
 $('#todayLabel').textContent=fmt(state.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 $('#dateInput').value=dateKey(state.date);
 $('#dateContext').textContent=relativeDateLabel(state.date);
 document.querySelectorAll('[data-date-offset]').forEach(b=>b.classList.toggle('active',Number(b.dataset.dateOffset)===Math.round((new Date(dateKey(state.date)+'T12:00:00Z')-new Date(dateKey(new Date())+'T12:00:00Z'))/86400000)));
}
function visibleMatches(){
 let list=[...state.matches];
 const q=state.query.trim().toLowerCase();
 if(q)list=list.filter(m=>[m._home,m._away,m._league].some(v=>String(v||'').toLowerCase().includes(q)));
 if(state.filter==='live')list=list.filter(m=>m._live);
 if(state.filter==='finished')list=list.filter(m=>m._finished);
 if(state.filter==='upcoming')list=list.filter(m=>!m._live&&!m._finished&&m._date&&new Date(m._date)>Date.now());
 return list.sort((a,b)=>{
  const rank=m=>m._live?0:!m._finished&&m._date&&new Date(m._date)>Date.now()?1:m._finished?2:3;
  return rank(a)-rank(b)||new Date(a._date||0)-new Date(b._date||0);
 });
}
function render(){
 dateUI();
 const rows=visibleMatches(),liveCount=state.matches.filter(m=>m._live).length,finishedCount=state.matches.filter(m=>m._finished).length,upcomingCount=state.matches.filter(m=>!m._live&&!m._finished&&m._date&&new Date(m._date)>Date.now()).length;
 $('#liveCount').textContent=liveCount+' LIVE';
 const summary=$('#matchSummary');if(summary)summary.textContent=rows.length+' matches · '+liveCount+' live · '+finishedCount+' finished · '+upcomingCount+' upcoming';
 const groups=new Map();
 rows.forEach(m=>{const k=m._league||'Football';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(m)});
 const groupRank=([,ms])=>ms.some(m=>m._live)?0:ms.some(m=>m._popular)?1:2;
 const orderedGroups=[...groups.entries()].sort((a,b)=>groupRank(a)-groupRank(b));
 const card=m=>{
  const st=status(m),minute=minuteLabel(m._minute),phase=m._live&&minute?' · '+minute:'',kickoff=m._date?time(m._date):'Kick-off TBC',detailId=m._id||m._slug||'';
  return '<button class="match-card match-open" data-id="'+esc(detailId)+'" type="button"><div class="match-top"><span class="league-name">'+(m._leagueLogo?'<img class="league-crest" src="'+esc(m._leagueLogo)+'" alt="">':'🏆 ')+esc(m._league)+'</span><span class="match-status '+statusClass(m)+'">'+(m._live?'<span class="live-pulse"></span>':'')+esc(st)+phase+'</span></div><div class="teams"><div class="team">'+crest(m._homeLogo,m._home)+'<span>'+esc(m._home)+'</span></div><strong class="score">'+score(m)+'</strong><div class="team away">'+crest(m._awayLogo,m._away)+'<span>'+esc(m._away)+'</span></div></div><div class="match-bottom"><span>'+esc(kickoff)+'</span><span>'+(detailId?'Match centre ↗':'Details unavailable')+'</span></div></button>';
 };
 $('#matchGrid').innerHTML=rows.length?orderedGroups.map(([league,matches])=>'<section class="league-match-group"><header class="league-group-heading"><b>'+esc(league)+'</b><span>'+matches.length+' MATCH'+(matches.length===1?'':'ES')+'</span></header><div class="league-match-cards">'+matches.map(card).join('')+'</div></section>').join(''):'<div class="empty-card"><span class="empty-icon">⚽</span><h3>No matches in this view</h3>'+(state.query?'<p>No team or competition matches “'+esc(state.query)+'” on this date.</p>':'<p>'+(state.filter==='live'?'There are no verified live matches in the current feed.':'No verified records were returned for this date. Try another date.')+'</p>')+'</div>';
 $('#matchGrid').querySelectorAll('[data-id]').forEach(b=>{if(b.dataset.id)b.addEventListener('click',()=>openMatch(b.dataset.id));else b.disabled=true});
 $('#sourceNote').innerHTML='Live and recent scores: <a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>, supplemented by ESPN. Historical and scheduled competition records are supplemented by OpenLigaDB. Match times are displayed in West Africa Time (WAT). Competition coverage varies.';
}
async function load(){
 const requestId=++state.requestId;
 state.refreshing=true;
 const date=dateKey(state.date);
 if(state.loadedDate!==date){state.matches=[];state.hasLoaded=false;state.loadedDate=date;}
 dateUI();
 try{
  if(!state.hasLoaded){
   try{
    const cached=JSON.parse(localStorage.getItem(MATCH_CACHE_KEY)||'null');
    if(cached&&cached.date===date&&Array.isArray(cached.matches)&&Date.now()-cached.savedAt<6*60*60*1000){
     state.matches=cached.matches;state.hasLoaded=true;render();
     $('#updatedAt').textContent='Cached · '+fmt(new Date(cached.savedAt),{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT · checking updates…';
    }
   }catch(e){console.warn('Local match cache could not be read',e)}
  }
  if(!state.hasLoaded||!state.matches.length)$('#matchGrid').innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading verified football fixtures…</p></div>';
  const [sportResult,archiveResult,espnResult]=await Promise.allSettled([loadSportDate(date),loadOpenDate(date),loadEspnDate(date)]);
  if(requestId!==state.requestId)return;
  const sportOk=sportResult.status==='fulfilled',archiveOk=archiveResult.status==='fulfilled',espnOk=espnResult.status==='fulfilled';
  const sportMatches=sportOk?sportResult.value:[],archiveMatches=archiveOk?archiveResult.value:[],espnMatches=espnOk?espnResult.value:[];
  if(!sportOk&&!archiveOk&&!espnOk)throw new Error('All football data sources are unavailable');
  const merged=new Map();
  const add=(m,preferNew)=>{
   const key=matchKey(m)+'|'+dateKey(m._date||date);
   const previous=merged.get(key);
   if(!previous){merged.set(key,m);return}
   merged.set(key,preferNew?{...previous,...m, _league: previous._source==='SportScore'?previous._league:m._league}:{...m,...previous});
  };
  sportMatches.forEach(m=>add(m,true));
  archiveMatches.forEach(m=>add(m,false));
  espnMatches.forEach(m=>add(m,!sportOk));
  state.matches=[...merged.values()].sort((a,b)=>new Date(a._date||0)-new Date(b._date||0));
  state.hasLoaded=true;state.lastRefresh=Date.now();render();
  try{localStorage.setItem(MATCH_CACHE_KEY,JSON.stringify({date,matches:state.matches,savedAt:state.lastRefresh}))}catch(e){console.warn('Match cache could not be saved',e)}
  $('#updatedAt').textContent=(sportOk&&espnOk?'Updated ':'Partially updated ')+fmt(new Date(state.lastRefresh),{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
  if(!sportOk||!espnOk)$('#sourceNote').textContent='Some data sources are temporarily unavailable. Showing verified records from the source that responded.';
  if(!state.matches.length){
   $('#matchGrid').innerHTML='<div class="empty-card"><span class="empty-icon">⚽</span><h3>No recorded matches for this date</h3><p>The available data feeds returned no fixtures for this WAT date. Try another day or retry later.</p><button class="retry-button" id="retryBtn">Retry</button></div>';
   $('#retryBtn')?.addEventListener('click',load);
  }
 }catch(e){
  if(requestId!==state.requestId)return;
  console.error('Match refresh failed',e);
  if(!state.hasLoaded){
   state.matches=[];render();
   $('#matchGrid').innerHTML='<div class="empty-card"><h3>Football data temporarily unavailable</h3><p>Neither data provider responded successfully. No scores or match details have been invented.</p><button class="retry-button" id="retryBtn">Retry</button></div>';
   $('#retryBtn')?.addEventListener('click',load);
   $('#updatedAt').textContent='Connection unavailable';
  }else $('#updatedAt').textContent='Showing last verified data · refresh failed';
 }finally{
  if(requestId===state.requestId)state.refreshing=false;
 }
}

function detailFromSportScore(detail,m){
 const lineups=detail.lineups||{};
 const xi=(side)=>arr(lineups[side+'_xi']||lineups[side]?.players||lineups[side]).map(p=>({number:p.number,name:p.name||p.player?.name,position:p.position}));
 const legacy=(side)=>arr((detail.lineup||{})[side]?.players||(detail.lineup||{})[side==='home'?'team1':'team2']?.players).map(p=>({number:p.number,name:p.name||p.player?.name,position:p.position}));
 const incidents=arr(detail.incidents);
 const events=incidents.length?incidents.map(e=>({minute:e.time,type:e.type,player:e.player||(e.player_in||e.player_out?(e.player_in||'?')+' ↑ '+(e.player_out||'?')+' ↓':''),team:e.side==='home'?m._home:e.side==='away'?m._away:''})):arr(detail.timeline||detail.events||detail.goals).map(e=>({minute:first(e.minute,e.time,e.elapsed,e.matchMinute),type:first(e.type,e.event_type,e.detail),player:first(e.player?.name,e.player_name,e.name,e.goalGetterName),team:first(e.team?.name,typeof e.team==='string'?e.team:null,'')}));
 const stats=arr(detail.stats).length?arr(detail.stats).map(x=>({name:first(x.name,x.type),home:first(x.home,x.home_value),away:first(x.away,x.away_value)})):arr(detail.statistics);
 return {events,stats,home:xi('home').length?xi('home'):legacy('home'),away:xi('away').length?xi('away'):legacy('away'),
  formations:[lineups.home_formation,lineups.away_formation],
  venue:first(detail.venue?.name,typeof detail.venue==='string'?detail.venue:null,detail.location?.locationName),
  referee:first(detail.referee?.name,typeof detail.referee==='string'?detail.referee:null),
  ht:detail.home_ht_score!==undefined&&detail.home_ht_score!==null&&detail.away_ht_score!==undefined&&detail.away_ht_score!==null?detail.home_ht_score+' – '+detail.away_ht_score:null,
  highlight:first(detail.highlights,detail.highlight,detail.video?.url,detail.videos?.[0]?.url,detail.youtube_url)};
}
function detailFromEspn(sum,m){
 const rosters=arr(sum.rosters);
 const side=(h)=>{const r=rosters.find(x=>x.homeAway===h);return arr(r?.roster).filter(p=>p.starter!==false).map(p=>({number:p.jersey,name:p.athlete?.displayName,position:p.position?.abbreviation}))};
 const teamName=(id)=>rosters.find(x=>String(x.team?.id)===String(id))?.team?.displayName||'';
 const events=arr(sum.keyEvents).filter(e=>e.clock?.displayValue&&!/kickoff|half|start|end/i.test(String(e.type?.text||''))||/goal|card|substitution|penalty/i.test(String(e.type?.text||''))).map(e=>({minute:String(e.clock?.displayValue||'').replace(/'/g,''),type:e.type?.text,player:e.participants?.[0]?.athlete?.displayName||e.shortText,team:e.team?.displayName||teamName(e.team?.id)}));
 const teams=arr(sum.boxscore?.teams);
 const homeT=teams.find(t=>t.homeAway==='home')||teams[0],awayT=teams.find(t=>t.homeAway==='away')||teams[1];
 const wanted=['possessionPct','totalShots','shotsOnTarget','wonCorners','foulsCommitted','offsides','saves','yellowCards','redCards'];
 const stats=homeT&&awayT?wanted.map(n=>{const h=arr(homeT.statistics).find(x=>x.name===n),a=arr(awayT.statistics).find(x=>x.name===n);return h||a?{name:first(h?.label,a?.label,n),home:h?.displayValue,away:a?.displayValue}:null}).filter(Boolean):[];
 const formations=[rosters.find(x=>x.homeAway==='home')?.formation,rosters.find(x=>x.homeAway==='away')?.formation];
 const video=arr(sum.videos).find(v=>v?.links?.web?.href||v?.links?.source?.href);
 return {events,stats,home:side('home'),away:side('away'),formations,venue:sum.gameInfo?.venue?.fullName,referee:arr(sum.gameInfo?.officials).map(o=>o.displayName).filter(Boolean).join(', ')||undefined,ht:null,highlight:video?(video.links?.web?.href||video.links?.source?.href):undefined};
}
const eventIcon=e=>{const t=String(e.type||'').toLowerCase();if(t.includes('own'))return '⚽ OG';if(t.includes('goal'))return '⚽';if(t.includes('yellow'))return '🟨';if(t.includes('red'))return '🟥';if(t.includes('sub'))return '🔁';if(t.includes('pen')&&t.includes('miss'))return '❌';if(t.includes('pen'))return '🎯';return '•'};
function renderDetail(m,d,info,note){
 const body=$('#matchDetail');
 const lineupHTML=(players,label,formation)=>'<div class="detail-section"><h3>'+esc(label)+' lineup'+(formation?' · '+esc(formation):'')+'</h3>'+(players.length?'<ul class="event-list">'+players.map(p=>'<li><b>'+esc(first(p.number,'—'))+'</b><span>'+esc(first(p.name,'Player'))+'</span><small>'+esc(first(p.position,''))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No verified lineup was supplied for this match.</p>')+'</div>';
 const eventsHTML=info.events.length?'<ul class="event-list">'+info.events.map(e=>'<li><b>'+esc(first(e.minute,'—'))+(String(first(e.minute,'')).match(/\d/)?'′':'')+'</b><span>'+eventIcon(e)+' '+esc(first(e.player,e.type,'Match event'))+'</span><small>'+esc(first(e.team,''))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No event timeline is available from the source.</p>';
 const statsHTML=info.stats.length?'<ul class="event-list stats-list">'+info.stats.map(x=>'<li><b>'+esc(first(x.home,'—'))+'</b><span>'+esc(first(x.name,'Statistic'))+'</span><small>'+esc(first(x.away,'—'))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">Match statistics are not available from the source for this fixture.</p>';
 const hl=info.highlight;const hlUrl=typeof hl==='string'?hl:/^https?:\/\//.test(String(hl?.url||''))?hl.url:null;
 body.innerHTML='<div class="detail-league">'+esc(d._league)+' · '+esc(d._date?fmt(d._date):'Date unavailable')+'</div><div class="detail-scoreboard"><div>'+crest(d._homeLogo,d._home)+'<b>'+esc(d._home)+'</b></div><strong>'+score(d)+'</strong><div>'+crest(d._awayLogo,d._away)+'<b>'+esc(d._away)+'</b></div></div><p class="detail-status">'+esc(status(d))+(d._live&&minuteLabel(d._minute)?' · '+esc(minuteLabel(d._minute)):'')+(info.ht?' · HT '+esc(info.ht):'')+'</p>'+(note?'<p class="detail-muted">'+esc(note)+'</p>':'')+'<div class="detail-section"><h3>Match events</h3>'+eventsHTML+'</div>'+lineupHTML(info.home,d._home,info.formations?.[0])+lineupHTML(info.away,d._away,info.formations?.[1])+'<div class="detail-section"><h3>Match statistics</h3>'+statsHTML+'</div><div class="detail-section"><h3>Match information</h3><p class="detail-muted">Venue: '+esc(first(info.venue,'Not supplied'))+'</p><p class="detail-muted">Referee: '+esc(first(info.referee,'Not supplied'))+'</p><p class="detail-muted">Kick-off: '+esc(d._date?time(d._date):'Not supplied')+'</p></div>'+(hlUrl?'<div class="detail-section"><h3>Match highlights</h3><a class="highlight-link" href="'+esc(hlUrl)+'" target="_blank" rel="noopener">▶ Watch available highlights</a></div>':'')+'<p class="detail-source">'+(m._source==='ESPN'?'Match data: ESPN':'<a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>')+' · Fixture archive: OpenLigaDB where available</p>';
}
async function openMatch(id){
 const m=state.matches.find(x=>String(x._id||x._slug||'')===String(id));if(!m)return;
 $('#matchModal').hidden=false;document.body.classList.add('modal-open');
 const body=$('#matchDetail');body.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading match details…</p></div>';
 const empty={events:[],stats:[],home:[],away:[],formations:[]};
 try{
  if(m._source==='ESPN'&&m._espnId){
   const sum=await getJSON(ESPN+'/summary?event='+encodeURIComponent(m._espnId));
   renderDetail(m,m,detailFromEspn(sum,m));return;
  }
  if(m._source==='SportScore'&&m._slug){
   const data=await getJSON(SPORT+'/match/?sport=football&slug='+encodeURIComponent(m._slug));
   const detail=data.match||data.data||data;
   const d=normalize(detail,m._source);
   renderDetail(m,{...m,...d,_home:d._home==='Home'?m._home:d._home,_away:d._away==='Away'?m._away:d._away,_league:d._league==='Football'?m._league:d._league},detailFromSportScore(detail,m));return;
  }
  renderDetail(m,m,{...empty,venue:typeof m.location?.locationName==='string'?m.location.locationName:undefined},'Detailed events are not supplied by the archive source for this fixture.');
 }catch(e){
  console.warn('Match detail unavailable',e);
  renderDetail(m,m,empty,'The detailed match record could not be loaded right now. The score shown is the verified list data.');
 }
}
const ESPN_LEAGUES={'premier-league':'eng.1','la-liga':'esp.1','serie-a':'ita.1','bundesliga':'ger.1','ligue-1':'fra.1','uefa-champions-league':'uefa.champions','eredivisie':'ned.1','primeira-liga':'por.1','saudi-pro-league':'ksa.1','npfl':'nga.1'};
async function loadStandings(slug='premier-league'){
 const panel=$('#standingsPanel');if(!panel)return;panel.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading league table…</p></div>';
 let rows=[],sourceLabel='';
 try{const raw=await getJSON(SPORT+'/standings/?sport=football&slug='+encodeURIComponent(slug));const data=raw.standings||raw.table||raw.data?.standings||raw.data?.table||raw.data||raw;rows=arr(data).length?arr(data):arr(data?.standings||data?.table||data?.rows);if(rows.length)sourceLabel='Table data supplied by SportScore · '+esc(first(raw.updated,'latest available update'));}catch(e){rows=[]}
 if(!rows.length&&ESPN_LEAGUES[slug]){
  try{const raw=await getCachedJSON('https://site.api.espn.com/apis/v2/sports/soccer/'+ESPN_LEAGUES[slug]+'/standings',30*60*1000);rows=espnStandingsRows(raw);if(rows.length)sourceLabel='Table data supplied by ESPN · '+esc(first(raw.children?.[0]?.name,''));}catch(e){rows=[]}
 }
 if(!rows.length){panel.innerHTML='<div class="empty-card"><h3>Standings unavailable</h3><p>This competition table was not returned by the data providers. No positions have been estimated.</p></div>';return}
 panel.innerHTML='<div class="table-scroll"><table class="league-table"><thead><tr><th>#</th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+esc(first(r.position,r.rank,i+1))+'</td><td class="club-cell">'+(r.team?.logo||r.team_logo?'<img src="'+esc(first(r.team?.logo,r.team_logo))+'" alt="" loading="lazy">':'')+esc(first(r.team?.name,r.team_name,r.name,r.club,'Team'))+'</td><td>'+esc(first(r.played,r.matches_played,r.p,'—'))+'</td><td>'+esc(first(r.won,r.w,'—'))+'</td><td>'+esc(first(r.drawn,r.d,'—'))+'</td><td>'+esc(first(r.lost,r.l,'—'))+'</td><td>'+esc(first(r.goal_difference,r.gd,'—'))+'</td><td><b>'+esc(first(r.points,r.pts,'—'))+'</b></td></tr>').join('')+'</tbody></table></div><p class="detail-muted">'+sourceLabel+'</p>';
}
const refId=ref=>{const m=String(ref?.$ref||'').match(/\/(athletes|teams)\/(\d+)/);return m?m[2]:null};
async function espnTopScorers(slug){
 const lg=ESPN_LEAGUES[slug];if(!lg)return [];
 const year=new Date().getUTCFullYear();
 let leaders=null;
 for(const season of [year,year-1]){
  try{const raw=await getCachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+season+'/types/1/leaders',6*60*60*1000);const cat=arr(raw.categories).find(c=>c.name==='goalsLeaders'||c.name==='goals');if(cat&&arr(cat.leaders).length){leaders={season,rows:cat.leaders.slice(0,15)};break}}catch(e){}
 }
 if(!leaders)return [];
 const teams=new Map();
 return Promise.all(leaders.rows.map(async(row,i)=>{
  const aId=refId(row.athlete),tId=refId(row.team);let name='Player',team='';
  try{if(aId){const a=await getCachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+leaders.season+'/athletes/'+aId,7*24*60*60*1000);name=first(a.displayName,a.fullName,name)}}catch(e){}
  try{if(tId){if(!teams.has(tId))teams.set(tId,getCachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+leaders.season+'/teams/'+tId,7*24*60*60*1000).catch(()=>null));const t=await teams.get(tId);team=first(t?.displayName,t?.name,'')}}catch(e){}
  return {position:i+1,player:{name},team:{name:team},goals:first(row.value,'\u2014')};
 }));
}
async function loadScorers(slug='premier-league'){
 const panel=$('#scorersPanel');if(!panel)return;panel.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading player leaders…</p></div>';
 let rows=[],scorerLabel='Scoring leaders supplied by SportScore. Competition and season coverage may vary.';try{const raw=await getJSON(SPORT+'/topscorers/?sport=football&slug='+encodeURIComponent(slug)+'&limit=20&stat=goals');rows=arr(raw.topscorers||raw.players||raw.data?.topscorers||raw.data?.players||raw.data||raw);}catch(e){rows=[]}
  if(!rows.length){rows=await espnTopScorers(slug);scorerLabel='Scoring leaders supplied by ESPN. Competition and season coverage may vary.'}
  try{if(!rows.length)throw Error('No players returned');panel.innerHTML='<div class="scorer-list">'+rows.map((p,i)=>'<div class="scorer-row"><span class="scorer-rank">'+(first(p.position,p.rank,i+1))+'</span>'+(p.player?.photo||p.player?.image||p.photo?'<img class="player-photo" src="'+esc(first(p.player?.photo,p.player?.image,p.photo))+'" alt="" loading="lazy">':'<span class="player-placeholder">⚽</span>')+'<span class="scorer-name"><b>'+esc(first(p.player?.name,p.player_name,p.name,'Player'))+'</b><small>'+esc(first(p.team?.name,p.team_name,p.team,''))+'</small></span><b class="scorer-goals">'+esc(first(p.goals,p.total_goals,p.value,'—'))+'</b></div>').join('')+'</div><p class="detail-muted">'+scorerLabel+'</p>';}catch(e){panel.innerHTML='<div class="empty-card"><h3>Player leaders unavailable</h3><p>No verified top-scorer list was returned for this competition.</p></div>'}
}
document.querySelectorAll('[data-league]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-league]').forEach(x=>x.classList.toggle('active',x===b));loadStandings(b.dataset.league)}));
document.querySelectorAll('[data-scorer]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-scorer]').forEach(x=>x.classList.toggle('active',x===b));loadScorers(b.dataset.scorer)}));
function closeModal(){$('#matchModal').hidden=true;document.body.classList.remove('modal-open')}
$('#closeMatch').addEventListener('click',closeModal);$('#matchModal').addEventListener('click',e=>{if(e.target===$('#matchModal'))closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
function shiftDate(n){const [y,m,d]=dateKey(state.date).split('-').map(Number);state.date=new Date(Date.UTC(y,m-1,d+n,12));load()}
$('#prevDate').addEventListener('click',()=>shiftDate(-1));
$('#nextDate').addEventListener('click',()=>shiftDate(1));
$('#todayBtn').addEventListener('click',()=>{state.date=new Date();load()});
$('#dateInput').addEventListener('change',e=>{if(e.target.value){state.date=new Date(e.target.value+'T12:00:00Z');load()}});
document.querySelectorAll('[data-date-offset]').forEach(b=>b.addEventListener('click',()=>{
 const offset=Number(b.dataset.dateOffset);
 const [year,month,day]=dateKey(new Date()).split('-').map(Number);
 state.date=new Date(Date.UTC(year,month-1,day+offset,12));
 load();
}));
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{state.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));render()}));
document.querySelectorAll('[data-filter-link]').forEach(a=>a.addEventListener('click',()=>{state.filter=a.dataset.filterLink;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter===state.filter));render()}));
$('#menuBtn').addEventListener('click',()=>document.querySelector('.desktop-nav').classList.toggle('nav-open'));
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#installBtn').hidden=false});$('#installBtn').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#installBtn').hidden=true}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').then(registration=>registration.update()).catch(error=>console.warn('Service worker update check failed',error)));
function updateWATClock(){
 const clock=$('#watClock');if(clock)clock.textContent='WAT '+new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
}
updateWATClock();setInterval(updateWATClock,1000);
$('#matchSearch')?.addEventListener('input',e=>{state.query=e.target.value;render()});
$('#year').textContent=new Date().getFullYear();loadStandings();loadScorers();load();
// SportScore edge-caches responses for 60 seconds: polling faster only repeats stale data.
setInterval(()=>{if(document.visibilityState==='visible'&&dateKey(state.date)===dateKey(new Date())&&Date.now()-state.lastRefresh>=60000)load()},10000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&dateKey(state.date)===dateKey(new Date())&&Date.now()-state.lastRefresh>=60000)load()});
