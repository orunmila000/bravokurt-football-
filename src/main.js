import './style.css';

const API='https://api.openligadb.de';
const COMPETITIONS=[/premier league/i,/la liga/i,/serie a/i,/ligue 1/i,/bundesliga/i,/champions league/i,/europa league/i,/afcon/i,/world cup/i,/fa cup/i,/eredivisie/i,/primeira liga/i,/mls/i];
const state={filter:'all',matches:[],allMatches:[],selectedDate:new Date(),season:null,leagueCount:0};
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateKey=d=>{const x=new Date(d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')};
const fmtDate=(d,opts={weekday:'long',day:'numeric',month:'long',year:'numeric'})=>new Intl.DateTimeFormat('en-GB',opts).format(d);
const localTime=d=>new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Africa/Lagos'}).format(new Date(d));
const statusOf=m=>m.matchIsFinished===true?'finished':new Date(m.matchDateTime)>Date.now()?'upcoming':'unconfirmed';
const fullTimeResult=m=>(m.matchResults||[]).filter(r=>/end|final|full/i.test(r.resultName||'')||r.resultTypeID===2).sort((a,b)=>(b.resultTypeID||0)-(a.resultTypeID||0))[0]||null;
const scoreOf=m=>{const r=fullTimeResult(m);return r?[r.pointsTeam1,r.pointsTeam2]:null};
function dateUI(){
 const d=state.selectedDate;
 $('#todayLabel').textContent=fmtDate(d);
 $('#dateInput').value=dateKey(d);
 $('#dateContext').textContent=dateKey(d)===dateKey(new Date())?'TODAY':fmtDate(d,{day:'numeric',month:'short',year:'numeric'}).toUpperCase();
}
function render(){
 const key=dateKey(state.selectedDate);
 let rows=state.allMatches.filter(m=>dateKey(m.matchDateTime)===key);
 if(state.filter==='finished')rows=rows.filter(m=>statusOf(m)==='finished');
 if(state.filter==='upcoming')rows=rows.filter(m=>statusOf(m)==='upcoming');
 if(state.filter==='live')rows=rows.filter(m=>m.matchStatus==='LIVE'||m.matchStatus==='IN_PLAY'||m.matchStatus==='in_play');
 rows.sort((a,b)=>new Date(a.matchDateTime)-new Date(b.matchDateTime));
 state.matches=rows;
 const grid=$('#matchGrid');
 if(!rows.length){
  const msg=state.filter==='live'?'This free source does not publish a verified in-play status or live match clock. We will not label a match live based only on its scheduled kickoff.':'No matches were returned by the connected open-data source for this date and filter.';
  grid.innerHTML='<div class="empty-card"><span class="empty-icon">◎</span><h3>No verified matches to show</h3><p>'+esc(msg)+'</p><p>Try another date or filter. Coverage depends on the competitions recorded by OpenLigaDB.</p></div>';return;
 }
 grid.innerHTML=rows.map(m=>{
  const s=statusOf(m),score=scoreOf(m),home=m.team1?.teamName||'Home team',away=m.team2?.teamName||'Away team';
  const status=s==='finished'?'FULL TIME':s==='upcoming'?'KICK-OFF '+localTime(m.matchDateTime):'STATUS UNCONFIRMED';
  return '<button class="match-card match-open" data-match="'+esc(m.matchID)+'" type="button"><div class="match-top"><span class="league-name">'+esc(m.leagueName||'Football')+'</span><span class="match-status '+s+'">'+status+'</span></div><div class="teams"><div class="team"><span class="team-badge">'+esc(home.slice(0,2).toUpperCase())+'</span><span>'+esc(home)+'</span></div><strong class="score">'+(score?esc(score[0]+' — '+score[1]):'— : —')+'</strong><div class="team away"><span class="team-badge">'+esc(away.slice(0,2).toUpperCase())+'</span><span>'+esc(away)+'</span></div></div><div class="match-bottom"><span>'+esc(fmtDate(new Date(m.matchDateTime),{day:'numeric',month:'short'})+' · '+localTime(m.matchDateTime)+' WAT')+'</span><span>'+esc(m.group?.groupName||'Match details ↗')+'</span></div></button>';
 }).join('');
 grid.querySelectorAll('[data-match]').forEach(b=>b.addEventListener('click',()=>openMatch(b.dataset.match)));
}
async function loadSeason(){
 const season=state.selectedDate.getMonth()<6?state.selectedDate.getFullYear()-1:state.selectedDate.getFullYear();
 if(state.season===season&&state.allMatches.length){dateUI();render();return;}
 $('#matchGrid').innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading verified football records…</p></div>';
 try{
  const cr=await fetch(API+'/getavailableleagues/'+season,{headers:{Accept:'application/json'}});
  if(!cr.ok)throw Error('Competition list unavailable');
  const catalogue=await cr.json();
  const leagues=(Array.isArray(catalogue)?catalogue:[]).filter(l=>(l.sport?.sportName||'').toLowerCase().includes('fußball')&&COMPETITIONS.some(p=>p.test(l.leagueName||'')));
  const unique=[...new Map(leagues.map(l=>[l.leagueShortcut,l])).values()];
  const result=await Promise.all(unique.map(async l=>{try{const r=await fetch(API+'/getmatchdata/'+encodeURIComponent(l.leagueShortcut)+'/'+season,{headers:{Accept:'application/json'}});return r.ok?await r.json():[]}catch{return[]}}));
  state.allMatches=result.flat().filter(m=>m&&m.matchDateTime).sort((a,b)=>new Date(a.matchDateTime)-new Date(b.matchDateTime));
  state.season=season;state.leagueCount=unique.length;
  $('#sourceNote').textContent='Source: OpenLigaDB · '+unique.length+' selected competition feeds · season '+season+'/'+(season+1)+'. Records and coverage vary by competition. Past kickoffs without a confirmed final result are marked unconfirmed. This source does not provide a dependable live clock, lineups or match statistics.';
  dateUI();render();
 }catch(e){$('#matchGrid').innerHTML='<div class="empty-card"><h3>Football data unavailable</h3><p>The source could not be reached. No scores or fixtures have been fabricated.</p><button class="retry-button" id="retryBtn">Try again</button></div>';$('#retryBtn')?.addEventListener('click',()=>{state.season=null;loadSeason()})}
}
async function openMatch(id){
 const m=state.allMatches.find(x=>String(x.matchID)===String(id));if(!m)return;
 const modal=$('#matchModal'),body=$('#matchDetail');
 const score=scoreOf(m),s=statusOf(m);
 body.innerHTML='<div class="loading-card"><span class="loader"></span><p>Loading match record…</p></div>';
 modal.hidden=false;document.body.classList.add('modal-open');
 try{
  const r=await fetch(API+'/getmatchdata/'+encodeURIComponent(id),{headers:{Accept:'application/json'}});
  const detail=r.ok?await r.json():m;
  const goals=Array.isArray(detail.goals)?detail.goals:[];
  const dscore=scoreOf(detail)||score;
  const home=detail.team1?.teamName||m.team1?.teamName||'Home team',away=detail.team2?.teamName||m.team2?.teamName||'Away team';
  const goalHtml=goals.length?'<div class="detail-section"><h3>Goal record</h3><ul class="event-list">'+goals.map(g=>'<li><b>'+esc(g.matchMinute!=null?g.matchMinute+"'":'—')+'</b><span>'+esc(g.goalGetterName||'Scorer not recorded')+'</span><small>'+esc(g.isPenalty?'Penalty':g.isOwnGoal?'Own goal':'Goal')+'</small></li>').join('')+'</ul></div>':'<div class="detail-section"><h3>Match events</h3><p class="detail-muted">No goal events were supplied for this match record.</p></div>';
  body.innerHTML='<div class="detail-league">'+esc(detail.leagueName||m.leagueName||'Football')+' · '+esc(fmtDate(new Date(detail.matchDateTime||m.matchDateTime)))+'</div><div class="detail-scoreboard"><div><span class="detail-crest">'+esc(home.slice(0,2).toUpperCase())+'</span><b>'+esc(home)+'</b></div><strong>'+(dscore?esc(dscore[0]+' — '+dscore[1]):'— : —')+'</strong><div><span class="detail-crest">'+esc(away.slice(0,2).toUpperCase())+'</span><b>'+esc(away)+'</b></div></div><p class="detail-status">'+(s==='finished'?'FULL TIME':s==='upcoming'?'SCHEDULED · '+localTime(m.matchDateTime)+' WAT':'STATUS NOT CONFIRMED')+'</p>'+goalHtml+'<div class="detail-section"><h3>Match information</h3><p class="detail-muted">Venue: '+esc(detail.location?.locationName||'Not supplied')+'</p><p class="detail-muted">Matchday: '+esc(detail.group?.groupName||'Not supplied')+'</p><p class="detail-muted">Last source update: '+esc(detail.lastUpdateDateTime||'Not supplied')+'</p></div><div class="detail-section"><h3>Lineups & statistics</h3><p class="detail-muted">OpenLigaDB does not provide confirmed starting lineups, formations, possession, shots or full match statistics in this record. These are intentionally not estimated or invented.</p></div><p class="detail-source">Data: OpenLigaDB · <a href="https://www.openligadb.de/" target="_blank" rel="noreferrer">Source details</a></p>';
 }catch{body.innerHTML='<p class="detail-muted">The match detail endpoint is temporarily unavailable. The fixture record remains visible in the match list.</p>'}
}
function closeModal(){$('#matchModal').hidden=true;document.body.classList.remove('modal-open')}
$('#closeMatch').addEventListener('click',closeModal);
$('#matchModal').addEventListener('click',e=>{if(e.target===$('#matchModal'))closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
function shiftDate(n){const d=new Date(state.selectedDate);d.setDate(d.getDate()+n);state.selectedDate=d;dateUI();render()}
$('#prevDate').addEventListener('click',()=>shiftDate(-1));$('#nextDate').addEventListener('click',()=>shiftDate(1));
$('#todayBtn').addEventListener('click',()=>{state.selectedDate=new Date();dateUI();render()});
$('#dateInput').addEventListener('change',e=>{if(e.target.value){state.selectedDate=new Date(e.target.value+'T12:00:00');dateUI();render()}});
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{state.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));render()}));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===b));const v=b.dataset.view;$('#sectionTitle').textContent=v==='fixtures'?'Upcoming fixtures':v==='competitions'?'Competitions':v==='news'?'The Touchline':'Match centre';if(v==='competitions')$('#competitionSection').scrollIntoView({behavior:'smooth'});else if(v==='news')document.querySelector('.newsletter').scrollIntoView({behavior:'smooth'});else{$('#mainContent').scrollIntoView({behavior:'smooth'});if(v==='fixtures'){state.filter='upcoming';document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter==='upcoming'));render()}}}));
$('#menuBtn').addEventListener('click',()=>document.querySelector('.desktop-nav').classList.toggle('nav-open'));
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#installBtn').hidden=false});
$('#installBtn').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#installBtn').hidden=true}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
$('#year').textContent=new Date().getFullYear();dateUI();loadSeason();
