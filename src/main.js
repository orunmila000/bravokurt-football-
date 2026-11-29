import './style.css';

const SPORT='https://sportscore.com/api/widget';
const OPEN='https://api.openligadb.de';
const state={date:new Date(),filter:'all',matches:[],selected:null,refreshing:false};
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateKey=d=>{const x=new Date(d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')};
const fmt=(d,o={weekday:'long',day:'numeric',month:'long',year:'numeric'})=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',...o}).format(new Date(d));
const time=d=>fmt(d,{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
const arr=v=>Array.isArray(v)?v:[];
const first=(...v)=>v.find(x=>x!==undefined&&x!==null&&x!=='');
function normalize(m,source='SportScore'){
 const home=first(m.home_team,m.homeTeam,m.home,m.team1?.name,m.team1?.teamName,m.home?.name,m.teams?.home?.name,'Home');
 const away=first(m.away_team,m.awayTeam,m.away,m.team2?.name,m.team2?.teamName,m.away?.name,m.teams?.away?.name,'Away');
 const rawStatus=String(first(m.status?.short,m.status?.long,m.match_status,m.state,m.status,'')).toLowerCase();
 const live=/(live|in.play|1h|2h|half|extra.time|pen)/.test(rawStatus)||m.is_live===true||m.live===true;
 const finished=/(finished|full.time|ft|complete|ended)/.test(rawStatus)||m.matchIsFinished===true;
 const kickoff=first(m.kickoff_utc,m.kickoff,m.start_time,m.time,m.date,m.matchDateTime,m.fixture?.date);
 const sc=m.score||m.scores||{};
 const homeScore=first(sc.live?.home,sc.current?.home,sc.home,sc.fulltime?.home,sc.full_time?.home,sc.final?.home,m.home_score,m.homeScore,m.goals?.home,m.score?.home,m.matchResults?.find?.(r=>r.resultTypeID===2)?.pointsTeam1);
 const awayScore=first(sc.live?.away,sc.current?.away,sc.away,sc.fulltime?.away,sc.full_time?.away,sc.final?.away,m.away_score,m.awayScore,m.goals?.away,m.score?.away,m.matchResults?.find?.(r=>r.resultTypeID===2)?.pointsTeam2);
 return {...m,_source:source,_home:String(home),_away:String(away),_date:kickoff,_live:live,_finished:finished,_hs:homeScore,_as:awayScore,_league:first(m.competition?.name,m.league?.name,m.league,m.leagueName,m.tournament?.name,'Football'),_slug:first(m.slug,m.match_slug,m.id_slug,m.fixture?.slug),_minute:first(m.minute,m.elapsed,m.time?.elapsed,m.score?.live_period,m.status?.elapsed,m.elapsed_time,m.clock),_id:first(m.id,m.match_id,m.matchID,m.fixture?.id)};
}
async function getJSON(url){const r=await fetch(url,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}
function getSportMatches(data){return arr(data.matches||data.data?.matches||data.data||data.results||data.fixtures).map(m=>normalize(m));}
async function loadLive(){try{const data=await getJSON(SPORT+'/matches/?sport=football&limit=50');return getSportMatches(data).filter(m=>m._live)}catch(e){console.warn('Live feed unavailable',e);return null}}
async function loadSportDate(date){try{const data=await getJSON('https://sportscore.com/api/v1/fixtures/?sport=football&date='+encodeURIComponent(date)+'&limit=100');return getSportMatches(data).map(m=>normalize(m,'SportScore'));}catch(e){console.warn('SportScore date fixtures unavailable',e);return null}}
async function loadOpenDate(date){const year=new Date(date+'T12:00:00').getFullYear();const season=new Date(date+'T12:00:00').getMonth()<6?year-1:year;
 const catalog=await getJSON(OPEN+'/getavailableleagues/'+season);
 const leagues=arr(catalog).filter(l=>String(l.sport?.sportName||'').toLowerCase().includes('fußball')||String(l.sport?.sportName||'').toLowerCase().includes('football'));
 const selected=leagues.filter(l=>/premier|bundesliga|la liga|serie a|ligue 1|champions league|europa league|eredivisie|primeira|mls|afcon|world cup|fa cup|copa|ligue|super league/i.test(l.leagueName||''));
 const unique=[...new Map(selected.map(l=>[l.leagueShortcut,l])).values()].slice(0,24);
 const groups=await Promise.all(unique.map(async l=>{try{return await getJSON(OPEN+'/getmatchdata/'+encodeURIComponent(l.leagueShortcut)+'/'+season)}catch{return []}}));
 return groups.flat().filter(m=>m.matchDateTime&&dateKey(m.matchDateTime)===date).map(m=>normalize(m,'OpenLigaDB'));
}
function status(m){if(m._live)return 'LIVE';if(m._finished)return 'FULL TIME';if(m._date&&new Date(m._date)>Date.now())return 'UPCOMING';if(m._finished===false&&m._date&&new Date(m._date)<Date.now())return 'RESULT PENDING';return 'STATUS UNCONFIRMED'}
function score(m){if(m._hs!==undefined&&m._as!==undefined)return esc(m._hs)+' – '+esc(m._as);return '— : —'}
function dateUI(){$('#todayLabel').textContent=fmt(state.date);$('#dateInput').value=dateKey(state.date);$('#dateContext').textContent=dateKey(state.date)===dateKey(new Date())?'TODAY':dateKey(state.date)}
function visibleMatches(){let list=state.matches;if(state.filter==='live')list=list.filter(m=>m._live);if(state.filter==='finished')list=list.filter(m=>m._finished);if(state.filter==='upcoming')list=list.filter(m=>!m._live&&!m._finished&&m._date&&new Date(m._date)>Date.now());return list.sort((a,b)=>new Date(a._date)-new Date(b._date))}
function render(){dateUI();const rows=visibleMatches();const liveCount=state.matches.filter(m=>m._live).length;$('#liveCount').textContent=liveCount+' LIVE';$('#matchGrid').innerHTML=rows.length?rows.map(m=>{const st=status(m);const badge=st==='LIVE'?'<span class="live-pulse"></span>':'';return '<button class="match-card match-open" data-id="'+esc(m._id||m._slug||'')+'" type="button"><div class="match-top"><span class="league-name">'+esc(m._league)+'</span><span class="match-status '+(m._live?'live':m._finished?'finished':'upcoming')+'">'+badge+esc(st)+(m._minute?' · '+esc(m._minute):'')+'</span></div><div class="teams"><div class="team"><span class="team-badge">'+esc(m._home.slice(0,2).toUpperCase())+'</span><span>'+esc(m._home)+'</span></div><strong class="score">'+score(m)+'</strong><div class="team away"><span class="team-badge">'+esc(m._away.slice(0,2).toUpperCase())+'</span><span>'+esc(m._away)+'</span></div></div><div class="match-bottom"><span>'+esc(m._date?time(m._date):'Time unavailable')+'</span><span>Match details ↗</span></div></button>'}).join(''):'<div class="empty-card"><span class="empty-icon">⚽</span><h3>No matches in this view</h3><p>'+(state.filter==='live'?'There are no verified live matches in the current feed.':'No records were returned for this date. Try another date.')+'</p></div>';
 $('#matchGrid').querySelectorAll('[data-id]').forEach(b=>b.addEventListener('click',()=>openMatch(b.dataset.id)));
 $('#sourceNote').innerHTML='Live scores and match details: <a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>. Date fixtures and match scores are provided by SportScore; OpenLigaDB supplements records where available. Feed updates are cached upstream for approximately 60 seconds; coverage varies by competition.';
}
async function load(){if(state.refreshing)return;state.refreshing=true;$('#matchGrid').innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading real football records…</p></div>';
 const date=dateKey(state.date);const today=date===dateKey(new Date());let live=[];
 if(today){const data=await loadLive();if(data)live=data;}
 try{const sportDay=await loadSportDate(date);const archive=await loadOpenDate(date).catch(()=>[]);const day=sportDay&&sportDay.length?sportDay:archive;const merged=new Map();for(const m of [...day,...live]){const k=String(m._id||m._slug||m._home+'-'+m._away+'-'+m._date);const old=merged.get(k);merged.set(k,old?{...old,...m,...(m._live?m:{})}:m)}
 state.matches=[...merged.values()];if(today&&live.length)state.matches=[...state.matches.filter(m=>!live.some(l=>String(l._id)===String(m._id)||l._home===m._home&&l._away===m._away)),...live];
 render();$('#updatedAt').textContent='Updated '+fmt(new Date(),{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
 }catch(e){console.error(e);state.matches=live;render();if(!state.matches.length)$('#matchGrid').innerHTML='<div class="empty-card"><h3>Football feed temporarily unavailable</h3><p>We could not retrieve records just now. No scores have been made up. Please retry shortly.</p><button class="retry-button" id="retryBtn">Retry</button></div>';$('#retryBtn')?.addEventListener('click',load)}
 state.refreshing=false;
}
async function openMatch(id){const m=state.matches.find(x=>String(x._id||x._slug||'')===String(id));if(!m)return;$('#matchModal').hidden=false;document.body.classList.add('modal-open');const body=$('#matchDetail');body.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading match details…</p></div>';
 try{let detail=m;if(m._slug){const data=await getJSON(SPORT+'/match/?sport=football&slug='+encodeURIComponent(m._slug));detail=data.match||data.data||data;}const d=normalize(detail,m._source);const lineups=detail.lineups||detail.lineup||{};const events=arr(detail.timeline||detail.events||detail.goals||detail.plays);const stats=detail.statistics||detail.stats||[];const lineupHTML=(side,label)=>{const team=lineups[side]||lineups[side==='home'?'team1':'team2'];const players=arr(team?.players||team);return '<div class="detail-section"><h3>'+label+' lineup</h3>'+(players.length?'<ul class="event-list">'+players.map(p=>'<li><b>'+esc(first(p.number,p.shirt_number,'—'))+'</b><span>'+esc(first(p.name,p.player?.name,'Player'))+'</span><small>'+esc(first(p.position,''))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No verified lineup was supplied for this match.</p>')+'</div>'};
 const eventsHTML=events.length?'<ul class="event-list">'+events.map(e=>'<li><b>'+esc(first(e.minute,e.time,e.elapsed,e.matchMinute,'—'))+'</b><span>'+esc(first(e.player?.name,e.player_name,e.name,e.goalGetterName,e.type,'Match event'))+'</span><small>'+esc(first(e.team?.name,e.team,'Event'))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No event timeline is available from the source.</p>';
 const statsHTML=Array.isArray(stats)&&stats.length?'<ul class="event-list">'+stats.map(s=>'<li><b>'+esc(first(s.home,s.home_value,'—'))+'</b><span>'+esc(first(s.name,s.type,'Statistic'))+'</span><small>'+esc(first(s.away,s.away_value,'—'))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">Match statistics are not available from the source for this fixture.</p>';
 body.innerHTML='<div class="detail-league">'+esc(d._league)+' · '+esc(d._date?fmt(d._date):'Date unavailable')+'</div><div class="detail-scoreboard"><div><span class="detail-crest">'+esc(d._home.slice(0,2).toUpperCase())+'</span><b>'+esc(d._home)+'</b></div><strong>'+score(d)+'</strong><div><span class="detail-crest">'+esc(d._away.slice(0,2).toUpperCase())+'</span><b>'+esc(d._away)+'</b></div></div><p class="detail-status">'+esc(status(d))+(d._minute?' · '+esc(d._minute):'')+'</p><div class="detail-section"><h3>Match events</h3>'+eventsHTML+'</div>'+lineupHTML('home',d._home)+lineupHTML('away',d._away)+'<div class="detail-section"><h3>Match statistics</h3>'+statsHTML+'</div><div class="detail-section"><h3>Match information</h3><p class="detail-muted">Venue: '+esc(first(detail.venue?.name,detail.venue,detail.location?.locationName,'Not supplied'))+'</p><p class="detail-muted">Referee: '+esc(first(detail.referee?.name,detail.referee,'Not supplied'))+'</p><p class="detail-muted">Kick-off: '+esc(d._date?time(d._date):'Not supplied')+'</p></div><p class="detail-source"><a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a> · Fixture archive: OpenLigaDB where available</p>';
 }catch(e){body.innerHTML='<p class="detail-muted">This source has no detailed match record available for this fixture. The score and fixture data shown in the list remain the only verified details.</p>'}
}
function closeModal(){$('#matchModal').hidden=true;document.body.classList.remove('modal-open')}
$('#closeMatch').addEventListener('click',closeModal);$('#matchModal').addEventListener('click',e=>{if(e.target===$('#matchModal'))closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
function shiftDate(n){state.date=new Date(state.date);state.date.setDate(state.date.getDate()+n);load()}
$('#prevDate').addEventListener('click',()=>shiftDate(-1));$('#nextDate').addEventListener('click',()=>shiftDate(1));$('#todayBtn').addEventListener('click',()=>{state.date=new Date();load()});$('#dateInput').addEventListener('change',e=>{if(e.target.value){state.date=new Date(e.target.value+'T12:00:00');load()}});
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{state.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));render()}));
document.querySelectorAll('[data-filter-link]').forEach(a=>a.addEventListener('click',()=>{state.filter=a.dataset.filterLink;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter===state.filter));render()}));
$('#menuBtn').addEventListener('click',()=>document.querySelector('.desktop-nav').classList.toggle('nav-open'));
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#installBtn').hidden=false});$('#installBtn').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#installBtn').hidden=true}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
$('#year').textContent=new Date().getFullYear();load();setInterval(()=>{if(dateKey(state.date)===dateKey(new Date()))load()},60000);
