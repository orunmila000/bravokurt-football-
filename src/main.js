import './style.css';

const SPORT='https://sportscore.com/api/widget';
const OPEN='https://api.openligadb.de';
const state={date:new Date(),filter:'all',matches:[],selected:null,refreshing:false,lastRefresh:0,hasLoaded:false,loadedDate:null,requestId:0};
const MATCH_CACHE_KEY='bravokurt-football:matches:v2';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateKey=d=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(d)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
const fmt=(d,o={weekday:'long',day:'numeric',month:'long',year:'numeric'})=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',...o}).format(new Date(d));
const time=d=>fmt(d,{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
const arr=v=>Array.isArray(v)?v:[];
const first=(...v)=>v.find(x=>x!==undefined&&x!==null&&x!=='');
function normalize(m,source='SportScore'){
 const homeObj=m.home||m.home_team||m.homeTeam||m.team1||m.teams?.home||{},awayObj=m.away||m.away_team||m.awayTeam||m.team2||m.teams?.away||{};
 const home=first(m.home_team?.name,m.home_team?.team_name,typeof m.home_team==='string'?m.home_team:null,m.homeTeam?.name,m.home?.name,m.team1?.name,m.team1?.teamName,m.teams?.home?.name,typeof m.home==='string'?m.home:null,'Home');
 const away=first(m.away_team?.name,m.away_team?.team_name,typeof m.away_team==='string'?m.away_team:null,m.awayTeam?.name,m.away?.name,m.team2?.name,m.team2?.teamName,m.teams?.away?.name,typeof m.away==='string'?m.away:null,'Away');
 const so=typeof m.status==='object'?(m.status||{}):{},rawStatus=String(first(so.short,so.long,m.match_status,m.state,typeof m.status==='string'?m.status:'')).toLowerCase();
 const halfTime=/(half.?time|halftime|\bht\b|break)/.test(rawStatus),finished=/(finished|full.?time|\bft\b|complete|ended)/.test(rawStatus)||m.matchIsFinished===true;
 const live=/(live|in[._ -]?(play|progress)|started|\b1h\b|\b2h\b|extra[._ -]?time|penalty[._ -]?shootout|1st[ _-]?half|2nd[ _-]?half|first[ _-]?half|second[ _-]?half)/.test(rawStatus)||m.is_live===true||m.live===true||halfTime;
 const sc=m.score||m.scores||{},rawKickoff=first(m.kickoff_utc,m.kickoff,m.start_time,m.date,m.matchDateTime,m.fixture?.date,m.start?.date,typeof m.time==='string'?m.time:null,m.timestamp),kickoff=typeof rawKickoff==='number'?new Date(rawKickoff<1000000000000?rawKickoff*1000:rawKickoff).toISOString():rawKickoff;
 const hs=first(sc.live?.home,sc.current?.home,sc.fulltime?.home,sc.full_time?.home,sc.final?.home,sc.home?.total,sc.home?.goals,sc.home,m.result?.home,m.home_score,m.homeScore,m.goals?.home,m.matchResults?.find?.(r=>r.resultTypeID===2)?.pointsTeam1);
 const as=first(sc.live?.away,sc.current?.away,sc.fulltime?.away,sc.full_time?.away,sc.final?.away,sc.away?.total,sc.away?.goals,sc.away,m.result?.away,m.away_score,m.awayScore,m.goals?.away,m.matchResults?.find?.(r=>r.resultTypeID===2)?.pointsTeam2);
 return {...m,_source:source,_home:String(home),_away:String(away),_homeLogo:first(homeObj.logo,homeObj.crest,homeObj.image,m.home_logo,m.homeTeamLogo,m.team1?.logo,m.teams?.home?.logo),_awayLogo:first(awayObj.logo,awayObj.crest,awayObj.image,m.away_logo,m.awayTeamLogo,m.team2?.logo,m.teams?.away?.logo),_league:first(typeof m.competition==='string'?m.competition:null,m.competition?.name,m.competition_name,m.league?.name,typeof m.league==='string'?m.league:null,m.leagueName,m.tournament?.name,'Football'),_leagueLogo:first(m.competition?.logo,m.league?.logo,m.competition_logo),_leagueSlug:first(m.competition?.slug,m.league?.slug,m.competition_slug,m.leagueSlug),_date:kickoff,_rawStatus:rawStatus,_live:live,_halfTime:halfTime,_finished:finished,_hs:hs,_as:as,_slug:first(m.slug,m.match_slug,m.id_slug,m.fixture?.slug),_minute:first(m.minute,m.elapsed,m.time?.elapsed,so.elapsed,m.elapsed_time,m.clock),_id:first(m.id,m.match_id,m.matchID,m.fixture?.id),_events:arr(m.timeline||m.events||m.goals)};
}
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
function getSportMatches(data){
 const candidates=[Array.isArray(data)?data:null,data?.matches,data?.fixtures,data?.results,data?.data?.matches,data?.data?.fixtures,data?.data?.results,data?.data?.items,data?.data,data?.items];
 const rows=candidates.find(Array.isArray)||[];
 return rows.map(m=>normalize(m,'SportScore'));
}
async function loadLive(){try{
 const data=await getJSON(SPORT+'/matches/?sport=football&limit=50');
 return getSportMatches(data).filter(m=>m._live);
}catch(e){console.warn('Live feed unavailable',e);return null}}

async function loadSportDate(date){
 // The daily fixtures endpoint is the correct source for exact historical and future matchdays.
 // WAT runs from 23:00 UTC on the previous date through 22:59 UTC on the selected date.
 const [year,month,day]=date.split('-').map(Number);
 const localNoon=new Date(Date.UTC(year,month-1,day,12));
 const utcDays=[new Date(localNoon.getTime()-86400000),localNoon];
 const dayKeys=utcDays.map(d=>d.toISOString().slice(0,10));
 const ttl=dateKey(new Date())===date?60000:(new Date(date+'T12:00:00Z')<new Date(Date.now()-7*86400000)?24*60*60*1000:5*60*1000);
 const responses=await Promise.allSettled(dayKeys.map(dayKey=>getCachedJSON('https://sportscore.com/api/v1/fixtures/?sport=football&date='+dayKey+'&limit=100',ttl)));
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
 return groups.flat().filter(m=>m.matchDateTime&&dateKey(m.matchDateTime)===date).map(m=>normalize(m,'OpenLigaDB'));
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
 if(m._finished)return 'FT';
 if(m._live){
  if(/2nd[ _-]?half|second[ _-]?half|\b2h\b/.test(s))return '2H';
  if(/1st[ _-]?half|first[ _-]?half|\b1h\b/.test(s))return '1H';
  return 'LIVE';
 }
 if(m._date&&new Date(m._date)>Date.now())return time(m._date);
 if(m._date&&new Date(m._date)<=Date.now())return '—';
 return 'TBC';
}
function score(m){if(m._hs!==undefined&&m._as!==undefined)return esc(m._hs)+' – '+esc(m._as);return '— : —'}
function crest(src,name){return src?'<img class="team-crest" src="'+esc(src)+'" alt="" loading="lazy" onerror="this.outerHTML=\'<span class=&quot;team-badge&quot;>'+esc(String(name||'FC').slice(0,2).toUpperCase())+'</span>\'">':'<span class="team-badge">'+esc(String(name||'FC').slice(0,2).toUpperCase())+'</span>'}
function statusClass(m){return m._live?'live':m._finished?'finished':m._date&&new Date(m._date)>Date.now()?'upcoming':'unconfirmed'}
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
 const card=m=>{
  const st=status(m),minute=minuteLabel(m._minute),phase=m._live&&minute?' · '+minute:'',kickoff=m._date?time(m._date):'Kick-off TBC',detailId=m._id||m._slug||'';
  return '<button class="match-card match-open" data-id="'+esc(detailId)+'" type="button"><div class="match-top"><span class="league-name">'+(m._leagueLogo?'<img class="league-crest" src="'+esc(m._leagueLogo)+'" alt="">':'🏆 ')+esc(m._league)+'</span><span class="match-status '+statusClass(m)+'">'+(m._live?'<span class="live-pulse"></span>':'')+esc(st)+phase+'</span></div><div class="teams"><div class="team">'+crest(m._homeLogo,m._home)+'<span>'+esc(m._home)+'</span></div><strong class="score">'+score(m)+'</strong><div class="team away">'+crest(m._awayLogo,m._away)+'<span>'+esc(m._away)+'</span></div></div><div class="match-bottom"><span>'+esc(kickoff)+'</span><span>'+(detailId?'Match centre ↗':'Details unavailable')+'</span></div></button>';
 };
 $('#matchGrid').innerHTML=rows.length?[...groups.entries()].map(([league,matches])=>'<section class="league-match-group"><header class="league-group-heading"><b>'+esc(league)+'</b><span>'+matches.length+' MATCH'+(matches.length===1?'':'ES')+'</span></header><div class="league-match-cards">'+matches.map(card).join('')+'</div></section>').join(''):'<div class="empty-card"><span class="empty-icon">⚽</span><h3>No matches in this view</h3><p>'+(state.filter==='live'?'There are no verified live matches in the current feed.':'No verified records were returned for this date. Try another date.')+'</p></div>';
 $('#matchGrid').querySelectorAll('[data-id]').forEach(b=>{if(b.dataset.id)b.addEventListener('click',()=>openMatch(b.dataset.id));else b.disabled=true});
 $('#sourceNote').innerHTML='Live and recent scores: <a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>. Historical and scheduled competition records are supplemented by OpenLigaDB. Match times are displayed in West Africa Time (WAT). Competition coverage varies.';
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
  const [sportResult,archiveResult]=await Promise.allSettled([loadSportDate(date),loadOpenDate(date)]);
  if(requestId!==state.requestId)return;
  const sportOk=sportResult.status==='fulfilled',archiveOk=archiveResult.status==='fulfilled';
  const sportMatches=sportOk?sportResult.value:[],archiveMatches=archiveOk?archiveResult.value:[];
  if(!sportOk&&!archiveOk)throw new Error('Both football data sources are unavailable');
  const merged=new Map();
  for(const m of [...sportMatches,...archiveMatches]){
   const key=[m._home,m._away,m._league,dateKey(m._date||date)].map(v=>String(v||'').trim().toLowerCase()).join('|');
   const previous=merged.get(key);
   merged.set(key,previous?(m._source==='SportScore'?{...previous,...m}:{...m,...previous}):m);
  }
  state.matches=[...merged.values()].sort((a,b)=>new Date(a._date||0)-new Date(b._date||0));
  state.hasLoaded=true;state.lastRefresh=Date.now();render();
  try{localStorage.setItem(MATCH_CACHE_KEY,JSON.stringify({date,matches:state.matches,savedAt:state.lastRefresh}))}catch(e){console.warn('Match cache could not be saved',e)}
  $('#updatedAt').textContent=(sportOk&&archiveOk?'Updated ':'Partially updated ')+fmt(new Date(state.lastRefresh),{hour:'2-digit',minute:'2-digit',hour12:false})+' WAT';
  if(!sportOk||!archiveOk)$('#sourceNote').textContent='Some data sources are temporarily unavailable. Showing verified records from the source that responded.';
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

async function openMatch(id){const m=state.matches.find(x=>String(x._id||x._slug||'')===String(id));if(!m)return;$('#matchModal').hidden=false;document.body.classList.add('modal-open');const body=$('#matchDetail');body.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading match details…</p></div>';
 try{let detail=m;if(m._slug){const data=await getJSON(SPORT+'/match/?sport=football&slug='+encodeURIComponent(m._slug));detail=data.match||data.data||data;}const d=normalize(detail,m._source);const lineups=detail.lineups||detail.lineup||{};const events=arr(detail.timeline||detail.events||detail.goals||detail.plays);const stats=detail.statistics||detail.stats||[];const highlight=first(detail.highlights,detail.highlight,detail.video?.url,detail.videos?.[0]?.url,detail.youtube_url);const lineupHTML=(side,label)=>{const team=lineups[side]||lineups[side==='home'?'team1':'team2'];const players=arr(team?.players||team);return '<div class="detail-section"><h3>'+label+' lineup</h3>'+(players.length?'<ul class="event-list">'+players.map(p=>'<li><b>'+esc(first(p.number,p.shirt_number,'—'))+'</b><span>'+esc(first(p.name,p.player?.name,'Player'))+'</span><small>'+esc(first(p.position,''))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No verified lineup was supplied for this match.</p>')+'</div>'};
 const eventIcon=e=>{const t=String(first(e.type,e.event_type,e.detail,'')).toLowerCase();if(t.includes('goal'))return '⚽';if(t.includes('yellow'))return '🟨';if(t.includes('red'))return '🟥';if(t.includes('sub'))return '🔁';if(t.includes('pen'))return '🎯';return '•'};
 const eventsHTML=events.length?'<ul class="event-list">'+events.map(e=>'<li><b>'+esc(first(e.minute,e.time,e.elapsed,e.matchMinute,'—'))+(String(first(e.minute,e.time,'')).match(/\\d/)?'′':'')+'</b><span>'+eventIcon(e)+' '+esc(first(e.player?.name,e.player_name,e.name,e.goalGetterName,e.type,'Match event'))+'</span><small>'+esc(first(e.team?.name,e.team,'Event'))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">No event timeline is available from the source.</p>';
 const statsHTML=Array.isArray(stats)&&stats.length?'<ul class="event-list">'+stats.map(s=>'<li><b>'+esc(first(s.home,s.home_value,'—'))+'</b><span>'+esc(first(s.name,s.type,'Statistic'))+'</span><small>'+esc(first(s.away,s.away_value,'—'))+'</small></li>').join('')+'</ul>':'<p class="detail-muted">Match statistics are not available from the source for this fixture.</p>';
 body.innerHTML='<div class="detail-league">'+esc(d._league)+' · '+esc(d._date?fmt(d._date):'Date unavailable')+'</div><div class="detail-scoreboard"><div>'+crest(d._homeLogo,d._home)+'<b>'+esc(d._home)+'</b></div><strong>'+score(d)+'</strong><div>'+crest(d._awayLogo,d._away)+'<b>'+esc(d._away)+'</b></div></div><p class="detail-status">'+esc(status(d))+(d._minute?' · '+esc(d._minute):'')+'</p><div class="detail-section"><h3>Match events</h3>'+eventsHTML+'</div>'+lineupHTML('home',d._home)+lineupHTML('away',d._away)+'<div class="detail-section"><h3>Match statistics</h3>'+statsHTML+'</div><div class="detail-section"><h3>Match information</h3><p class="detail-muted">Venue: '+esc(first(detail.venue?.name,detail.venue,detail.location?.locationName,'Not supplied'))+'</p><p class="detail-muted">Referee: '+esc(first(detail.referee?.name,detail.referee,'Not supplied'))+'</p><p class="detail-muted">Kick-off: '+esc(d._date?time(d._date):'Not supplied')+'</p></div>'+(highlight?'<div class="detail-section"><h3>Match highlights</h3><a class="highlight-link" href="'+esc(typeof highlight==='string'?highlight:highlight.url)+'" target="_blank" rel="noopener">▶ Watch available highlights</a></div>':'<div class="detail-section"><h3>Highlights</h3><p class="detail-muted">Official highlights appear here when a verified video link is supplied by the data source.</p></div>')+'<p class="detail-source"><a href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a> · Fixture archive: OpenLigaDB where available</p>';
 }catch(e){body.innerHTML='<p class="detail-muted">This source has no detailed match record available for this fixture. The score and fixture data shown in the list remain the only verified details.</p>'}
}
async function loadStandings(slug='premier-league'){
 const panel=$('#standingsPanel');if(!panel)return;panel.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading league table…</p></div>';
 try{const raw=await getJSON(SPORT+'/standings/?sport=football&slug='+encodeURIComponent(slug));const data=raw.standings||raw.table||raw.data?.standings||raw.data?.table||raw.data||raw;const rows=arr(data).length?arr(data):arr(data?.standings||data?.table||data?.rows);if(!rows.length)throw Error('No standings returned');panel.innerHTML='<div class="table-scroll"><table class="league-table"><thead><tr><th>#</th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>'+rows.map((r,i)=>'<tr><td>'+(first(r.position,r.rank,i+1))+'</td><td class="club-cell">'+(r.team?.logo||r.team_logo?'<img src="'+esc(first(r.team?.logo,r.team_logo))+'" alt="" loading="lazy">':'')+esc(first(r.team?.name,r.team_name,r.name,r.club,'Team'))+'</td><td>'+esc(first(r.played,r.matches_played,r.p,'—'))+'</td><td>'+esc(first(r.won,r.w,'—'))+'</td><td>'+esc(first(r.drawn,r.d,'—'))+'</td><td>'+esc(first(r.lost,r.l,'—'))+'</td><td>'+esc(first(r.goal_difference,r.gd,'—'))+'</td><td><b>'+esc(first(r.points,r.pts,'—'))+'</b></td></tr>').join('')+'</tbody></table></div><p class="detail-muted">Table data supplied by SportScore · '+esc(first(raw.updated,'latest available update'))+'</p>';}catch(e){panel.innerHTML='<div class="empty-card"><h3>Standings unavailable</h3><p>This competition table was not returned by the data provider. No positions have been estimated.</p></div>'}
}
async function loadScorers(slug='premier-league'){
 const panel=$('#scorersPanel');if(!panel)return;panel.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading player leaders…</p></div>';
 try{const raw=await getJSON(SPORT+'/topscorers/?sport=football&slug='+encodeURIComponent(slug)+'&limit=20&stat=goals');const rows=arr(raw.topscorers||raw.players||raw.data?.topscorers||raw.data?.players||raw.data||raw);if(!rows.length)throw Error('No players returned');panel.innerHTML='<div class="scorer-list">'+rows.map((p,i)=>'<div class="scorer-row"><span class="scorer-rank">'+(first(p.position,p.rank,i+1))+'</span>'+(p.player?.photo||p.player?.image||p.photo?'<img class="player-photo" src="'+esc(first(p.player?.photo,p.player?.image,p.photo))+'" alt="" loading="lazy">':'<span class="player-placeholder">⚽</span>')+'<span class="scorer-name"><b>'+esc(first(p.player?.name,p.player_name,p.name,'Player'))+'</b><small>'+esc(first(p.team?.name,p.team_name,p.team,''))+'</small></span><b class="scorer-goals">'+esc(first(p.goals,p.total_goals,p.value,'—'))+'</b></div>').join('')+'</div><p class="detail-muted">Scoring leaders supplied by SportScore. Competition and season coverage may vary.</p>';}catch(e){panel.innerHTML='<div class="empty-card"><h3>Player leaders unavailable</h3><p>No verified top-scorer list was returned for this competition.</p></div>'}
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
 const offset=Number(b.dataset.dateOffset);shiftDate(offset);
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
$('#year').textContent=new Date().getFullYear();loadStandings();loadScorers();load();
// SportScore edge-caches responses for 60 seconds: polling faster only repeats stale data.
setInterval(()=>{if(document.visibilityState==='visible'&&dateKey(state.date)===dateKey(new Date())&&Date.now()-state.lastRefresh>=60000)load()},10000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&dateKey(state.date)===dateKey(new Date())&&Date.now()-state.lastRefresh>=60000)load()});
