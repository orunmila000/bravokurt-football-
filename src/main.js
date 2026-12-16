import '@fontsource-variable/inter';
import './style.css';
import {
 normalizeMatch as normalize, getMatchRows, utcDatesForWATDate, espnEventToMatch, espnStandingsRows,
 compactMatch, mergeMatchLists, competitionRank, countryForLeague, flagEmoji,
 espnSummaryToDetail, sportScoreDetailToDetail, combineDetails, lineupLines,
 HIGHLIGHT_CHANNELS, parseYouTubeFeed, isHighlightVideo, findMatchVideos, youtubeEmbedUrl, matchKey
} from './football-data.js';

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
function visibleMatches(){
 let list=state.matches;
 if(state.tab==='live'||state.filter==='live')list=list.filter(m=>m._live);
 else if(state.filter==='finished')list=list.filter(m=>m._finished);
 else if(state.filter==='upcoming')list=list.filter(isUpcoming);
 if(state.tab==='favourites')list=list.filter(m=>favMatches.has(favKey(m))||favLeagues.has(leagueKey(m)));
 const q=state.query.trim().toLowerCase();
 if(q)list=list.filter(m=>[m._home,m._away,m._league,m._country].some(v=>String(v||'').toLowerCase().includes(q)));
 return list;
}
// Team and league logos from the providers can be multi-megabyte PNGs; serve small WebP copies
// through the free wsrv.nl image proxy, falling back to the original file if the proxy fails.
function smallImg(src,px){
 const u=String(src||'');
 if(!/^https?:\/\//.test(u)||/^https?:\/\/(wsrv\.nl|images\.weserv\.nl)/.test(u))return u;
 return 'https://wsrv.nl/?url='+encodeURIComponent(u.replace(/^https?:\/\//,''))+'&w='+px+'&h='+px+'&fit=contain&output=webp&n=-1';
}
window.bkImgErr=function(img){
 const orig=img.getAttribute('data-orig');
 if(orig&&img.src!==orig){img.removeAttribute('data-orig');img.src=orig;return}
 const fb=img.getAttribute('data-fb');
 if(fb!==null){const sp=document.createElement('span');sp.className=img.className+' crest-fallback';sp.textContent=fb;img.replaceWith(sp)}else img.style.visibility='hidden';
};
const imgAttrs=(src,px)=>'src="'+esc(smallImg(src,px))+'" data-orig="'+esc(src)+'" onerror="bkImgErr(this)"';
function logo(src,name,cls='crest'){
 const initials=esc(String(name||'?').replace(/[^A-Za-z0-9 ]/g,'').split(' ').filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?');
 return src?'<img class="'+cls+'" '+imgAttrs(src,/big/.test(cls)?96:40)+' data-fb="'+initials+'" alt="" width="18" height="18" loading="lazy" decoding="async">':'<span class="'+cls+' crest-fallback">'+initials+'</span>';
}
function rowHTML(m){
 const st=statusInfo(m),fk=favKey(m),fav=favMatches.has(fk);
 const hasScore=m._hs!==undefined&&m._hs!==null&&m._as!==undefined&&m._as!==null&&!m._postponed;
 const hw=m._finished&&hasScore&&Number(m._hs)>Number(m._as),aw=m._finished&&hasScore&&Number(m._as)>Number(m._hs);
 const id=esc(m._id||m._slug||'');
 return '<div class="row'+(m._live?' is-live':'')+'"><button type="button" class="star'+(fav?' on':'')+'" data-star="'+esc(fk)+'" aria-pressed="'+fav+'" aria-label="'+(fav?'Remove from':'Add to')+' favourites">★</button>'+
  '<a class="row-link" href="#match/'+encodeURIComponent(m._id||m._slug||'')+'" data-id="'+id+'"><span class="st '+st.cls+'">'+(st.pulse?esc(st.text.replace('′',''))+'<i class="tick">′</i>':esc(st.text))+'</span>'+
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
 const title=state.tab==='live'?'Live matches':state.tab==='favourites'?'Your favourites':isToday?'Live football scores today':'Football scores · '+fmt(state.date+'T12:00:00Z',{weekday:'short',day:'numeric',month:'short'});
 $('#listTitle').textContent=title;
 $('#matchSummary').textContent=all.length?all.length+' matches · '+live+' live · '+all.filter(m=>m._finished).length+' finished · '+all.filter(isUpcoming).length+' upcoming':'';
 if(!all.length){
  if(state.loading){renderSkeleton();return}
  $('#matchList').innerHTML='<div class="empty"><span>⚽</span><h3>'+(state.failed?'Can’t reach the football feeds':'No matches on this day')+'</h3><p>'+(state.failed?'Check your connection. Saved scores appear here automatically next time.':'Try another day.')+'</p><button type="button" class="btn" data-retry>Retry</button></div>';
  return;
 }
 const list=visibleMatches();
 if(!list.length){
  $('#matchList').innerHTML='<div class="empty"><span>'+(state.tab==='favourites'?'★':'⚽')+'</span><h3>'+(state.tab==='favourites'?'No favourites on this day':state.query?'No match for “'+esc(state.query)+'”':'No matches in this view')+'</h3><p>'+(state.tab==='favourites'?'Tap the ★ on any match or league to pin it here.':state.filter==='live'||state.tab==='live'?'No match is live right now.':'Try another filter or day.')+'</p></div>';
  return;
 }
 const groups=groupMatches(list);
 $('#matchList').innerHTML=groups.map(g=>{
  const lf=favLeagues.has(g.key);
  const flag=g.countryLogo?'<img class="flag" '+imgAttrs(g.countryLogo,40)+' alt="" width="18" height="18" loading="lazy" decoding="async">':'<span class="flag emoji">'+flagEmoji(g.country)+'</span>';
  return '<section class="league"><header class="lg-head">'+flag+'<span class="lg-name"><small>'+esc(String(g.country||'World').toUpperCase())+'</small><b>'+esc(g.league)+'</b></span>'+(g.leagueLogo?'<img class="lg-logo" '+imgAttrs(g.leagueLogo,40)+' alt="" width="20" height="20" loading="lazy" decoding="async">':'')+'<button type="button" class="star'+(lf?' on':'')+'" data-league="'+esc(g.key)+'" aria-pressed="'+lf+'" aria-label="'+(lf?'Unpin':'Pin')+' '+esc(g.league)+'">★</button></header>'+g.matches.map(rowHTML).join('')+'</section>';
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
 }).join('')+'<label class="day cal" title="Pick a date"><small>Date</small><b>📅</b><input id="dateInput" type="date" value="'+state.date+'" aria-label="Pick a date"></label>';
 $('#dateInput').addEventListener('change',e=>{if(e.target.value)selectDate(e.target.value)});
 $('#dayStrip .day.active')?.scrollIntoView?.({block:'nearest',inline:'center'});
}
function selectDate(d){if(d===state.date)return;state.date=d;state.matches=[];renderDays();loadDay()}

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
 $('#sourceNote').innerHTML='Scores: <a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>'+(got.espn?', with ESPN':'')+'. Times in West Africa Time (WAT).'+(got.sport===null&&got.espn===null&&state.matches.length?' Showing saved scores — refresh failed.':'');
}

// ---------- match centre ----------
const detailCache=new Map();
let currentMatch=null,mcTab='summary';
function findMatch(id){return state.matches.find(m=>String(m._id||m._slug||'')===String(id))||(currentMatch&&String(currentMatch._id||currentMatch._slug)===String(id)?currentMatch:null)}
async function fetchDetail(m){
 const key=m._id||m._slug;
 const hit=detailCache.get(key);if(hit&&(!m._live||Date.now()-hit.t<45e3))return hit.d;
 const [espn,sport]=await Promise.all([
  m._espnId?getJSON(ESPN+'/summary?event='+encodeURIComponent(m._espnId)).then(espnSummaryToDetail).catch(e=>{console.warn('ESPN detail',e);return null}):null,
  m._slug&&m._source!=='ESPN'?getJSON(SPORT+'/match/?sport=football&slug='+encodeURIComponent(m._slug)).then(d=>sportScoreDetailToDetail(d.match||d.data||d)).catch(e=>{console.warn('SportScore detail',e);return null}):null
 ]);
 const d=combineDetails(espn,sport);
 detailCache.set(key,{t:Date.now(),d});
 return d;
}
function scoreboardHTML(m,d){
 const st=statusInfo(m);
 const hasScore=m._hs!==undefined&&m._hs!==null&&m._as!==undefined&&m._as!==null&&!m._postponed;
 const goals=side=>arr(d?.events).filter(e=>(e.kind==='goal'||e.kind==='own-goal')&&e.side===side).map(e=>'<li>'+esc(e.player||'Goal')+' '+esc(e.minute)+'′'+(e.kind==='own-goal'?' (OG)':'')+'</li>').join('');
 return '<div class="sb"><div class="sb-league">'+(m._countryLogo?'<img '+imgAttrs(m._countryLogo,32)+' alt="" width="16" height="16">':'<span>'+flagEmoji(m._country)+'</span>')+esc(String(m._country||'').toUpperCase())+' · '+esc(m._league)+'</div>'+
  '<div class="sb-main"><div class="sb-team">'+logo(m._homeLogo,m._home,'crest big')+'<b>'+esc(m._home)+'</b></div><div class="sb-score"><strong>'+(hasScore?esc(m._hs)+'<span>–</span>'+esc(m._as):'<span class="vs">'+esc(st.cls==='pre'?hhmm(m._date):'vs')+'</span>')+'</strong><em class="st '+st.cls+'">'+(st.pulse?esc(st.text.replace('′',''))+'<i class="tick">′</i>':esc(st.cls==='pre'?fmt(m._date,{weekday:'short',day:'numeric',month:'short'}):st.text))+'</em>'+(d?.ht?'<small>HT '+esc(d.ht)+'</small>':'')+'</div><div class="sb-team">'+logo(m._awayLogo,m._away,'crest big')+'<b>'+esc(m._away)+'</b></div></div>'+
  ((goals('home')||goals('away'))?'<div class="sb-goals"><ul>'+goals('home')+'</ul><span>⚽</span><ul class="r">'+goals('away')+'</ul></div>':'')+'</div>';
}
const KIND_ICON={goal:'⚽','own-goal':'⚽','pen-miss':'❌',yellow:'<i class="card y"></i>',red:'<i class="card r"></i>',sub:'<i class="sub">⇄</i>',var:'📺'};
function summaryHTML(m,d){
 const ev=arr(d?.events);
 const items=ev.length?'<ol class="timeline">'+ev.map(e=>e.kind==='ht'?'<li class="tl-ht">Half-time</li>':'<li class="tl '+(e.side||'mid')+'"><span class="tl-min">'+esc(e.minute)+'′</span><span class="tl-ico">'+(KIND_ICON[e.kind]||'•')+'</span><span class="tl-txt"><b>'+esc(e.player||e.label||'')+'</b>'+(e.extra?'<small>'+(e.kind==='sub'?'off: ':'assist: ')+esc(e.extra)+'</small>':e.kind==='own-goal'?'<small>own goal</small>':'')+'</span></li>').join('')+'</ol>':'<p class="muted">'+(isUpcoming(m)?'The match hasn’t started. Events appear here live.':'No event timeline was published for this match.')+'</p>';
 const info=[['Kick-off',m._date?fmt(m._date,{weekday:'short',day:'numeric',month:'short'})+' · '+hhmm(m._date)+' WAT':''],['Venue',first(d?.venue,m._venue)],['Referee',d?.referee],['Attendance',d?.attendance?Number(d.attendance).toLocaleString('en-GB'):'']].filter(x=>x[1]);
 return '<div class="card-box">'+items+'</div>'+(info.length?'<div class="card-box"><h3>Match info</h3><dl class="info">'+info.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></div>':'');
}
function pitchHTML(team,side){
 if(!team||!team.xi?.length)return '';
 const lines=lineupLines(team.xi);
 const rows=side==='home'?lines:[...lines].reverse();
 return '<div class="pitch-half '+side+'">'+rows.map(line=>'<div class="p-line">'+(side==='home'?line:[...line].reverse()).map(p=>'<span class="p"><i>'+esc(p.number??'')+'</i><small>'+esc(String(p.name||'').split(' ').slice(-1)[0])+'</small></span>').join('')+'</div>').join('')+'</div>';
}
function lineupsHTML(m,d){
 const has=t=>t&&((t.xi&&t.xi.length)||(t.subs&&t.subs.length));
 const h=has(d?.lineups?.home)?d.lineups.home:null,a=has(d?.lineups?.away)?d.lineups.away:null;
 if(!h&&!a)return '<p class="muted card-box">'+(isUpcoming(m)?'Lineups are usually published about an hour before kick-off.':'No lineup was published for this match.')+'</p>';
 const list=(t,label)=>t?'<div class="lu-col"><h4>'+esc(label)+(t.formation?' <span>'+esc(t.formation)+'</span>':'')+'</h4>'+(t.coach?'<p class="muted">Coach: '+esc(t.coach)+'</p>':'')+'<ul class="lu">'+t.xi.map(p=>'<li><i>'+esc(p.number??'')+'</i>'+esc(p.name)+(p.subOut?' <em class="out">⇣</em>':'')+'<small>'+esc(p.pos||'')+'</small></li>').join('')+'</ul>'+(t.subs?.length?'<h5>Substitutes</h5><ul class="lu subs">'+t.subs.map(p=>'<li><i>'+esc(p.number??'')+'</i>'+esc(p.name)+(p.subIn?' <em class="in">⇡</em>':'')+'</li>').join('')+'</ul>':'')+'</div>':'';
 const pitch=(h?.xi?.length||a?.xi?.length)?'<div class="pitch" aria-label="Starting lineups on a pitch"><div class="pitch-label top">'+esc(m._home)+(h?.formation?' · '+esc(h.formation):'')+'</div>'+pitchHTML(h,'home')+'<div class="pitch-mid"></div>'+pitchHTML(a,'away')+'<div class="pitch-label bottom">'+esc(m._away)+(a?.formation?' · '+esc(a.formation):'')+'</div></div>':'';
 return pitch+'<div class="card-box lu-wrap">'+list(h,m._home)+list(a,m._away)+'</div>';
}
function statsHTML(m,d){
 const stats=arr(d?.stats);
 if(!stats.length)return '<p class="muted card-box">'+(isUpcoming(m)?'Statistics appear once the match starts.':'No statistics were published for this match.')+'</p>';
 return '<div class="card-box"><div class="stat-head"><span>'+esc(m._home)+'</span><span>'+esc(m._away)+'</span></div>'+stats.map(s=>{
  const h=Number(s.home)||0,a=Number(s.away)||0,tot=h+a,hp=tot?Math.round(100*h/tot):50;
  return '<div class="stat"><div class="stat-row"><b class="'+(h>a?'lead':'')+'">'+esc(s.home)+esc(s.suffix)+'</b><span>'+esc(s.label)+'</span><b class="'+(a>h?'lead':'')+'">'+esc(s.away)+esc(s.suffix)+'</b></div><div class="bars"><i class="bh'+(h>=a?' lead':'')+'" style="width:'+hp+'%"></i><i class="ba'+(a>=h?' lead':'')+'" style="width:'+(100-hp)+'%"></i></div></div>';
 }).join('')+'</div>';
}
function formHTML(m,d){
 const form=arr(d?.form),h2h=arr(d?.h2h);
 const formBlock=form.length?'<div class="card-box"><h3>Recent form</h3>'+form.map(t=>'<div class="form-team"><b>'+esc(t.team)+'</b><div class="form">'+t.results.map(r=>'<span class="fr '+esc(String(r.r||'').toLowerCase())+'" title="'+esc((r.score||'')+' vs '+(r.opponent||''))+'">'+esc(r.r||'–')+'</span>').join('')+'</div><ul class="form-list">'+t.results.slice().reverse().map(r=>'<li><span>'+esc(fmt(r.date,{day:'numeric',month:'short'}))+'</span><span>vs '+esc(r.opponent||'')+'</span><b>'+esc(r.score||'')+'</b></li>').join('')+'</ul></div>').join('')+'</div>':'';
 const h2hBlock=h2h.length?'<div class="card-box"><h3>Head-to-head</h3><ul class="form-list">'+h2h.map(g=>'<li><span>'+esc(fmt(g.date,{day:'numeric',month:'short',year:'numeric'}))+'</span><span>'+esc(g.home)+' v '+esc(g.away)+'</span><b>'+esc(g.score||'')+'</b></li>').join('')+'</ul></div>':'<div class="card-box"><h3>Head-to-head</h3><p class="muted">No previous meetings were published by the data providers for this fixture.</p></div>';
 return formBlock+h2hBlock;
}
function tableHTML(m,d){
 const t=d?.table;
 if(!t||!t.rows?.length)return '<p class="muted card-box">No league table is available for this competition.</p>';
 const mark=n=>[m._home,m._away].some(x=>String(x).toLowerCase()===String(n).toLowerCase());
 return '<div class="card-box"><h3>'+esc(t.name||m._league)+'</h3>'+standingsTable(t.rows.map(r=>({position:r.pos,team:{name:r.team},played:r.p,won:r.w,drawn:r.d,lost:r.l,goal_difference:r.gd,points:r.pts})),mark)+'</div>';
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
function videoCard(v,inline){
 return '<button type="button" class="vid'+(inline?' inline':'')+'" data-video="'+esc(v.id)+'" data-title="'+esc(v.title)+'"><span class="vid-thumb"><img src="'+esc(v.thumb)+'" alt="" loading="lazy" decoding="async" width="320" height="180"><i class="play">▶</i></span><span class="vid-meta"><b>'+esc(v.title)+'</b><small>'+esc(v.channel)+(v.published?' · '+esc(fmt(v.published,{day:'numeric',month:'short'})):'')+'</small></span></button>';
}
async function highlightsTabHTML(m){
 const vids=findMatchVideos(await loadHighlights(),m);
 if(!vids.length)return '<div class="card-box"><p class="muted">'+(isUpcoming(m)||m._live?'Highlights appear here after the match, once an official league or broadcaster channel publishes them.':'No official highlight video has been found for this match yet. Coverage depends on the official channels (Premier League, LaLiga, Serie A, Bundesliga, UEFA, FIFA, Sky Sports, CBS Sports Golazo, ESPN FC, DAZN, beIN, NBC Sports).')+'</p><button type="button" class="btn ghost" data-tab-go="highlights">Browse all highlights</button></div>';
 const [top,...rest]=vids;
 return '<div class="card-box"><div class="player-frame inline" id="mcVideo"><iframe src="'+esc(youtubeEmbedUrl(top.id,false))+'" title="'+esc(top.title)+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy"></iframe></div><p class="vid-caption"><b>'+esc(top.title)+'</b><small>'+esc(top.channel)+' · official channel · <a href="https://www.youtube.com/watch?v='+encodeURIComponent(top.id)+'" target="_blank" rel="noopener">Open on YouTube</a></small></p>'+(rest.length?'<div class="vid-list">'+rest.map(v=>videoCard(v,true)).join('')+'</div>':'')+'</div>';
}
const MC_TABS=[['summary','Summary'],['lineups','Lineups'],['stats','Stats'],['h2h','H2H'],['table','Table'],['highlights','Highlights']];
async function renderMatchCentre(m,d,loadingDetail){
 const body=$('#matchDetail');
 const tabs='<nav class="mc-tabs" role="tablist">'+MC_TABS.map(([k,l])=>'<button type="button" role="tab" class="mc-tab'+(mcTab===k?' active':'')+'" data-mctab="'+k+'" aria-selected="'+(mcTab===k)+'">'+l+'</button>').join('')+'</nav>';
 let content;
 if(loadingDetail&&mcTab!=='highlights')content='<div class="card-box"><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div></div>';
 else if(mcTab==='summary')content=summaryHTML(m,d);
 else if(mcTab==='lineups')content=lineupsHTML(m,d);
 else if(mcTab==='stats')content=statsHTML(m,d);
 else if(mcTab==='h2h')content=formHTML(m,d);
 else if(mcTab==='table')content=tableHTML(m,d);
 else content='<div class="card-box"><div class="sk-row"></div><div class="sk-row"></div></div>';
 body.innerHTML=scoreboardHTML(m,d)+tabs+'<div class="mc-content" id="mcContent">'+content+'</div><p class="detail-source">'+(d?.source?'Data: '+esc(d.source)+' · ':'')+'<a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a></p>';
 if(mcTab==='highlights'){const html=await highlightsTabHTML(m);if(currentMatch===m&&mcTab==='highlights')$('#mcContent').innerHTML=html}
}
async function openMatch(id){
 const m=findMatch(id);
 if(!m){closeMatch(true);return}
 currentMatch=m;mcTab='summary';
 $('#matchModal').hidden=false;document.body.classList.add('modal-open');
 $('#mcTitle').textContent=m._home+' v '+m._away;
 const fk=favKey(m);$('#mcStar').classList.toggle('on',favMatches.has(fk));$('#mcStar').setAttribute('aria-pressed',String(favMatches.has(fk)));
 renderMatchCentre(m,null,true);
 const d=await fetchDetail(m);
 if(currentMatch!==m)return;
 m._detail=d;
 renderMatchCentre(m,d,false);
}
function closeMatch(fromHash){
 $('#matchModal').hidden=true;document.body.classList.remove('modal-open');currentMatch=null;
 if(!fromHash&&location.hash.startsWith('#match/'))history.back();
}
function route(){
 const h=location.hash;
 if(h.startsWith('#match/'))openMatch(decodeURIComponent(h.slice(7)));
 else if(!$('#matchModal').hidden)closeMatch(true);
}

// ---------- video player ----------
function playVideo(id,title){
 $('#videoFrame').innerHTML='<iframe src="'+esc(youtubeEmbedUrl(id,true))+'" title="'+esc(title)+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
 $('#videoTitle').innerHTML=esc(title)+' <a href="https://www.youtube.com/watch?v='+encodeURIComponent(id)+'" target="_blank" rel="noopener">Open on YouTube</a>';$('#videoPlayer').hidden=false;document.body.classList.add('modal-open');
}
function closeVideo(){$('#videoFrame').innerHTML='';$('#videoPlayer').hidden=true;if($('#matchModal').hidden)document.body.classList.remove('modal-open')}

// ---------- highlights view ----------
const HL_FILTERS=[['all','All'],['premier league|epl','Premier League'],['la ?liga|copa del rey','Spain'],['serie a|coppa italia','Italy'],['bundesliga|dfb','Germany'],['ligue 1','France'],['champions league|europa|conference|uefa','UEFA'],['carabao|fa cup|efl','English cups'],['world cup|fifa|afcon|africa','International']];
async function renderHighlights(){
 $('#hlChips').innerHTML=HL_FILTERS.map(([k,l])=>'<button type="button" class="chip'+(state.hlFilter===k?' active':'')+'" data-hl="'+esc(k)+'">'+esc(l)+'</button>').join('');
 const grid=$('#hlGrid');
 if(!grid.children.length||grid.querySelector('.sk-card'))grid.innerHTML='<div class="sk-card"></div>'.repeat(6);
 const vids=await loadHighlights();
 const list=state.hlFilter==='all'?vids:vids.filter(v=>new RegExp(state.hlFilter,'i').test(v.title+' '+v.channel));
 grid.innerHTML=list.length?list.slice(0,60).map(v=>videoCard(v)).join(''):'<div class="empty"><span>▶</span><h3>No highlights here yet</h3><p>Official channels publish highlights shortly after matches end.</p></div>';
}

// ---------- tables view ----------
const ESPN_LEAGUES={'premier-league':'eng.1','la-liga':'esp.1','serie-a':'ita.1','bundesliga':'ger.1','ligue-1':'fra.1','uefa-champions-league':'uefa.champions','npfl':'nga.1','saudi-pro-league':'ksa.1'};
function standingsTable(rows,mark=()=>false){
 return '<div class="table-scroll"><table class="league-table"><thead><tr><th>#</th><th class="club">Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>'+rows.map((r,i)=>{const name=first(r.team?.name,r.team_name,r.name,'Team');return '<tr class="'+(mark(name)?'mark':'')+'"><td>'+esc(first(r.position,r.rank,i+1))+'</td><td class="club">'+(r.team?.logo?'<img '+imgAttrs(r.team.logo,40)+' alt="" width="18" height="18" loading="lazy" decoding="async">':'')+esc(name)+'</td><td>'+esc(first(r.played,'—'))+'</td><td>'+esc(first(r.won,'—'))+'</td><td>'+esc(first(r.drawn,'—'))+'</td><td>'+esc(first(r.lost,'—'))+'</td><td>'+esc(first(r.goal_difference,'—'))+'</td><td><b>'+esc(first(r.points,'—'))+'</b></td></tr>'}).join('')+'</tbody></table></div>';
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
function setTab(tab){
 state.tab=tab;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 const listTab=tab==='scores'||tab==='live'||tab==='favourites';
 $('#scoresView').hidden=!listTab;$('#highlightsView').hidden=tab!=='highlights';$('#tablesView').hidden=tab!=='tables';
 if(listTab){if(tab!=='scores'&&state.filter!=='all'){state.filter='all';syncFilterChips()}renderList()}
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
 if(t.dataset.filter){state.filter=t.dataset.filter;syncFilterChips();renderList();return}
 if(t.dataset.date){selectDate(t.dataset.date);return}
 if(t.dataset.retry!==undefined){state.failed=false;loadDay();return}
 if(t.dataset.mctab&&currentMatch){mcTab=t.dataset.mctab;renderMatchCentre(currentMatch,currentMatch._detail,!currentMatch._detail);return}
 if(t.dataset.video){e.preventDefault();if(t.classList.contains('inline')&&$('#mcVideo')){$('#mcVideo').innerHTML='<iframe src="'+esc(youtubeEmbedUrl(t.dataset.video,true))+'" title="'+esc(t.dataset.title)+'" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';$('#mcVideo').scrollIntoView({behavior:'smooth',block:'center'})}else playVideo(t.dataset.video,t.dataset.title);return}
 if(t.dataset.hl){state.hlFilter=t.dataset.hl;renderHighlights();return}
 if(t.id==='livePill'){setTab('live');return}
});
$('#closeMatch').addEventListener('click',()=>closeMatch());
$('#mcStar').addEventListener('click',()=>{if(!currentMatch)return;const k=favKey(currentMatch);favMatches.has(k)?favMatches.delete(k):favMatches.add(k);saveFavs();$('#mcStar').classList.toggle('on',favMatches.has(k));$('#mcStar').setAttribute('aria-pressed',String(favMatches.has(k)));renderList()});
$('#matchModal').addEventListener('click',e=>{if(e.target===$('#matchModal'))closeMatch()});
$('#closeVideo').addEventListener('click',closeVideo);
$('#videoPlayer').addEventListener('click',e=>{if(e.target===$('#videoPlayer'))closeVideo()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('#videoPlayer').hidden)closeVideo();else if(!$('#matchModal').hidden)closeMatch()}});
$('#matchSearch').addEventListener('input',e=>{state.query=e.target.value;renderList()});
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
// Refresh an open live match centre every minute.
setInterval(async()=>{if(currentMatch&&currentMatch._live&&document.visibilityState==='visible'){const fresh=state.matches.find(x=>(x._id||x._slug)===(currentMatch._id||currentMatch._slug))||currentMatch;const d=await fetchDetail(fresh);if(currentMatch&&(currentMatch._id||currentMatch._slug)===(fresh._id||fresh._slug)&&mcTab!=='highlights'){currentMatch=fresh;fresh._detail=d;renderMatchCentre(fresh,d,false)}}},60e3);
