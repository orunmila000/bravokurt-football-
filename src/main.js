import '@fontsource-variable/inter';
import './style.css';
import {
 normalizeMatch as normalize, getMatchRows, utcDatesForWATDate, espnEventToMatch, espnStandingsRows,
 compactMatch, mergeMatchLists, competitionRank, countryForLeague, flagEmoji,
 espnSummaryToDetail, sportScoreDetailToDetail, lineupLines,
 HIGHLIGHT_CHANNELS, parseYouTubeFeed, isHighlightVideo, findMatchVideos, youtubeEmbedUrl, matchKey, normalizeTeamName, teamsSimilar
} from './football-data.js';
import {
 SOFA_API, findSofaEvent, sofaLineupsToDetail, sofaStatisticsToDetail, sofaIncidentsToDetail, sofaH2HToDetail, sofaStandingsToDetail,
 S365_API, S365_QUERY, s365Date, find365Game, s365GameToDetail, s365StatsToDetail, s365H2HToDetail, s365StandingsToDetail, mergeDetails
} from './rich-sources.js';
import {
 NWFL_API, ssTeamToHistory, s365RecentToHistory, historyBefore, isHomeIn, sideOf, isFixtureOf, resultFor, h2hFromHistory, ssStandingsToTable,
 s365SquadsToInfo, s365CupRounds, nwflPostsToArticles, nwflLatest, isNigerianWomen, autoReport
} from './extra-sources.js';
import { isDateKey, safeHttpUrl, safeNwflUrl, safeYoutubeId, safeMatchId } from './safe.js';

const SPORT='https://sportscore.com/api/widget';
const SPORT_V1='https://sportscore.com/api/v1';
const OPEN='https://api.openligadb.de';
const ESPN='https://site.api.espn.com/apis/site/v2/sports/soccer/all';
const CACHE_PREFIX='bk3:';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const arr=v=>Array.isArray(v)?v:[];
const first=(...v)=>v.find(x=>x!==undefined&&x!==null&&x!=='');
const validDate=d=>{const t=new Date(d);return Number.isNaN(t.getTime())?null:t};
const dateKey=d=>{const t=validDate(d)||new Date();const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const fmt=(d,o)=>{const t=validDate(d);return t?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',...o}).format(t):''};
const hhmm=d=>fmt(d,{hour:'2-digit',minute:'2-digit',hour12:false});
const shiftDay=(date,n)=>{const [y,m,d]=date.split('-').map(Number);return new Date(Date.UTC(y,m-1,d+n,12)).toISOString().slice(0,10)};
const today=()=>dateKey(new Date());

// ---------- storage (small, quota-safe) ----------
(function purgeOldCaches(){
 // Earlier versions cached whole API responses and could fill the browser's storage quota.
 try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k&&k.startsWith('bravokurt-football:'))localStorage.removeItem(k)}}catch(e){}
})();
function lsGet(key){try{return JSON.parse(localStorage.getItem(CACHE_PREFIX+key)||'null')}catch(e){return null}}
function lsSet(key,data){
 const write=()=>localStorage.setItem(CACHE_PREFIX+key,JSON.stringify(data));
 try{write()}catch(e){
  try{const keys=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith(CACHE_PREFIX+'day:'))keys.push(k)}keys.sort().slice(0,Math.max(1,keys.length-2)).forEach(k=>localStorage.removeItem(k));write()}catch(e2){console.warn('Cache not saved',e2)}
 }
}
const favMatches=new Set(lsGet('fav:matches')||[]),favLeagues=new Set(lsGet('fav:leagues')||[]);
const saveFavs=()=>{lsSet('fav:matches',[...favMatches].slice(-300));lsSet('fav:leagues',[...favLeagues])};
const favKey=m=>matchKey(m)+'|'+dateKey(m._date);
const leagueKey=m=>(m._country||'')+'|'+m._league;

// ---------- network ----------
async function getJSON(url,ms=12000){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),ms);
 try{const r=await fetch(url,{headers:{Accept:'application/json'},signal:ctrl.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}
 finally{clearTimeout(timer)}
}
async function getText(url,ms=12000){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),ms);
 try{const r=await fetch(url,{signal:ctrl.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.text()}
 finally{clearTimeout(timer)}
}
const memo=new Map();
function cachedJSON(url,ttl){const hit=memo.get(url);if(hit&&Date.now()-hit.t<ttl)return hit.p;const p=getJSON(url).catch(e=>{memo.delete(url);throw e});memo.set(url,{t:Date.now(),p});return p}
function decorate(m){
 m._country=countryForLeague(m._league,m._country);
 if(m._live&&m._minuteAt===undefined)m._minuteAt=Date.now();
 // A provider sometimes leaves an old match marked live; after 4 hours treat it as finished.
 const k=Date.parse(m._date);
 if(m._live&&!Number.isNaN(k)&&Date.now()-k>4*3600e3){m._live=false;m._halfTime=false;m._finished=true;m._minute=null}
 return m;
}
async function loadSportDate(date){
 const responses=await Promise.allSettled(utcDatesForWATDate(date).map(d=>cachedJSON(SPORT_V1+'/fixtures/?sport=football&date='+d+'&limit=500',55000)));
 const ok=responses.filter(r=>r.status==='fulfilled');
 if(!ok.length)throw new Error('SportScore unavailable');
 const seen=new Set(),rows=[];
 for(const r of ok)for(const raw of getMatchRows(r.value)){
  const m=decorate(normalize(raw,'SportScore'));
  if(!m._date||dateKey(m._date)!==date)continue;
  const k=matchKey(m)+'|'+m._date;if(seen.has(k))continue;seen.add(k);rows.push(m);
 }
 return rows;
}
async function loadEspnDate(date){
 // ESPN dates are US Eastern days: ask for the day either side and keep the WAT date.
 const days=[shiftDay(date,-1),date,shiftDay(date,1)].map(d=>d.replace(/-/g,''));
 const responses=await Promise.allSettled(days.map(d=>cachedJSON(ESPN+'/scoreboard?dates='+d+'&limit=1000',55000)));
 const ok=responses.filter(r=>r.status==='fulfilled');
 if(!ok.length)throw new Error('ESPN unavailable');
 const seen=new Set(),rows=[];
 for(const r of ok)for(const e of arr(r.value?.events)){
  if(!e?.id||seen.has(e.id))continue;seen.add(e.id);
  const m=decorate(espnEventToMatch(e));
  if(m._home&&m._away&&m._date&&dateKey(m._date)===date)rows.push(m);
 }
 return rows;
}
async function loadOpenDate(date){
 // Archive fallback only (large responses): used when the live providers return nothing.
 const year=new Date(date+'T12:00:00Z').getUTCFullYear(),season=new Date(date+'T12:00:00Z').getUTCMonth()<6?year-1:year;
 const catalog=await cachedJSON(OPEN+'/getavailableleagues/'+season,6*3600e3);
 const leagues=arr(catalog).filter(l=>/football|fußball|soccer/i.test(String(l.sport?.sportName||''))&&/premier|bundesliga|la liga|serie a|ligue 1|champions league|europa league|eredivisie|world cup/i.test(l.leagueName||''));
 const unique=[...new Map(leagues.filter(l=>l.leagueShortcut).map(l=>[l.leagueShortcut,l])).values()].slice(0,8);
 const groups=await Promise.all(unique.map(l=>cachedJSON(OPEN+'/getmatchdata/'+encodeURIComponent(l.leagueShortcut)+'/'+season,6*3600e3).catch(()=>[])));
 return groups.flat().filter(m=>m&&(m.matchDateTimeUTC||m.matchDateTime)).map(m=>decorate(normalize(m,'OpenLigaDB'))).filter(m=>m._date&&dateKey(m._date)===date);
}

// ---------- state ----------
const state={date:today(),filter:'all',tab:'scores',query:'',matches:[],loading:false,req:0,lastRefresh:0,updatedAt:0,failed:false,standingsSlug:'premier-league',hlFilter:'all'};

// ---------- match list ----------
function minuteLabel(v){
 if(v===undefined||v===null||v==='')return '';
 const s=String(typeof v==='object'?first(v.display,v.minute,v.elapsed,''):v).trim().replace(/minutes?|mins?/i,'').replace(/[′']/g,'').trim();
 return s?s+'′':'';
}
function statusInfo(m){
 const s=String(m._rawStatus||'').toLowerCase();
 if(m._postponed)return {cls:'off',text:/cancel/.test(s)?'Canc.':'Postp.'};
 if(m._live){
  if(m._halfTime||/half.?time|\bht\b/.test(s))return {cls:'live',text:'HT'};
  if(/penalt/.test(s))return {cls:'live',text:'Pen'};
  const min=minuteLabel(m._minute);
  return {cls:'live',text:min||'Live',pulse:true};
 }
 if(m._finished)return {cls:'done',text:/penalt/.test(s)?'Pen':/extra/.test(s)?'AET':'FT'};
 if(m._delayed)return {cls:'off',text:'Delay'};
 return {cls:'pre',text:hhmm(m._date)||'TBC'};
}
const isUpcoming=m=>!m._live&&!m._finished&&!m._postponed;
const activeFilter=()=>state.tab==='live'?'live':state.filter;
function visibleMatches(){
 let list=state.matches;
 const f=activeFilter();
 if(f==='live')list=list.filter(m=>m._live);
 else if(f==='finished')list=list.filter(m=>m._finished);
 else if(f==='upcoming')list=list.filter(isUpcoming);
 if(state.tab==='favourites')list=list.filter(m=>favMatches.has(favKey(m))||favLeagues.has(leagueKey(m)));
 const q=state.query.trim().toLowerCase();
 if(q)list=list.filter(m=>[m._home,m._away,m._league,m._country].some(v=>String(v||'').toLowerCase().includes(q)));
 return list;
}
// Team and league logos from the providers can be multi-megabyte PNGs; serve small WebP copies
// through the free wsrv.nl image proxy, falling back to the original file if the proxy fails.
function smallImg(src,px){
 const u=safeHttpUrl(src);
 if(!u)return '';
 if(/^https:\/\/(wsrv\.nl|images\.weserv\.nl)\//.test(u))return u;
 return 'https://wsrv.nl/?url='+encodeURIComponent(u.replace(/^https:\/\//,''))+'&w='+px+'&h='+px+'&fit=contain&output=webp&n=-1';
}
function bkImgErr(img){
 const orig=safeHttpUrl(img.getAttribute('data-orig'));
 if(orig&&img.src!==orig){img.removeAttribute('data-orig');img.src=orig;return}
 const fb=img.getAttribute('data-fb');
 if(fb!==null){const sp=document.createElement('span');sp.className=img.className+' crest-fallback';sp.textContent=fb;img.replaceWith(sp)}else img.style.visibility='hidden';
}
const imgAttrs=(src,px)=>{
 const orig=safeHttpUrl(src),small=smallImg(src,px);
 return small?'src="'+esc(small)+'" data-orig="'+esc(orig)+'"':'src="" hidden';
};
function logo(src,name,cls='crest'){
 const initials=esc(String(name||'?').replace(/[^A-Za-z0-9 ]/g,'').split(' ').filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?');
 const safe=safeHttpUrl(src);
 return safe?'<img class="'+cls+'" '+imgAttrs(safe,/big/.test(cls)?96:40)+' data-fb="'+initials+'" alt="" width="18" height="18" loading="lazy" decoding="async">':'<span class="'+cls+' crest-fallback">'+initials+'</span>';
}
function rowHTML(m){
 const st=statusInfo(m),fk=favKey(m),fav=favMatches.has(fk);
 const hasScore=m._hs!==undefined&&m._hs!==null&&m._as!==undefined&&m._as!==null&&!m._postponed;
 const hw=m._finished&&hasScore&&Number(m._hs)>Number(m._as),aw=m._finished&&hasScore&&Number(m._as)>Number(m._hs);
 const rawId=safeMatchId(m._id||m._slug||''),id=esc(rawId);
 return '<div class="row'+(m._live?' is-live':'')+'"><button type="button" class="star'+(fav?' on':'')+'" data-star="'+esc(fk)+'" aria-pressed="'+fav+'" aria-label="'+(fav?'Remove from':'Add to')+' favourites">★</button>'+
  '<a class="row-link" href="#match/'+encodeURIComponent(rawId)+'" data-id="'+id+'"><span class="st '+st.cls+'">'+stHTML(m,st)+'</span>'+
  '<span class="teams"><span class="tm'+(hw?' win':'')+'">'+logo(m._homeLogo,m._home)+'<span class="nm">'+esc(m._home)+'</span></span><span class="tm'+(aw?' win':'')+'">'+logo(m._awayLogo,m._away)+'<span class="nm">'+esc(m._away)+'</span></span></span>'+
  '<span class="sc'+(m._live?' live':'')+'"><b class="'+(hw?'win':'')+'">'+(hasScore?esc(m._hs):'')+'</b><b class="'+(aw?'win':'')+'">'+(hasScore?esc(m._as):'')+'</b></span></a></div>';
}
function groupMatches(list){
 const groups=new Map();
 for(const m of list){const k=leagueKey(m);if(!groups.has(k))groups.set(k,{key:k,league:m._league,country:m._country,countryLogo:m._countryLogo,leagueLogo:m._leagueLogo,popular:m._popular,matches:[]});const g=groups.get(k);g.matches.push(m);if(!g.countryLogo&&m._countryLogo)g.countryLogo=m._countryLogo;if(!g.leagueLogo&&m._leagueLogo)g.leagueLogo=m._leagueLogo;if(m._popular)g.popular=true}
 const rank=g=>(favLeagues.has(g.key)?-1000:0)+(g.matches.some(m=>favMatches.has(favKey(m)))?-500:0)+competitionRank(g.league,g.country,g.popular);
 const out=[...groups.values()];
 out.forEach(g=>g.matches.sort((a,b)=>(a._live===b._live?0:a._live?-1:1)||(Date.parse(a._date)||0)-(Date.parse(b._date)||0)||String(a._home).localeCompare(b._home)));
 return out.sort((a,b)=>rank(a)-rank(b)||String(a.country).localeCompare(b.country)||String(a.league).localeCompare(b.league));
}
function renderSkeleton(){$('#matchList').innerHTML='<div class="skeleton">'+'<div class="sk-head"></div><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div>'.repeat(3)+'</div>'}
function renderList(){
 const all=state.matches,live=all.filter(m=>m._live).length,isToday=state.date===today();
 $('#liveCount').textContent=live;$('#livePill').hidden=!(isToday&&live);
 $('#liveTabCount').textContent=isToday&&live?String(live):'';
 const f=activeFilter(),dayTxt=isToday?'today':fmt(state.date+'T12:00:00Z',{weekday:'short',day:'numeric',month:'short'});
 const FT={live:'Live matches',finished:'Finished matches',upcoming:'Upcoming matches'};
 const title=state.tab==='favourites'?'Your favourites'+(FT[f]?' · '+FT[f].split(' ')[0]:''):FT[f]?FT[f]+(isToday?'':' · '+dayTxt):isToday?'Live football scores today':'Football scores · '+dayTxt;
 $('#listTitle').textContent=title;
 const vis=all.length?visibleMatches():[];
 const leagues=new Set(vis.map(m=>leagueKey(m))).size;
 $('#matchSummary').textContent=!all.length?'':(f==='all'&&state.tab==='scores'&&!state.query)?all.length+' matches · '+live+' live · '+all.filter(m=>m._finished).length+' finished · '+all.filter(isUpcoming).length+' upcoming':vis.length+' '+(f==='all'?'':f+' ')+'match'+(vis.length===1?'':'es')+' in '+leagues+' competition'+(leagues===1?'':'s');
 if(!all.length){
  if(state.loading){renderSkeleton();return}
  $('#matchList').innerHTML='<div class="empty"><span>⚽</span><h3>'+(state.failed?'Can’t reach the football feeds':'No matches on this day')+'</h3><p>'+(state.failed?'Check your connection. Saved scores appear here automatically next time.':'Try another day.')+'</p><button type="button" class="btn" data-retry>Retry</button></div>';
  return;
 }
 const list=vis;
 if(!list.length){
  $('#matchList').innerHTML='<div class="empty"><span>'+(state.tab==='favourites'?'★':'⚽')+'</span><h3>'+(state.tab==='favourites'?'No favourites on this day':state.query?'No match for “'+esc(state.query)+'”':'No matches in this view')+'</h3><p>'+(state.tab==='favourites'?'Tap the ★ on any match or league to pin it here.':f==='live'?'No match is live right now.':f==='finished'?'No match has finished yet on this day.':f==='upcoming'?'No more matches to come on this day.':'Try another filter or day.')+'</p></div>';
  return;
 }
 const groups=groupMatches(list);
 $('#matchList').innerHTML=groups.map(g=>{
  const lf=favLeagues.has(g.key);
  const flag=safeHttpUrl(g.countryLogo)?'<img class="flag" '+imgAttrs(g.countryLogo,40)+' alt="" width="18" height="18" loading="lazy" decoding="async">':'<span class="flag emoji">'+esc(flagEmoji(g.country))+'</span>';
  return '<section class="league"><header class="lg-head">'+flag+'<span class="lg-name"><small>'+esc(String(g.country||'World').toUpperCase())+'</small><b>'+esc(g.league)+'</b></span>'+(safeHttpUrl(g.leagueLogo)?'<img class="lg-logo" '+imgAttrs(g.leagueLogo,40)+' alt="" width="20" height="20" loading="lazy" decoding="async">':'')+'<button type="button" class="star'+(lf?' on':'')+'" data-league="'+esc(g.key)+'" aria-pressed="'+lf+'" aria-label="'+(lf?'Unpin':'Pin')+' '+esc(g.league)+'">★</button></header>'+g.matches.map(rowHTML).join('')+'</section>';
 }).join('');
}
function renderUpdated(){
 const el=$('#updatedAt');if(!el)return;
 if(state.loading&&state.matches.length){el.textContent='Updating…';return}
 el.textContent=state.updatedAt?'Updated '+hhmm(state.updatedAt):'';
}
function renderDays(){
 const t=today(),days=[-3,-2,-1,0,1,2,3].map(n=>shiftDay(t,n));
 if(!days.includes(state.date))days.splice(3,1,state.date);
 $('#dayStrip').innerHTML=days.map(d=>{
  const diff=Math.round((Date.parse(d)-Date.parse(t))/86400e3);
  const label=diff===0?'Today':diff===-1?'Yest.':diff===1?'Tom.':fmt(d+'T12:00:00Z',{weekday:'short'});
  return '<button type="button" class="day'+(d===state.date?' active':'')+'" data-date="'+d+'"><small>'+esc(label)+'</small><b>'+esc(fmt(d+'T12:00:00Z',{day:'numeric',month:'short'}))+'</b></button>';
 }).join('')+'<label class="day cal" title="Pick a date"><small>Date</small><b>📅</b><input id="dateInput" type="date" value="'+esc(isDateKey(state.date)?state.date:today())+'" aria-label="Pick a date"></label>';
 $('#dateInput').addEventListener('change',e=>{if(e.target.value)selectDate(e.target.value)});
 $('#dayStrip .day.active')?.scrollIntoView?.({block:'nearest',inline:'center'});
}
function selectDate(d){if(!isDateKey(d)||d===state.date)return;state.date=d;state.matches=[];renderDays();loadDay()}

async function loadDay(){
 const date=state.date,req=++state.req,isToday=date===today();
 const cached=lsGet('day:'+date);
 const maxAge=isToday?60e3:date<today()?6*3600e3:20*60e3;
 if(cached&&Array.isArray(cached.matches)){
  state.matches=cached.matches;state.updatedAt=cached.t;state.failed=false;renderList();renderUpdated();
  if(Date.now()-cached.t<maxAge&&!isToday){state.lastRefresh=Date.now();return}
 }
 state.loading=true;renderUpdated();
 if(!state.matches.length)renderSkeleton();
 const got={sport:null,espn:null};
 const apply=()=>{
  if(req!==state.req)return;
  const merged=mergeMatchLists(got.sport||[],got.espn||[]);
  if(merged.length||(got.sport&&got.espn)){state.matches=merged;renderList()}
 };
 const ps=loadSportDate(date).then(r=>{got.sport=r;apply()}).catch(e=>console.warn(e.message));
 const pe=loadEspnDate(date).then(r=>{got.espn=r;apply()}).catch(e=>console.warn(e.message));
 await Promise.allSettled([ps,pe]);
 if(req!==state.req)return;
 let merged=mergeMatchLists(got.sport||[],got.espn||[]);
 if(!merged.length&&!(cached&&cached.matches?.length)){
  try{merged=await loadOpenDate(date)}catch(e){console.warn('Archive unavailable',e)}
  if(req!==state.req)return;
 }
 state.loading=false;state.lastRefresh=Date.now();
 const anySource=got.sport!==null||got.espn!==null||merged.length;
 if(anySource){
  state.matches=merged;state.updatedAt=Date.now();state.failed=false;
  lsSet('day:'+date,{t:state.updatedAt,matches:merged.map(compactMatch)});
 }else if(!state.matches.length)state.failed=true;
 renderList();renderUpdated();
 $('#sourceNote').innerHTML='Scores: <a href="https://sportscore.com/" rel="noopener noreferrer">Powered by SportScore</a>'+(got.espn?', with ESPN':'')+'. Times in West Africa Time (WAT).'+(got.sport===null&&got.espn===null&&state.matches.length?' Showing saved scores — refresh failed.':'');
}

// ---------- match centre ----------
const detailCache=new Map();
let currentMatch=null,mcTab='summary',mcStatPeriod='ALL',mcPlayerSide='all',mcPending=false,mcH2H='overall',mcLuView='overview',mcMore={};
function findMatch(id){return state.matches.find(m=>String(m._id||m._slug||'')===String(id))||(currentMatch&&String(currentMatch._id||currentMatch._slug)===String(id)?currentMatch:null)}
// Cache lifetimes: live data ~20 s, upcoming 5 min, finished matches for hours.
const detailTTL=m=>m._live?20e3:isUpcoming(m)?5*60e3:6*3600e3;
const settle=p=>Promise.resolve(p).then(v=>v,e=>{console.warn(e&&e.message||e);return null});
async function sofaParts(m,ttl){
 const lists=await Promise.all(utcDatesForWATDate(dateKey(m._date)).map(d=>settle(cachedJSON(SOFA_API+'/sport/football/scheduled-events/'+d,10*60e3))));
 const ev=findSofaEvent(m,lists.flatMap(l=>arr(l?.events)));
 if(!ev)return [];
 const base=SOFA_API+'/event/'+ev.id;
 const ut=ev.tournament?.uniqueTournament?.id,season=ev.season?.id;
 const [lu,mg,st,inc,h2h,tbl]=await Promise.all([
  settle(cachedJSON(base+'/lineups',ttl)),settle(cachedJSON(base+'/managers',6*3600e3)),settle(cachedJSON(base+'/statistics',ttl)),settle(cachedJSON(base+'/incidents',ttl)),
  ev.customId?settle(cachedJSON(SOFA_API+'/event/'+encodeURIComponent(ev.customId)+'/h2h/events',6*3600e3)):null,
  ut&&season?settle(cachedJSON(SOFA_API+'/unique-tournament/'+ut+'/season/'+season+'/standings/total',m._live?60e3:3600e3)):null
 ]);
 const h2hD=sofaH2HToDetail(h2h);
 if(h2hD)h2hD.h2h=h2hD.h2h.filter(g=>Math.abs(Date.parse(g.date)-Date.parse(m._date))>6*3600e3);
 return [sofaIncidentsToDetail(inc),sofaLineupsToDetail(lu,mg),sofaStatisticsToDetail(st),h2hD,sofaStandingsToDetail(tbl)];
}
async function s365Parts(m,ttl,extra){
 const day=s365Date(dateKey(m._date));
 const list=await settle(cachedJSON(S365_API+'/games/allscores/?'+S365_QUERY+'&sports=1&showOdds=false&startDate='+day+'&endDate='+day,m._live?60e3:10*60e3));
 const g=find365Game(m,list?.games);
 if(!g)return [];
 const [game,st,h2h]=await Promise.all([
  settle(cachedJSON(S365_API+'/game/?'+S365_QUERY+'&gameId='+g.id,ttl)),
  g.hasStats===false?null:settle(cachedJSON(S365_API+'/game/stats/?'+S365_QUERY+'&games='+g.id,ttl)),
  settle(cachedJSON(S365_API+'/games/h2h/?'+S365_QUERY+'&gameId='+g.id,6*3600e3))
 ]);
 const gd=s365GameToDetail(game);
 const homeId=gd?.ids?.home??g.homeCompetitor?.id,awayId=gd?.ids?.away??g.awayCompetitor?.id;
 const hg=h2h?.game;
 if(hg){
  const swap=!teamsSimilar(hg.homeCompetitor?.name,m._home)&&teamsSimilar(hg.homeCompetitor?.name,m._away);
  const hh=s365RecentToHistory(hg.homeCompetitor),ah=s365RecentToHistory(hg.awayCompetitor);
  extra.s365Hist={home:historyBefore(swap?ah:hh,m._date),away:historyBefore(swap?hh:ah,m._date)};
 }
 const hasStandings=gd?gd.hasStandings:g.hasStandings;
 const squad=id=>id!==undefined&&id!==null?settle(cachedJSON(S365_API+'/squads/?'+S365_QUERY+'&competitors='+id,24*3600e3)):null;
 const [tbl,sqH,sqA,cur]=await Promise.all([
  hasStandings?settle(cachedJSON(S365_API+'/standings/?'+S365_QUERY+'&competitions='+g.competitionId+'&live='+(m._live?'true':'false'),m._live?60e3:3600e3)):null,
  gd?.lineups?squad(homeId):null,gd?.lineups?squad(awayId):null,
  hasStandings?null:settle(cachedJSON(S365_API+'/games/current/?'+S365_QUERY+'&competitions='+g.competitionId,m._live?60e3:15*60e3))
 ]);
 if(sqH||sqA)extra.squads={...s365SquadsToInfo(sqH),...s365SquadsToInfo(sqA)};
 if(cur)extra.cup=s365CupRounds(cur,gd?.stage);
 const h2hD=s365H2HToDetail(h2h);
 if(h2hD)h2hD.h2h=h2hD.h2h.filter(x=>Math.abs(Date.parse(x.date)-Date.parse(m._date))>6*3600e3);
 return [gd,s365StatsToDetail(st,homeId),h2hD,s365StandingsToDetail(tbl,[g.homeCompetitor?.id,g.awayCompetitor?.id])];
}
// SportScore: match widget first (fast), then both teams' recent results and the league table.
async function sportParts(m,ttl,extra,parts,update){
 let hs=m._homeSlug,as=m._awaySlug,ls=m._leagueSlug;
 if(m._slug&&m._source!=='ESPN'){
  const raw=await settle(getJSON(SPORT+'/match/?sport=football&slug='+encodeURIComponent(m._slug)));
  const mm=raw?(raw.match||raw.data||raw):null;
  if(mm){parts.sport=sportScoreDetailToDetail(mm);hs=hs||mm.home_slug;as=as||mm.away_slug;ls=ls||mm.competition_slug;update()}
 }
 const team=s=>s?settle(cachedJSON(SPORT+'/team/?sport=football&slug='+encodeURIComponent(s)+'&limit=30',30*60e3)):null;
 const [th,ta,st]=await Promise.all([team(hs),team(as),ls?settle(cachedJSON(SPORT+'/standings/?sport=football&slug='+encodeURIComponent(ls),m._live?120e3:3600e3)):null]);
 extra.ssHist={home:historyBefore(ssTeamToHistory(th),m._date),away:historyBefore(ssTeamToHistory(ta),m._date)};
 extra.ssTable=ssStandingsToTable(st);
}
// Official NWFL website: previews/wraps that mention both clubs, plus the latest league news.
async function nwflParts(m,extra){
 if(!isNigerianWomen(m))return;
 const t=Date.parse(m._date);if(!Number.isFinite(t))return;
 const iso=x=>new Date(x).toISOString().slice(0,19);
 const [near,latest]=await Promise.all([
  settle(cachedJSON(NWFL_API+'/posts?per_page=12&after='+iso(t-12*86400e3)+'&before='+iso(Math.min(Date.now(),t+12*86400e3)+3600e3)+'&_fields=id,date,title,link,content',3600e3)),
  settle(cachedJSON(NWFL_API+'/posts?per_page=4&_fields=id,date,title,link',3600e3))
 ]);
 extra.articles=nwflPostsToArticles(near,m._home,m._away,m._date);
 extra.news=nwflLatest(latest);
}
const EMPTY_DETAIL=()=>({source:'',events:[],lineups:null,statGroups:[],stats:[],playerStats:[],h2h:[],form:[],table:null});
// All sources load in parallel; the match centre re-renders as each one answers.
// Priority per section: SofaScore, then 365Scores, then ESPN, then SportScore.
async function fetchDetail(m,onUpdate){
 const key=m._id||m._slug,ttl=detailTTL(m);
 const hit=detailCache.get(key);if(hit&&Date.now()-hit.t<ttl)return hit.d;
 const parts={sofa:[],s365:[],espn:null,sport:null,extra:{}};
 const merge=()=>{
  const d=mergeDetails([...parts.sofa,...parts.s365,parts.espn,parts.sport])||EMPTY_DETAIL();
  const x=parts.extra;
  const hist=side=>arr(x.s365Hist?.[side]).length?x.s365Hist[side]:arr(x.ssHist?.[side]);
  d.history={home:hist('home'),away:hist('away')};
  d.historySrc=arr(x.s365Hist?.home).length||arr(x.s365Hist?.away).length?'365Scores':(d.history.home.length||d.history.away.length)?'SportScore':'';
  d.h2h=arr(d.h2h).filter(g=>isFixtureOf(g,m._home,m._away));
  if(!d.h2h.length){
   const lists=[x.s365Hist?.home,x.s365Hist?.away,x.ssHist?.home,x.ssHist?.away].filter(Boolean);
   const h=h2hFromHistory(lists,m._home,m._away).filter(g=>Math.abs(Date.parse(g.date)-Date.parse(m._date))>6*3600e3);
   if(h.length)d.h2h=h.slice(0,10);
  }
  if(!d.table&&x.ssTable)d.table=x.ssTable;
  d.squads=x.squads||null;d.cup=arr(x.cup).length?x.cup:null;d.articles=arr(x.articles);d.news=arr(x.news);
  return d;
 };
 const update=()=>{if(onUpdate)onUpdate(merge())};
 const tasks=[
  sofaParts(m,ttl).then(r=>{parts.sofa=r}),
  s365Parts(m,ttl,parts.extra).then(r=>{parts.s365=r}),
  m._espnId?getJSON(ESPN+'/summary?event='+encodeURIComponent(m._espnId)).then(d=>{parts.espn=espnSummaryToDetail(d)}):null,
  sportParts(m,ttl,parts.extra,parts,update),
  nwflParts(m,parts.extra)
 ].filter(Boolean).map(p=>p.catch(e=>console.warn('Detail source',e&&e.message||e)).then(update));
 await Promise.allSettled(tasks);
 const d=merge();
 detailCache.set(key,{t:Date.now(),d});
 return d;
}

// ---------- live minute ----------
function minuteNum(m){const n=parseInt(String(m._minute??'').replace(/[^0-9+]/g,'').split('+')[0],10);return Number.isFinite(n)?n:null}
function stHTML(m,st){
 if(!st.pulse)return esc(st.text);
 const n=minuteNum(m);
 return '<span class="mn"'+(n!==null?' data-min="'+n+'" data-at="'+(m._minuteAt||Date.now())+'"':'')+'>'+esc(st.text.replace('′',''))+'</span><i class="tick">′</i>';
}
function tickMinutes(){
 const now=Date.now();
 document.querySelectorAll('.mn[data-min]').forEach(el=>{
  const b=Number(el.dataset.min),at=Number(el.dataset.at)||now,v=b+Math.max(0,Math.floor((now-at)/60000)),cap=b<=45?45:b<=90?90:120;
  const txt=v>cap?cap+'+':String(v);if(el.textContent!==txt)el.textContent=txt;
 });
}
setInterval(tickMinutes,15e3);

// ---------- match centre ----------
const MC_TABS=[['summary','Summary'],['lineups','Lineups'],['stats','Stats'],['players','Player stats'],['h2h','H2H'],['table','Table'],['highlights','Highlights']];
const SKEL='<div class="card-box mc-skel"><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row short"></div><div class="sk-row"></div><div class="sk-row short"></div></div>';
const note=(m,pending,upcoming,missing)=>pending?SKEL:'<p class="muted card-box">'+(isUpcoming(m)?upcoming:missing)+'</p>';
const nm=x=>normalizeTeamName(x);
const sameTeam=(a,b)=>{const x=nm(a),y=nm(b);return !!x&&!!y&&(x===y||x.includes(y)||y.includes(x))};
function ratingBadge(r){const n=Number(r);if(r===null||r===undefined||r===''||!Number.isFinite(n)||n<=0)return '';return '<b class="rt '+(n>=8?'r-top':n>=7?'r-good':n>=6?'r-ok':'r-low')+'">'+n.toFixed(1)+'</b>'}
function playerImg(p,cls){const photo=safeHttpUrl(p.photo);return photo?'<img class="'+cls+'" src="'+esc(photo)+'" alt="" loading="lazy" decoding="async" width="40" height="40" data-fb="'+esc(p.number??'')+'">':'<span class="'+cls+' crest-fallback">'+esc(p.number??'')+'</span>'}
const shortName=p=>{const s=String(p.short||p.name||'');return s.length>14?s.split(' ').slice(-1)[0]:s};
function scoreboardHTML(m,d){
 const st=statusInfo(m);
 const hasScore=m._hs!==undefined&&m._hs!==null&&m._as!==undefined&&m._as!==null&&!m._postponed;
 const goals=side=>arr(d?.events).filter(e=>(e.kind==='goal'||e.kind==='own-goal')&&e.side===side).map(e=>'<li>'+esc(e.player||'Goal')+' '+esc(e.minute)+(e.added?'+'+esc(e.added):'')+'′'+(e.kind==='own-goal'?' (OG)':e.label==='Penalty'?' (P)':'')+'</li>').join('');
 const hl=m._homeLogo||d?.logos?.home,al=m._awayLogo||d?.logos?.away;
 return '<div class="sb"><div class="sb-league">'+(safeHttpUrl(m._countryLogo)?'<img '+imgAttrs(m._countryLogo,32)+' alt="" width="16" height="16">':'<span>'+esc(flagEmoji(m._country))+'</span>')+esc(String(m._country||'').toUpperCase())+' · '+esc(m._league)+'</div>'+
  '<div class="sb-main"><div class="sb-team">'+logo(hl,m._home,'crest big')+'<b>'+esc(m._home)+'</b></div><div class="sb-score"><strong>'+(hasScore?esc(m._hs)+'<span>–</span>'+esc(m._as):'<span class="vs">'+esc(st.cls==='pre'?hhmm(m._date):'vs')+'</span>')+'</strong><em class="st '+st.cls+'">'+(st.pulse?stHTML(m,st):esc(st.cls==='pre'?fmt(m._date,{weekday:'short',day:'numeric',month:'short'}):st.text))+'</em>'+(d?.ht?'<small>HT '+esc(d.ht)+'</small>':'')+'</div><div class="sb-team">'+logo(al,m._away,'crest big')+'<b>'+esc(m._away)+'</b></div></div>'+
  ((goals('home')||goals('away'))?'<div class="sb-goals"><ul>'+goals('home')+'</ul><span>⚽</span><ul class="r">'+goals('away')+'</ul></div>':'')+'</div>';
}
const KIND_ICON={goal:'⚽','own-goal':'<span class="og">⚽</span>','pen-miss':'<span class="pm">✕</span>',yellow:'<i class="card y"></i>',red:'<i class="card r"></i>',sub:'<i class="sub">⇄</i>',var:'<span class="var">VAR</span>'};
const HALF_NAME={1:'1st half',2:'2nd half',3:'Extra time',4:'Penalties'};
function evText(m,e){return e.player||e.label||(e.kind==='goal'?'Goal':e.kind==='yellow'?'Yellow card':e.kind==='red'?'Red card':'')}
const evTeam=(m,e)=>e.player?'':'<small>'+esc(e.side==='home'?m._home:e.side==='away'?m._away:'')+'</small>';
function formStrip(list,team,n=5){return arr(list).slice(0,n).map(g=>{const r=resultFor(g,team);return '<span class="fr '+(r||'').toLowerCase()+'" title="'+esc(g.home+' '+g.hs+'-'+g.as+' '+g.away)+'">'+(r||'–')+'</span>'}).join('')}
function formCardHTML(m,d){
 const H=arr(d?.history?.home),A=arr(d?.history?.away);if(!H.length&&!A.length)return '';
 const row=(name,list,lg)=>list.length?'<div class="form-row">'+logo(lg,name)+'<b>'+esc(name)+'</b><div class="form">'+formStrip(list,name)+'</div></div>':'';
 return '<div class="card-box"><h3>Form · last 5 matches</h3>'+row(m._home,H,m._homeLogo||d?.logos?.home)+row(m._away,A,m._awayLogo||d?.logos?.away)+'<button type="button" class="more-btn" data-mcgo="h2h">Last matches and head-to-head</button></div>';
}
function summaryHTML(m,d,pending){
 const up=isUpcoming(m);
 let out='';
 const rep=d?autoReport(m,d):'';
 const arts=arr(d?.articles);
 if(rep||arts.length)out+='<div class="card-box report"><h3>'+(up?'Match preview':m._live?'Live report':'Match report')+'</h3>'+(rep?'<p class="rep-auto">'+esc(rep)+'</p>':'')+
  arts.map(a=>{const href=safeNwflUrl(a.link);return '<article class="art"><small>'+esc(a.kind)+' · '+esc(a.source)+' · '+esc(fmt(a.date,{day:'numeric',month:'short'}))+'</small><b>'+esc(a.title)+'</b>'+a.paras.map(p=>'<p>'+esc(p)+'</p>').join('')+(href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">Read the full article on thenwfl.com ›</a>':'')+'</article>'}).join('')+'</div>';
 const ev=arr(d?.events).filter(e=>e.kind!=='ht'&&e.kind!=='other');
 if(ev.length){
  const halves=new Map();
  for(const e of ev){const h=e.half||1;if(!halves.has(h))halves.set(h,[]);halves.get(h).push(e)}
  let hs=0,as=0;
  out+='<div class="card-box summary"><h3>Match events</h3>'+[...halves.keys()].sort((a,b)=>a-b).map(h=>{
   let hh=0,ha=0;
   const rows=halves.get(h).map(e=>{
    const isGoal=e.kind==='goal'||e.kind==='own-goal';
    if(isGoal){
     if(e.score&&/^\d+-\d+$/.test(e.score)){const [x,y]=e.score.split('-').map(Number);if(x>hs)hh+=x-hs;if(y>as)ha+=y-as;hs=x;as=y}
     else if(e.side==='home'){hs++;hh++}else if(e.side==='away'){as++;ha++}
    }
    const extra=e.extra?'<small>'+(e.kind==='sub'?'Out: ':isGoal?'Assist: ':'')+esc(e.extra)+'</small>':(e.kind==='own-goal'?'<small>Own goal</small>':e.label==='Penalty'?'<small>Penalty</small>':e.kind==='var'&&e.label?'<small>'+esc(e.label)+'</small>':e.kind==='pen-miss'?'<small>Missed penalty</small>':'');
    return '<li class="ev '+(e.side||'mid')+(isGoal?' goal':'')+'"><span class="ev-min">'+esc(e.minute)+(e.added?'+'+esc(e.added):'')+'′</span><span class="ev-ico">'+(KIND_ICON[e.kind]||'•')+'</span><span class="ev-txt"><b>'+esc(evText(m,e))+'</b>'+extra+'</span>'+(isGoal?'<span class="ev-score">'+hs+' - '+as+'</span>':'')+'</li>';
   }).join('');
   return '<section class="half"><header><span>'+esc(HALF_NAME[h]||'Match')+'</span><b>'+hh+' - '+ha+'</b></header><ol class="evs">'+rows+'</ol></section>';
  }).join('')+(ev.some(e=>!e.player)?'<p class="muted small">The data source has not published player names for some events.</p>':'')+'</div>';
 }else if(pending&&!rep)out+=SKEL;
 else if(m._live)out+='<div class="card-box"><p class="muted">No goals or cards yet — events appear here live.</p></div>';
 if(up&&d?.lineups&&(arr(d.lineups.home?.xi).length||arr(d.lineups.away?.xi).length)){
  const conf=d.lineups.home?.confirmed!==false&&d.lineups.away?.confirmed!==false;
  out+='<div class="card-box"><h3>'+(conf?'Confirmed lineups':'Predicted lineups')+'</h3><div class="lu-teaser"><span>'+esc(m._home)+' <b>'+esc(d.lineups.home?.formation||'')+'</b></span><span>'+esc(m._away)+' <b>'+esc(d.lineups.away?.formation||'')+'</b></span></div><button type="button" class="more-btn" data-mcgo="lineups">See the lineups on the pitch</button></div>';
 }
 out+=formCardHTML(m,d);
 if(up&&arr(d?.h2h).length){
  out+='<div class="card-box"><h3>Last meetings</h3><ul class="h2h-list">'+d.h2h.slice(0,3).map(g=>{const [x,y]=String(g.score).split('-').map(Number);return histRow({...g,hs:x,as:y},null)}).join('')+'</ul></div>';
 }
 const stage=d?.stage&&!/^round$/i.test(d.stage)?d.stage:'';
 const info=[['Kick-off',m._date?fmt(m._date,{weekday:'short',day:'numeric',month:'short',year:'numeric'})+' · '+hhmm(m._date)+' WAT':''],['Competition',(m._country?m._country+' · ':'')+m._league+(stage?' · '+stage:'')],['Venue',first(d?.venue,m._venue)],['Capacity',d?.capacity?Number(d.capacity).toLocaleString('en-GB'):''],['Referee',d?.referee],['Attendance',d?.attendance?Number(d.attendance).toLocaleString('en-GB'):'']].filter(x=>x[1]);
 out+='<div class="card-box"><h3>Match info</h3><dl class="info">'+info.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></div>';
 if(arr(d?.news).length)out+='<div class="card-box"><h3>Latest from the NWFL</h3><ul class="news">'+d.news.map(n=>{const href=safeNwflUrl(n.link);return '<li>'+(href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">':'')+'<small>'+esc(fmt(n.date,{day:'numeric',month:'short'}))+'</small>'+esc(n.title)+(href?'</a>':'')+'</li>'}).join('')+'</ul></div>';
 return out;
}
function pitchPlayer(p){
 const evs=(p.goals?'<i class="pe goal">⚽'+(p.goals>1?'<sup>'+p.goals+'</sup>':'')+'</i>':'')+(p.assists?'<i class="pe as">A'+(p.assists>1?p.assists:'')+'</i>':'')+(p.red?'<i class="pe card r"></i>':p.yellow?'<i class="pe card y"></i>':'')+(p.subOut?'<i class="pe out">⇣'+esc(p.subOut)+'′</i>':'');
 return '<div class="pp"><span class="pp-ph">'+playerImg(p,'pp-img')+'<i class="pp-no">'+esc(p.number??'')+'</i>'+ratingBadge(p.rating)+'</span>'+(evs?'<span class="pp-ev">'+evs+'</span>':'')+'<small>'+esc(shortName(p))+(p.captain?' <em>C</em>':'')+'</small></div>';
}
function pitchHTML(t,side){
 if(!t||!arr(t.xi).length)return '<div class="pitch-half '+side+' none"><p>Starting XI not published</p></div>';
 const lines=t.lines&&t.lines.length?t.lines:lineupLines(t.xi);
 const rows=side==='home'?lines:[...lines].reverse();
 return '<div class="pitch-half '+side+'">'+rows.map(l=>'<div class="p-line">'+(side==='home'?l:[...l].reverse()).map(pitchPlayer).join('')+'</div>').join('')+'</div>';
}
function benchHTML(t,label){
 if(!t)return '<div class="bench"><h4>'+esc(label)+'</h4><p class="muted small">Not published</p></div>';
 const li=p=>'<li>'+playerImg(p,'b-img')+'<i class="b-no">'+esc(p.number??'')+'</i><span class="b-nm">'+esc(p.name||'')+(p.subIn?'<small class="in">⇡ '+esc(p.subIn)+'′</small>':p.pos?'<small>'+esc(p.pos)+'</small>':'')+'</span>'+(p.goals?'<span class="pe goal">⚽</span>':'')+(p.red?'<i class="card r"></i>':p.yellow?'<i class="card y"></i>':'')+ratingBadge(p.rating)+'</li>';
 return '<div class="bench"><h4>'+esc(label)+(t.formation?' <span>'+esc(t.formation)+'</span>':'')+'</h4>'+(t.coach?'<p class="coach"><span>Coach</span>'+esc(t.coach)+'</p>':'')+(arr(t.subs).length?'<ul class="b-list">'+t.subs.map(li).join('')+'</ul>':'<p class="muted small">No substitutes listed</p>')+'</div>';
}
function subsListHTML(m,d){
 const subs=arr(d?.events).filter(e=>e.kind==='sub'&&e.player);
 if(!subs.length)return '';
 const all=[...arr(d?.lineups?.home?.xi),...arr(d?.lineups?.home?.subs),...arr(d?.lineups?.away?.xi),...arr(d?.lineups?.away?.subs)];
 const rate=n=>{const p=all.find(x=>x.name===n);return p?ratingBadge(p.rating):''};
 const side=s=>subs.filter(e=>e.side===s);
 const col=(s,name)=>side(s).length?'<div class="subs-col"><h4>'+esc(name)+'</h4><ul>'+side(s).map(e=>'<li><span class="ev-min">'+esc(e.minute)+(e.added?'+'+esc(e.added):'')+'′</span><span class="sw"><span class="in">⇡ '+esc(e.player)+rate(e.player)+'</span>'+(e.extra?'<span class="out">⇣ '+esc(e.extra)+rate(e.extra)+'</span>':'')+'</span></li>').join('')+'</ul></div>':'';
 return '<div class="card-box subs-made"><h3>Substitutions</h3><div class="subs-grid">'+col('home',m._home)+col('away',m._away)+'</div></div>';
}
const LU_VIEWS=[['overview','Overview'],['age','Age'],['height','Height'],['rating','Avg rating']];
function lineupsHTML(m,d,pending){
 const h=d?.lineups?.home||null,a=d?.lineups?.away||null;
 if(!arr(h?.xi).length&&!arr(a?.xi).length&&!arr(h?.subs).length&&!arr(a?.subs).length)return note(m,pending,'Lineups are usually published about an hour before kick-off.','No source has published the lineups for this match.');
 const sq=d?.squads||{};
 const inf=p=>(p&&p.aid!==undefined&&sq[p.aid])||{};
 const everyone=[h,a].flatMap(t=>[...arr(t?.xi),...arr(t?.subs)]);
 const has={overview:true,age:everyone.some(p=>inf(p).age),height:everyone.some(p=>inf(p).height),rating:everyone.some(p=>Number(p.rating)>0)};
 const views=LU_VIEWS.filter(([k])=>has[k]);
 if(!has[mcLuView])mcLuView='overview';
 const chips=views.length>1?'<div class="chips sub">'+views.map(([k,l])=>'<button type="button" class="chip'+(mcLuView===k?' active':'')+'" data-luv="'+k+'">'+l+'</button>').join('')+'</div>':'';
 const unconfirmed=(h&&h.confirmed===false)||(a&&a.confirmed===false);
 const pre=(unconfirmed?'<p class="muted small center">Predicted lineups — the clubs haven’t confirmed them yet.</p>':'')+(isUpcoming(m)&&has.rating?'<p class="muted small center">Rating badges show each player’s average rating this season.</p>':'');
 if(mcLuView!=='overview'){
  const val=p=>mcLuView==='age'?inf(p).age:mcLuView==='height'?inf(p).height:Number(p.rating)>0?Number(p.rating):null;
  const show=p=>{const v=val(p);if(v===null||v===undefined||v==='')return '–';return mcLuView==='rating'?ratingBadge(v):mcLuView==='height'?esc(v)+' cm':esc(v)+' yrs'};
  const avg=list=>{const vs=list.map(val).filter(v=>Number(v)>0).map(Number);return vs.length?(vs.reduce((x,y)=>x+y,0)/vs.length):null};
  const fmtAvg=v=>v===null?'–':mcLuView==='rating'?v.toFixed(2):mcLuView==='height'?Math.round(v)+' cm':v.toFixed(1)+' yrs';
  const teamCard=(t,name,lg)=>{if(!t)return '';const xi=arr(t.xi),subs=arr(t.subs);
   const li=p=>'<li>'+playerImg(p,'b-img')+'<i class="b-no">'+esc(p.number??'')+'</i><span class="b-nm">'+esc(p.name||'')+'<small>'+esc(inf(p).pos||p.pos||'')+(inf(p).nation?' · '+esc(inf(p).nation):'')+'</small></span><span class="lv">'+show(p)+'</span></li>';
   return '<div class="card-box lu-list"><h3>'+logo(lg,name)+esc(name)+'<span class="avg">Starting XI avg <b>'+fmtAvg(avg(xi))+'</b></span></h3><h4>Starting XI</h4><ul class="b-list">'+xi.map(li).join('')+'</ul>'+(subs.length?'<h4>Substitutes</h4><ul class="b-list">'+subs.map(li).join('')+'</ul>':'')+'</div>'};
  return chips+pre+teamCard(h,m._home,m._homeLogo||d?.logos?.home)+teamCard(a,m._away,m._awayLogo||d?.logos?.away);
 }
 const head=side=>{const t=side==='home'?h:a,name=side==='home'?m._home:m._away;const lg=side==='home'?(m._homeLogo||d?.logos?.home):(m._awayLogo||d?.logos?.away);return '<div class="pitch-label '+(side==='home'?'top':'bottom')+'">'+logo(lg,name)+'<b>'+esc(name)+'</b>'+(t?.formation?'<span>'+esc(t.formation)+'</span>':'')+'</div>'};
 const coaches=(h?.coach||a?.coach)?'<div class="card-box coaches"><h3>Coaches</h3><div class="coach-row"><span>'+esc(h?.coach||'–')+'<small>'+esc(m._home)+'</small></span><span>'+esc(a?.coach||'–')+'<small>'+esc(m._away)+'</small></span></div></div>':'';
 return chips+pre+
  '<div class="pitch" aria-label="Starting lineups on a pitch">'+head('home')+pitchHTML(h,'home')+'<div class="pitch-mid"></div>'+pitchHTML(a,'away')+head('away')+'</div>'+
  subsListHTML(m,d)+'<div class="card-box benches">'+benchHTML(h,m._home)+benchHTML(a,m._away)+'</div>'+coaches;
}
function statRow(s){
 const h=Math.max(0,Number(s.home)||0),a=Math.max(0,Number(s.away)||0),tot=h+a,hp=tot?Math.round(1000*h/tot)/10:50;
 return '<div class="stat"><div class="stat-row"><b class="'+(h>a?'lead':'')+'">'+esc(s.ht??s.home)+'</b><span>'+esc(s.label)+'</span><b class="'+(a>h?'lead':'')+'">'+esc(s.at??s.away)+'</b></div><div class="bars"><i class="bh'+(h>=a&&tot?' lead':'')+'" style="width:'+hp+'%"></i><i class="ba'+(a>=h&&tot?' lead':'')+'" style="width:'+(100-hp)+'%"></i></div></div>';
}
function findStat(groups,re){for(const g of groups)for(const it of g.items)if(re.test(it.label))return it;return null}
function shotsGraphic(groups){
 const on=findStat(groups,/^shots on (target|goal)$/i),off=findStat(groups,/^shots off (target|goal)$/i),blk=findStat(groups,/^(blocked shots|shots blocked)$/i),tot=findStat(groups,/^total shots$/i);
 const xg=findStat(groups,/^expected goals( \(xg\))?$/i),xgot=findStat(groups,/expected goals on target|xgot/i);
 if(!on&&!tot)return '';
 const cell=(it,side)=>it?esc(side==='h'?(it.ht??it.home):(it.at??it.away)):'–';
 return '<div class="card-box shots"><h3>Shots</h3><div class="goal-viz"><div class="gv-side"><b>'+cell(on,'h')+'</b><small>on target</small></div><div class="gv-frame" aria-hidden="true"><span class="gv-net"></span><span class="gv-h" style="--n:'+Math.min(10,Number(on?.home)||0)+'"></span><span class="gv-a" style="--n:'+Math.min(10,Number(on?.away)||0)+'"></span></div><div class="gv-side"><b>'+cell(on,'a')+'</b><small>on target</small></div></div>'+
  '<dl class="gv-rows">'+[['Total shots',tot],['Off target',off],['Blocked',blk],['xG',xg],['xGOT',xgot]].filter(x=>x[1]).map(([l,it])=>'<div><dd>'+cell(it,'h')+'</dd><dt>'+l+'</dt><dd>'+cell(it,'a')+'</dd></div>').join('')+'</dl></div>';
}
function statsHTML(m,d,pending){
 const periods=d?.statPeriods||{};
 const groups=(mcStatPeriod!=='ALL'&&periods[mcStatPeriod])?periods[mcStatPeriod]:arr(d?.statGroups);
 if(!groups.length)return note(m,pending,'Statistics appear once the match starts.','No source has published statistics for this match yet.');
 const chips=[['ALL','Match'],['1ST','1st half'],['2ND','2nd half']].filter(([k])=>k==='ALL'||periods[k]);
 return (chips.length>1?'<div class="chips sub">'+chips.map(([k,l])=>'<button type="button" class="chip'+(mcStatPeriod===k?' active':'')+'" data-statp="'+k+'">'+l+'</button>').join('')+'</div>':'')+
  '<div class="stat-head card-box"><span>'+logo(m._homeLogo||d?.logos?.home,m._home)+esc(m._home)+'</span><span>'+esc(m._away)+logo(m._awayLogo||d?.logos?.away,m._away)+'</span></div>'+
  shotsGraphic(groups)+groups.map(g=>'<div class="card-box st-group"><h3>'+esc(g.name)+'</h3>'+g.items.map(statRow).join('')+'</div>').join('');
}
const PL_COLS=[['rating','Rating'],['min','Min'],['goals','G'],['assists','A'],['shots','Shots'],['xg','xG'],['xa','xA'],['passes','Passes'],['touches','Touches'],['tackles','Tkl'],['saves','Saves']];
function playersHTML(m,d,pending){
 const all=arr(d?.playerStats);
 if(!all.length)return note(m,pending,'Player statistics appear once the match starts.','No source has published player statistics for this match.');
 const list=(mcPlayerSide==='all'?all:all.filter(p=>p.side===mcPlayerSide)).slice().sort((a,b)=>(Number(b.rating)||0)-(Number(a.rating)||0)||(Number(b.min)||0)-(Number(a.min)||0));
 const cols=PL_COLS.filter(([k])=>all.some(p=>p[k]!==null&&p[k]!==undefined&&p[k]!==0&&p[k]!==''));
 const val=(p,k)=>{const v=p[k];if(v===null||v===undefined||v==='')return '–';if(k==='rating')return ratingBadge(v)||'–';if(k==='xg'||k==='xa')return esc(Number(v).toFixed(2));if(k==='passes')return esc((p.passesOk??'')+(p.passesOk!==null&&p.passesOk!==undefined?'/':'')+v);return esc(v)};
 const chips=[['all','All'],['home',m._home],['away',m._away]];
 return '<div class="chips sub">'+chips.map(([k,l])=>'<button type="button" class="chip'+(mcPlayerSide===k?' active':'')+'" data-pside="'+k+'">'+esc(l)+'</button>').join('')+'</div>'+
  '<div class="card-box pl-box"><div class="pl-scroll"><table class="pl-table"><thead><tr><th class="pl-name">Player</th>'+cols.map(([,l])=>'<th>'+l+'</th>').join('')+'</tr></thead><tbody>'+
  list.map(p=>'<tr><td class="pl-name">'+playerImg(p,'pl-img')+'<span><b>'+esc(p.name||'')+'</b><small>'+esc(p.side==='home'?m._home:m._away)+(p.pos?' · '+esc(p.pos):'')+'</small></span></td>'+cols.map(([k])=>'<td>'+val(p,k)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></div>';
}
function shortTeam(n){const w=String(n||'').split(/\s+/);return w.find(x=>x.length>=3&&!/^(fc|ac|sc|cf|cd|club|real|sporting|athletic|women|queens|angels|united|city|al|el|the|de|la)$/i.test(x))||w[0]||''}
function shortLeague(l){const s=String(l||'');return s.length>30?s.slice(0,29)+'…':s}
function histRow(g,team){
 const r=team?resultFor(g,team):null,fin=Number.isFinite(Number(g.hs))&&Number.isFinite(Number(g.as));
 const hw=fin&&(g.hs>g.as||(g.hs===g.as&&g.winner==='home')),aw=fin&&(g.as>g.hs||(g.hs===g.as&&g.winner==='away'));
 return '<li class="hrow"><span class="h-date">'+esc(fmt(g.date,{day:'2-digit',month:'2-digit',year:'2-digit'}))+'<small>'+esc(shortLeague(g.league))+'</small></span><span class="h-teams"><span class="'+(hw?'win':'')+'">'+logo(g.homeLogo,g.home)+'<i>'+esc(g.home)+'</i></span><span class="'+(aw?'win':'')+'">'+logo(g.awayLogo,g.away)+'<i>'+esc(g.away)+'</i></span></span><span class="h-score"><b>'+(fin?esc(g.hs):'')+'</b><b>'+(fin?esc(g.as):'')+'</b></span>'+(team?'<span class="wdl '+(r||'').toLowerCase()+'">'+(r||'–')+'</span>':'')+'</li>';
}
function h2hSection(key,title,list,team,emptyText){
 if(!list.length)return emptyText?'<div class="card-box h2h-sec"><h3>'+esc(title)+'</h3><p class="muted">'+esc(emptyText)+'</p></div>':'';
 const n=mcMore[key]||5;
 return '<div class="card-box h2h-sec"><h3>'+esc(title)+'</h3><ul class="h2h-list">'+list.slice(0,n).map(g=>histRow(g,team)).join('')+'</ul>'+(list.length>n?'<button type="button" class="more-btn" data-more="'+key+'">Show more matches</button>':'')+'</div>';
}
function h2hHTML(m,d,pending){
 const H=arr(d?.history?.home),A=arr(d?.history?.away);
 const meet=arr(d?.h2h).map(g=>{const [x,y]=String(g.score||'').split('-').map(Number);return {...g,hs:x,as:y}}).filter(g=>Number.isFinite(g.hs)&&Number.isFinite(g.as));
 if(!H.length&&!A.length&&!meet.length)return pending?SKEL:'<div class="card-box"><p class="muted">No results for these teams have been published by our sources yet.</p></div>';
 const v=mcH2H;
 const chips='<div class="chips sub">'+[['overall','Overall'],['home',shortTeam(m._home)+' – Home'],['away',shortTeam(m._away)+' – Away']].map(([k,l])=>'<button type="button" class="chip'+(v===k?' active':'')+'" data-h2hv="'+k+'">'+esc(l)+'</button>').join('')+'</div>';
 const fh=v==='away'?null:(v==='home'?H.filter(g=>isHomeIn(g,m._home)):H);
 const fa=v==='home'?null:(v==='away'?A.filter(g=>!isHomeIn(g,m._away)):A);
 const fm=v==='home'?meet.filter(g=>sideOf(g.home,m._home,m._away)==='home'):v==='away'?meet.filter(g=>sideOf(g.away,m._home,m._away)==='away'):meet;
 let sum='';
 if(fm.length){
  let hw=0,dr=0,aw=0;
  for(const g of fm){if(g.hs===g.as&&!g.winner)dr++;else{const win=g.hs>g.as||g.winner==='home'?g.home:g.away;if(sideOf(win,m._home,m._away)==='home')hw++;else aw++}}
  sum='<div class="card-box"><div class="h2h-sum"><div><b>'+hw+'</b><small>'+esc(m._home)+' wins</small></div><div><b>'+dr+'</b><small>Draws</small></div><div><b>'+aw+'</b><small>'+esc(m._away)+' wins</small></div></div></div>';
 }
 const sfx=v==='home'?' (home)':v==='away'?' (away)':'';
 return chips+sum+
  (fh?h2hSection('h_'+v,'Last matches: '+m._home+sfx,fh,m._home,'No recent '+(v==='home'?'home ':'')+'results published for this team.'):'')+
  (fa?h2hSection('a_'+v,'Last matches: '+m._away+sfx,fa,m._away,'No recent '+(v==='away'?'away ':'')+'results published for this team.'):'')+
  h2hSection('m_'+v,'Head-to-head matches',fm,null,'These teams have not met in the data our sources hold — each team’s latest results are shown above.')+
  (d?.historySrc?'<p class="muted small center">Results: '+esc(d.historySrc)+'</p>':'');
}
function cupHTML(m,d){
 return arr(d?.cup).map((r,i)=>'<div class="card-box"><h3>'+esc(m._league)+' · '+esc(r.name)+'</h3><ul class="cup-list">'+r.games.map(g=>{
  const cur=isFixtureOf(g,m._home,m._away);
  const sc=g.hs!==null&&g.as!==null&&(g.finished||g.live);
  const hw=g.winner==='home'||(sc&&g.finished&&g.hs>g.as),aw=g.winner==='away'||(sc&&g.finished&&g.as>g.hs);
  return '<li class="'+(cur?'cur':'')+'"><span class="cup-when">'+(g.live?'<b class="live-txt">Live</b>':esc(fmt(g.date,{day:'numeric',month:'short'})))+'<small>'+(sc?(g.finished?esc(g.status||'FT'):''):esc(hhmm(g.date)))+'</small></span><span class="h-teams"><span class="'+(hw?'win':'')+'">'+logo(g.homeLogo,g.home)+'<i>'+esc(g.home)+'</i></span><span class="'+(aw?'win':'')+'">'+logo(g.awayLogo,g.away)+'<i>'+esc(g.away)+'</i></span></span><span class="h-score"><b>'+(sc?esc(g.hs):'')+'</b><b>'+(sc?esc(g.as):'')+'</b></span>'+(g.pens?'<small class="pens">pens '+esc(g.pens[0])+'–'+esc(g.pens[1])+'</small>':'')+'</li>'}).join('')+'</ul></div>').join('');
}
function tableHTML(m,d,pending){
 const t=d?.table;
 if(t&&arr(t.rows).length){
  const mark=n=>sameTeam(n,m._home)||sameTeam(n,m._away);
  return '<div class="card-box"><h3>'+esc(t.name||m._league)+'</h3>'+standingsTable(t.rows.map(r=>({position:r.pos,team:{name:r.team,logo:r.logo},played:r.p,won:r.w,drawn:r.d,lost:r.l,goal_difference:(Number(r.gd)>0?'+':'')+r.gd,points:r.pts})),mark)+'</div>'+cupHTML(m,d);
 }
 if(arr(d?.cup).length)return cupHTML(m,d);
 return pending?SKEL:'<div class="card-box"><p class="muted">No table has been published for this competition.</p></div>';
}

// ---------- in-app video player (official clips only) ----------
// Each clip is checked with YouTube's oEmbed endpoint first (embedding allowed?), then played with
// the YouTube IFrame API on youtube-nocookie.com. If the player still reports an error (101/150:
// blocked in this country or not embeddable), the next official clip plays instead.
const embCache=lsGet('emb')||{};
function markEmb(id,ok){embCache[id]={ok,t:Date.now()};const ks=Object.keys(embCache);if(ks.length>400)ks.sort((a,b)=>embCache[a].t-embCache[b].t).slice(0,100).forEach(k=>delete embCache[k]);lsSet('emb',embCache)}
const knownBad=id=>!!embCache[id]&&embCache[id].ok===false&&Date.now()-embCache[id].t<24*3600e3;
async function checkEmbeddable(id){
 const safe=safeYoutubeId(id);if(!safe)return false;
 const c=embCache[safe];if(c&&Date.now()-c.t<24*3600e3)return c.ok;
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),6000);
 try{
  const r=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+safe),{signal:ctrl.signal});
  if(r.ok){markEmb(safe,true);return true}
  if(r.status===401||r.status===403||r.status===404){markEmb(safe,false);return false}
 }catch(e){}finally{clearTimeout(timer)}
 return null;
}
let ytReady=null;
function loadYT(){
 if(window.YT&&window.YT.Player)return Promise.resolve(window.YT);
 if(ytReady)return ytReady;
 ytReady=new Promise((res,rej)=>{
  const prev=window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady=()=>{if(typeof prev==='function')prev();res(window.YT)};
  const s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';s.async=true;
  s.onerror=()=>{ytReady=null;rej(new Error('YouTube player unavailable'))};
  document.head.appendChild(s);
  setTimeout(()=>{if(!(window.YT&&window.YT.Player)){ytReady=null;rej(new Error('YouTube player timeout'))}},10000);
 });
 return ytReady;
}
const ytPlayers=new WeakMap();
function stopPlayer(box){if(!box)return;box._token=null;const p=ytPlayers.get(box);if(p){try{p.destroy()}catch(e){}ytPlayers.delete(box)}box.innerHTML=''}
async function mountPlayer(box,queue,opts={}){
 if(!box)return;
 stopPlayer(box);
 const token={};box._token=token;
 const list=queue.filter(v=>v&&safeYoutubeId(v.id)&&!knownBad(v.id));
 let i=0;
 box.innerHTML='<div class="yt-loading"><i></i></div>';
 const show=async v=>{
  if(opts.onPlay)opts.onPlay(v);
  box.innerHTML='<div class="yt-holder"></div>';
  const holder=box.firstChild;
  try{
   const YT=await loadYT();
   if(box._token!==token)return;
   const p=new YT.Player(holder,{host:'https://www.youtube-nocookie.com',videoId:safeYoutubeId(v.id),width:'100%',height:'100%',
    playerVars:{rel:0,modestbranding:1,playsinline:1,autoplay:opts.autoplay?1:0,iv_load_policy:3,fs:1,origin:location.origin},
    events:{onError:()=>{markEmb(v.id,false);if(box._token===token)next()}}});
   ytPlayers.set(box,p);
  }catch(e){
   if(box._token!==token)return;
   holder.outerHTML='<iframe src="'+esc(youtubeEmbedUrl(safeYoutubeId(v.id),!!opts.autoplay))+'" title="'+esc(v.title)+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  }
 };
 const next=async()=>{
  const old=ytPlayers.get(box);if(old){try{old.destroy()}catch(e){}ytPlayers.delete(box)}
  while(i<list.length){
   const v=list[i++];
   const ok=await checkEmbeddable(v.id);
   if(box._token!==token)return;
   if(ok===false)continue;
   return show(v);
  }
  box.innerHTML='';
  if(opts.onEmpty)opts.onEmpty();
 };
 await next();
}
function videoCard(v,inline){
 const id=safeYoutubeId(v.id),thumb=safeHttpUrl(v.thumb);if(!id)return '';
 return '<button type="button" class="vid'+(inline?' inline':'')+'" data-video="'+esc(id)+'" data-title="'+esc(v.title)+'"><span class="vid-thumb">'+(thumb?'<img src="'+esc(thumb)+'" alt="" loading="lazy" decoding="async" width="320" height="180">':'')+'<i class="play">▶</i></span><span class="vid-meta"><b>'+esc(v.title)+'</b><small>'+esc(v.channel)+(v.published?' · '+esc(fmt(v.published,{day:'numeric',month:'short'})):'')+'</small></span></button>';
}
let hlPromise=null,hlLoadedAt=0;
function loadHighlights(force){
 const cached=lsGet('highlights');
 if(!force&&hlPromise&&Date.now()-hlLoadedAt<20*60e3)return hlPromise;
 if(!force&&cached&&Date.now()-cached.t<30*60e3){hlLoadedAt=Date.now();hlPromise=Promise.resolve(cached.videos);return hlPromise}
 hlLoadedAt=Date.now();
 hlPromise=Promise.allSettled(HIGHLIGHT_CHANNELS.map(([id,name])=>getText('/yt/'+id,10000).then(x=>parseYouTubeFeed(x,name)))).then(rs=>{
  const vids=rs.filter(r=>r.status==='fulfilled').flatMap(r=>r.value).filter(isHighlightVideo).filter((v,i,all)=>all.findIndex(x=>x.id===v.id)===i).sort((a,b)=>Date.parse(b.published||0)-Date.parse(a.published||0));
  if(vids.length)lsSet('highlights',{t:Date.now(),videos:vids.slice(0,150)});
  else if(cached)return cached.videos;
  return vids;
 });
 return hlPromise;
}
let mcVideos=[];
async function renderMatchVideos(m){
 const box=$('#mcContent');
 box.innerHTML='<div class="card-box"><div class="player-frame inline sk-video"></div><div class="sk-row"></div></div>';
 const vids=findMatchVideos(await loadHighlights(),m).filter(v=>!knownBad(v.id));
 if(currentMatch!==m||mcTab!=='highlights')return;
 mcVideos=vids;
 const empty='<div class="card-box"><p class="muted">'+(isUpcoming(m)||m._live?'Highlights appear here after the match, once an official league or broadcaster channel publishes them.':'No official highlight clip that plays here has been published for this match yet.')+'</p><button type="button" class="btn ghost" data-tab-go="highlights">Browse all highlights</button></div>';
 if(!vids.length){box.innerHTML=empty;return}
 box.innerHTML='<div class="card-box"><div class="player-frame inline" id="mcVideo"></div><p class="vid-caption" id="mcVideoCap"></p><div class="vid-list" id="mcVidList"></div></div>';
 const list=v=>{$('#mcVidList').innerHTML=mcVideos.filter(x=>x.id!==v.id&&!knownBad(x.id)).map(x=>videoCard(x,true)).join('')};
 mountPlayer($('#mcVideo'),vids,{autoplay:false,onPlay:v=>{$('#mcVideoCap').innerHTML='<b>'+esc(v.title)+'</b><small>'+esc(v.channel)+' · official channel</small>';list(v)},onEmpty:()=>{if(currentMatch===m)box.innerHTML=empty}});
}
function tabHas(m,d){
 const L=d?.lineups;
 return {summary:true,
  lineups:!!(L&&(arr(L.home?.xi).length||arr(L.away?.xi).length||arr(L.home?.subs).length||arr(L.away?.subs).length)),
  stats:arr(d?.statGroups).length>0,players:!isUpcoming(m)&&arr(d?.playerStats).length>0,
  h2h:arr(d?.h2h).length>0||arr(d?.history?.home).length>0||arr(d?.history?.away).length>0,
  table:!!(d?.table&&arr(d.table.rows).length)||arr(d?.cup).length>0,
  highlights:arr(m._vids).length>0};
}
const tabHasData=(m,d,k)=>!!tabHas(m,d)[k];
function availTabs(m,d){
 const has=tabHas(m,d);
 return MC_TABS.filter(([k])=>has[k]||k===mcTab).map(([k,l])=>[k,k==='table'&&!(d?.table&&arr(d.table.rows).length)&&arr(d?.cup).length?'Cup':l]);
}
function tabsHTML(m,d){return '<nav class="mc-tabs" role="tablist">'+availTabs(m,d).map(([k,l])=>'<button type="button" role="tab" class="mc-tab'+(mcTab===k?' active':'')+'" data-mctab="'+k+'" aria-selected="'+(mcTab===k)+'">'+l+'</button>').join('')+'</nav>'}
function renderMcContent(m,d,pending){
 const box=$('#mcContent');if(!box)return;
 if(mcTab==='highlights'){if(box.dataset.tab!=='highlights'){box.dataset.tab='highlights';renderMatchVideos(m)}return}
 if(box.dataset.tab==='highlights')stopPlayer($('#mcVideo'));
 const html=mcTab==='summary'?summaryHTML(m,d,pending):mcTab==='lineups'?lineupsHTML(m,d,pending):mcTab==='stats'?statsHTML(m,d,pending):mcTab==='players'?playersHTML(m,d,pending):mcTab==='h2h'?h2hHTML(m,d,pending):tableHTML(m,d,pending);
 if(box.dataset.tab===mcTab&&box._html===html)return;
 // Keep the height while swapping content so the sheet does not jump.
 box.style.minHeight=box.offsetHeight+'px';
 box.innerHTML=html;box._html=html;
 if(box.dataset.tab!==mcTab){box.dataset.tab=mcTab;box.classList.remove('fade');void box.offsetWidth;box.classList.add('fade')}
 requestAnimationFrame(()=>{box.style.minHeight=''});
}
function renderMatchCentre(m,d,pending){
 const body=$('#matchDetail');
 const mid=String(m._id||m._slug||'');
 if(body.dataset.mid!==mid||!$('#mcContent')){
  body.dataset.mid=mid;
  body.innerHTML='<div id="mcScore"></div><nav class="mc-tabs" role="tablist"></nav><div class="mc-content" id="mcContent"></div><p class="detail-source" id="mcSource"></p>';body._nav='';
 }
 if(!pending&&mcTab!=='summary'&&mcTab!=='highlights'&&!tabHasData(m,d,mcTab))mcTab='summary';
 const nav=tabsHTML(m,d);if(body._nav!==nav){const old=body.querySelector('.mc-tabs');const sl=old?old.scrollLeft:0;old.outerHTML=nav;body._nav=nav;const nn=body.querySelector('.mc-tabs');if(nn)nn.scrollLeft=sl}
 $('#mcScore').innerHTML=scoreboardHTML(m,d);
 renderMcContent(m,d,pending);
 const extraSrc=[d?.historySrc&&d.historySrc!==d?.source?'results '+d.historySrc:'',arr(d?.articles).length||arr(d?.news).length?'news thenwfl.com (official)':''].filter(Boolean);
 $('#mcSource').innerHTML=(d?.source?'Data: '+esc(d.source)+(extraSrc.length?' · '+esc(extraSrc.join(' · ')):'')+' · ':'')+'<a href="https://sportscore.com/" rel="noopener noreferrer">Powered by SportScore</a>';
}
function switchTab(tab){
 if(!currentMatch)return;
 mcTab=tab;
 const btn=document.querySelector('.mc-tab[data-mctab="'+tab+'"]');if(btn)btn.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'});
 renderMatchCentre(currentMatch,currentMatch._detail,mcPending);
}
async function openMatch(id){
 const safe=safeMatchId(id);if(!safe){closeMatch(true);return}
 const m=findMatch(safe);
 if(!m){closeMatch(true);return}
 const same=currentMatch===m&&!$('#matchModal').hidden;
 currentMatch=m;
 if(!same){mcTab='summary';mcStatPeriod='ALL';mcPlayerSide='all';mcH2H='overall';mcLuView='overview';mcMore={};$('#matchDetail').dataset.mid='';
  if(m._vids===undefined&&!isUpcoming(m))loadHighlights().then(async feed=>{const vs=findMatchVideos(feed,m).filter(v=>!knownBad(v.id)).slice(0,6);const ok=await Promise.all(vs.map(v=>checkEmbeddable(v.id).catch(()=>true)));m._vids=vs.filter((v,i)=>ok[i]);if(currentMatch===m)renderMatchCentre(m,m._detail||null,mcPending)}).catch(()=>{m._vids=[]})}
 $('#matchModal').hidden=false;document.body.classList.add('modal-open');
 $('#mcTitle').textContent=m._home+' v '+m._away;
 const fk=favKey(m);$('#mcStar').classList.toggle('on',favMatches.has(fk));$('#mcStar').setAttribute('aria-pressed',String(favMatches.has(fk)));
 mcPending=true;
 renderMatchCentre(m,m._detail||null,true);
 const d=await fetchDetail(m,partial=>{if(currentMatch===m&&mcPending){m._detail=partial;renderMatchCentre(m,partial,true)}});
 if(currentMatch!==m)return;
 m._detail=d;mcPending=false;
 renderMatchCentre(m,d,false);
}
function closeMatch(fromHash){
 stopPlayer($('#mcVideo'));
 $('#matchModal').hidden=true;document.body.classList.remove('modal-open');currentMatch=null;$('#matchDetail').dataset.mid='';
 if(!fromHash&&location.hash.startsWith('#match/'))history.back();
}
function route(){
 const h=location.hash;
 if(h.startsWith('#match/')){try{openMatch(decodeURIComponent(h.slice(7)))}catch(e){closeMatch(true)}}
 else if(!$('#matchModal').hidden)closeMatch(true);
}

// ---------- video popup ----------
function playVideo(id,title,queue){
 if(!safeYoutubeId(id))return;
 const q=arr(queue).length?queue:[{id,title}];
 const at=q.findIndex(v=>v.id===id);
 const ordered=at>0?[...q.slice(at),...q.slice(0,at)]:q;
 $('#videoTitle').textContent=title||'';
 $('#videoPlayer').hidden=false;document.body.classList.add('modal-open');
 mountPlayer($('#videoFrame'),ordered.slice(0,12),{autoplay:true,onPlay:v=>{$('#videoTitle').textContent=v.title||''},onEmpty:()=>{$('#videoFrame').innerHTML='<div class="vid-empty">No official clip can play here right now.</div>'}});
}
function closeVideo(){stopPlayer($('#videoFrame'));$('#videoPlayer').hidden=true;if($('#matchModal').hidden)document.body.classList.remove('modal-open')}

// ---------- highlights view ----------
const HL_FILTERS=[['all','All'],['premier league|epl','Premier League'],['la ?liga|copa del rey','Spain'],['serie a|coppa italia','Italy'],['bundesliga|dfb','Germany'],['ligue 1','France'],['champions league|europa|conference|uefa','UEFA'],['carabao|fa cup|efl','English cups'],['world cup|fifa|afcon|africa','International']];
async function renderHighlights(){
 $('#hlChips').innerHTML=HL_FILTERS.map(([k,l])=>'<button type="button" class="chip'+(state.hlFilter===k?' active':'')+'" data-hl="'+esc(k)+'">'+esc(l)+'</button>').join('');
 const grid=$('#hlGrid');
 if(!grid.children.length||grid.querySelector('.sk-card'))grid.innerHTML='<div class="sk-card"></div>'.repeat(6);
 const vids=await loadHighlights();
 const list=(state.hlFilter==='all'?vids:vids.filter(v=>new RegExp(state.hlFilter,'i').test(v.title+' '+v.channel))).filter(v=>!knownBad(v.id)).slice(0,60);
 state.hlList=list;
 grid.innerHTML=list.length?list.map(v=>videoCard(v)).join(''):'<div class="empty"><span>▶</span><h3>No highlights here yet</h3><p>Official channels publish highlights shortly after matches end.</p></div>';
 // Quietly drop clips whose owners don't allow them to play inside other sites.
 const filter=state.hlFilter;let idx=0;
 const worker=async()=>{while(idx<Math.min(list.length,30)){const v=list[idx++];const ok=await checkEmbeddable(v.id);if(ok===false&&state.hlFilter===filter){const card=grid.querySelector('.vid[data-video="'+CSS.escape(v.id)+'"]');if(card)card.remove();state.hlList=state.hlList.filter(x=>x.id!==v.id)}}};
 Promise.all([worker(),worker(),worker(),worker()]).catch(()=>{});
}

// ---------- tables view ----------
const ESPN_LEAGUES={'premier-league':'eng.1','la-liga':'esp.1','serie-a':'ita.1','bundesliga':'ger.1','ligue-1':'fra.1','uefa-champions-league':'uefa.champions','npfl':'nga.1','saudi-pro-league':'ksa.1'};
function standingsTable(rows,mark=()=>false){
 return '<div class="table-scroll"><table class="league-table"><thead><tr><th>#</th><th class="club">Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>'+rows.map((r,i)=>{const name=first(r.team?.name,r.team_name,r.name,'Team');return '<tr class="'+(mark(name)?'mark':'')+'"><td>'+esc(first(r.position,r.rank,i+1))+'</td><td class="club">'+(safeHttpUrl(r.team?.logo)?'<img '+imgAttrs(r.team.logo,40)+' alt="" width="18" height="18" loading="lazy" decoding="async">':'')+esc(name)+'</td><td>'+esc(first(r.played,'—'))+'</td><td>'+esc(first(r.won,'—'))+'</td><td>'+esc(first(r.drawn,'—'))+'</td><td>'+esc(first(r.lost,'—'))+'</td><td>'+esc(first(r.goal_difference,'—'))+'</td><td><b>'+esc(first(r.points,'—'))+'</b></td></tr>'}).join('')+'</tbody></table></div>';
}
async function loadStandings(slug){
 const panel=$('#standingsPanel');panel.innerHTML='<div class="sk-row"></div>'.repeat(6);
 let rows=[],label='';
 try{const raw=await cachedJSON(SPORT+'/standings/?sport=football&slug='+encodeURIComponent(slug),30*60e3);const data=raw.standings||raw.table||raw.data?.standings||raw.data||[];rows=arr(data);if(rows.length)label='SportScore'}catch(e){}
 if(!rows.length&&ESPN_LEAGUES[slug]){try{rows=espnStandingsRows(await cachedJSON('https://site.api.espn.com/apis/v2/sports/soccer/'+ESPN_LEAGUES[slug]+'/standings',30*60e3));label='ESPN'}catch(e){}}
 if(slug!==state.standingsSlug)return;
 panel.innerHTML=rows.length?standingsTable(rows)+'<p class="muted small">Table data: '+label+'</p>':'<div class="empty"><h3>Table unavailable</h3><p>This competition table was not returned by the data providers. No positions are estimated.</p></div>';
}
const refId=ref=>{const m=String(ref?.$ref||'').match(/\/(athletes|teams)\/(\d+)/);return m?m[2]:null};
async function loadScorers(slug){
 const panel=$('#scorersPanel');panel.innerHTML='<div class="sk-row"></div>'.repeat(5);
 const lg=ESPN_LEAGUES[slug];let rows=[];
 if(lg){
  const year=new Date().getUTCFullYear();
  for(const season of [year,year-1]){
   try{const raw=await cachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+season+'/types/1/leaders',6*3600e3);const cat=arr(raw.categories).find(c=>c.name==='goalsLeaders'||c.name==='goals');if(cat&&arr(cat.leaders).length){
    rows=await Promise.all(cat.leaders.slice(0,10).map(async(row,i)=>{let name='Player',team='';const aId=refId(row.athlete),tId=refId(row.team);
     try{if(aId)name=first((await cachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+season+'/athletes/'+aId,864e5)).displayName,name)}catch(e){}
     try{if(tId)team=first((await cachedJSON('https://sports.core.api.espn.com/v2/sports/soccer/leagues/'+lg+'/seasons/'+season+'/teams/'+tId,864e5)).displayName,'')}catch(e){}
     return {rank:i+1,name,team,goals:row.value}}));break}}catch(e){}
  }
 }
 if(slug!==state.standingsSlug)return;
 panel.innerHTML=rows.length?'<ol class="scorers">'+rows.map(r=>'<li><span class="rk">'+r.rank+'</span><span class="pl"><b>'+esc(r.name)+'</b><small>'+esc(r.team)+'</small></span><b class="gl">'+esc(r.goals)+'</b></li>').join('')+'</ol><p class="muted small">Scoring leaders: ESPN</p>':'<div class="empty"><h3>Top scorers unavailable</h3><p>No verified scoring list was returned for this competition.</p></div>';
}

// ---------- tabs ----------
function setTab(tab,opt={}){
 const prev=state.tab;state.tab=tab;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 const listTab=tab==='scores'||tab==='live'||tab==='favourites';
 $('#scoresView').hidden=!listTab;$('#highlightsView').hidden=tab!=='highlights';$('#tablesView').hidden=tab!=='tables';
 if(listTab){
  if(tab==='live')state.filter='live';
  else if(!opt.keepFilter&&state.filter==='live'&&(prev==='live'||tab==='favourites'))state.filter='all';
  syncFilterChips();renderList();
 }
 if(tab==='highlights')renderHighlights();
 if(tab==='tables'){loadStandings(state.standingsSlug);loadScorers(state.standingsSlug)}
 window.scrollTo({top:0,behavior:'smooth'});
}
function syncFilterChips(){document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter===state.filter))}

// ---------- events ----------
document.addEventListener('click',e=>{
 const t=e.target.closest('button,a');if(!t)return;
 if(t.dataset.star!==undefined){e.preventDefault();const k=t.dataset.star;favMatches.has(k)?favMatches.delete(k):favMatches.add(k);saveFavs();renderList();return}
 if(t.dataset.league!==undefined&&t.closest('#matchList')){e.preventDefault();const k=t.dataset.league;favLeagues.has(k)?favLeagues.delete(k):favLeagues.add(k);saveFavs();renderList();return}
 if(t.dataset.league!==undefined&&t.closest('#competitionTabs')){state.standingsSlug=t.dataset.league;document.querySelectorAll('#competitionTabs [data-league]').forEach(b=>b.classList.toggle('active',b===t));loadStandings(state.standingsSlug);loadScorers(state.standingsSlug);return}
 if(t.dataset.tab){setTab(t.dataset.tab);return}
 if(t.dataset.tabGo){closeMatch();setTab(t.dataset.tabGo);return}
 if(t.dataset.filter){const f=t.dataset.filter;
  if(state.tab==='live'){if(f!=='live'){state.filter=f;setTab('scores',{keepFilter:true})}return}
  if(f==='live'&&state.tab==='scores'){setTab('live');return}
  state.filter=f;syncFilterChips();renderList();window.scrollTo({top:0,behavior:'smooth'});return}
 if(t.dataset.date){selectDate(t.dataset.date);return}
 if(t.dataset.retry!==undefined){state.failed=false;loadDay();return}
 if(t.dataset.mctab&&currentMatch){switchTab(t.dataset.mctab);return}
 if(t.dataset.mcgo&&currentMatch){switchTab(t.dataset.mcgo);$('#matchDetail').scrollTo({top:0,behavior:'smooth'});return}
 if(t.dataset.statp&&currentMatch){mcStatPeriod=t.dataset.statp;renderMcContent(currentMatch,currentMatch._detail,mcPending);return}
 if(t.dataset.h2hv&&currentMatch){mcH2H=t.dataset.h2hv;renderMcContent(currentMatch,currentMatch._detail,mcPending);return}
 if(t.dataset.more&&currentMatch){mcMore[t.dataset.more]=(mcMore[t.dataset.more]||5)+10;renderMcContent(currentMatch,currentMatch._detail,mcPending);return}
 if(t.dataset.luv&&currentMatch){mcLuView=t.dataset.luv;renderMcContent(currentMatch,currentMatch._detail,mcPending);return}
 if(t.dataset.pside&&currentMatch){mcPlayerSide=t.dataset.pside;renderMcContent(currentMatch,currentMatch._detail,mcPending);return}
 if(t.dataset.video){e.preventDefault();const v={id:safeYoutubeId(t.dataset.video),title:t.dataset.title};if(!v.id)return;
  if(t.classList.contains('inline')&&$('#mcVideo')){const rest=mcVideos.filter(x=>x.id!==v.id);const full=mcVideos.find(x=>x.id===v.id)||v;mountPlayer($('#mcVideo'),[full,...rest],{autoplay:true,onPlay:x=>{$('#mcVideoCap').innerHTML='<b>'+esc(x.title)+'</b><small>'+esc(x.channel||'')+' · official channel</small>';$('#mcVidList').innerHTML=mcVideos.filter(y=>y.id!==x.id&&!knownBad(y.id)).map(y=>videoCard(y,true)).join('')}});$('#mcVideo').scrollIntoView({behavior:'smooth',block:'center'})}
  else playVideo(v.id,v.title,state.hlList);return}
 if(t.dataset.hl){state.hlFilter=t.dataset.hl;renderHighlights();return}
 if(t.id==='livePill'){setTab('live');return}
});
$('#closeMatch').addEventListener('click',()=>closeMatch());
$('#mcStar').addEventListener('click',()=>{if(!currentMatch)return;const k=favKey(currentMatch);favMatches.has(k)?favMatches.delete(k):favMatches.add(k);saveFavs();$('#mcStar').classList.toggle('on',favMatches.has(k));$('#mcStar').setAttribute('aria-pressed',String(favMatches.has(k)));renderList()});
$('#matchModal').addEventListener('click',e=>{if(e.target===$('#matchModal'))closeMatch()});
$('#closeVideo').addEventListener('click',closeVideo);
$('#videoPlayer').addEventListener('click',e=>{if(e.target===$('#videoPlayer'))closeVideo()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('#videoPlayer').hidden)closeVideo();else if(!$('#matchModal').hidden)closeMatch()}});
$('#matchSearch').addEventListener('input',e=>{state.query=String(e.target.value||'').slice(0,80);renderList()});
document.addEventListener('error',e=>{const img=e.target;if(img&&img.tagName==='IMG'&&(img.hasAttribute('data-orig')||img.hasAttribute('data-fb')))bkImgErr(img)},true);
window.addEventListener('hashchange',route);
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#installBtn').hidden=false});
$('#installBtn').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#installBtn').hidden=true}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(err=>console.warn('Service worker',err)));

// ---------- start ----------
$('#year').textContent=new Date().getFullYear();
renderDays();
loadDay().then(()=>{if(location.hash.startsWith('#match/'))route()});
if(location.hash.startsWith('#match/'))route();
function maybeRefresh(){
 if(document.visibilityState!=='visible'||state.loading||state.date!==today())return;
 if(Date.now()-state.lastRefresh>=60e3)loadDay();
}
setInterval(maybeRefresh,15e3);
document.addEventListener('visibilitychange',maybeRefresh);
// Refresh an open live match centre every 30 seconds (sources are cached for ~20 s while live).
setInterval(async()=>{
 if(!currentMatch||!currentMatch._live||document.visibilityState!=='visible'||mcPending)return;
 const key=currentMatch._id||currentMatch._slug;
 const fresh=state.matches.find(x=>(x._id||x._slug)===key)||currentMatch;
 const d=await fetchDetail(fresh);
 if(currentMatch&&(currentMatch._id||currentMatch._slug)===key){fresh._detail=d;currentMatch=fresh;renderMatchCentre(fresh,d,false)}
},30e3);
