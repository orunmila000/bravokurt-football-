import './style.css';
const API = 'https://api.openligadb.de';
const state = { filter: 'all', view: 'scores', matches: [], loaded: false };
const $ = (s) => document.querySelector(s);
const date = new Date();
$('#todayLabel').textContent = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
$('#year').textContent = date.getFullYear();

function statusOf(match) {
  const result = match.matchResults?.find(r => r.resultTypeID === 2) || match.matchResults?.[0];
  if (result && match.matchIsFinished) return 'finished';
  if (match.matchIsFinished) return 'finished';
  const kickoff = new Date(match.matchDateTime);
  return kickoff <= new Date() ? 'live' : 'upcoming';
}
function scoreOf(match) {
  const result = [...(match.matchResults || [])].sort((a,b) => (b.resultTypeID || 0) - (a.resultTypeID || 0))[0];
  return result ? [result.pointsTeam1, result.pointsTeam2] : null;
}
function esc(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function render() {
  const items = state.matches.filter(m => state.filter === 'all' || statusOf(m) === state.filter);
  const grid = $('#matchGrid');
  if (!items.length) {
    grid.innerHTML = '<div class="empty-card"><span class="empty-icon">◎</span><h3>No matches in this view</h3><p>There are no verified matches to show right now. Check another filter or return when fixtures are available.</p></div>';
    return;
  }
  grid.innerHTML = items.slice(0, 18).map(m => {
    const status = statusOf(m), score = scoreOf(m), time = new Date(m.matchDateTime);
    const timeText = status === 'finished' ? 'FULL TIME' : status === 'live' ? 'IN PROGRESS' : new Intl.DateTimeFormat('en', {hour:'2-digit', minute:'2-digit'}).format(time);
    return `<article class="match-card"><div class="match-top"><span class="league-name">${esc(m.leagueName || 'Football')}</span><span class="match-status ${status}">${status === 'live' ? '<i></i> LIVE' : status === 'finished' ? 'FT' : 'UPCOMING'}</span></div><div class="teams"><div class="team"><span class="team-badge">${esc((m.team1?.teamName || 'T').slice(0,2).toUpperCase())}</span><span>${esc(m.team1?.teamName || 'Home team')}</span></div><strong class="score">${score ? score[0] + ' — ' + score[1] : '— : —'}</strong><div class="team away"><span class="team-badge">${esc((m.team2?.teamName || 'T').slice(0,2).toUpperCase())}</span><span>${esc(m.team2?.teamName || 'Away team')}</span></div></div><div class="match-bottom"><span>${esc(timeText)}</span><span>${esc(m.group?.groupName || 'Matchday')}</span></div></article>`;
  }).join('');
}
async function loadMatches() {
  try {
    const leagueIds = [426, 433, 436, 442];
    const requests = leagueIds.map(id => fetch(`${API}/getmatchdata/${id}`, {headers:{'Accept':'application/json'}}).then(r => r.ok ? r.json() : []).catch(() => []));
    const results = await Promise.all(requests);
    const all = results.flat().filter(m => m && m.matchDateTime);
    const start = new Date(); start.setDate(start.getDate() - 1);
    const end = new Date(); end.setDate(end.getDate() + 7);
    state.matches = all.filter(m => new Date(m.matchDateTime) >= start && new Date(m.matchDateTime) <= end)
      .sort((a,b) => new Date(a.matchDateTime) - new Date(b.matchDateTime));
    state.loaded = true;
    $('#sourceNote').textContent = 'Source: OpenLigaDB · Selected competition coverage only. Match data may be delayed; team artwork and competition coverage are subject to separate rights.';
    render();
  } catch {
    $('#matchGrid').innerHTML = '<div class="empty-card"><span class="empty-icon">↗</span><h3>Match data is unavailable</h3><p>We could not reach the current data source. No scores are being guessed or generated. Please try again shortly.</p><button class="retry-button" id="retryBtn">Try again</button></div>';
    $('#retryBtn')?.addEventListener('click', loadMatches);
  }
  if (!state.matches.length && state.loaded) {
    $('#matchGrid').innerHTML = '<div class="empty-card"><span class="empty-icon">◎</span><h3>No verified matches returned</h3><p>The connected open-data feed did not return matches for its selected leagues in this date window. This is not a claim that no football is being played worldwide.</p><button class="retry-button" id="retryBtn">Refresh data</button></div>';
    $('#retryBtn')?.addEventListener('click', loadMatches);
  }
}
document.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
  state.filter = btn.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b === btn));
  render();
}));
document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b === btn));
  state.view = btn.dataset.view;
  const titles = {scores:'Match centre',fixtures:'Upcoming fixtures',competitions:'Competitions',news:'The Touchline'};
  $('#sectionTitle').textContent = titles[state.view];
  if (state.view === 'competitions') $('#competitionSection').scrollIntoView({behavior:'smooth'});
  else if (state.view === 'news') document.querySelector('.newsletter').scrollIntoView({behavior:'smooth'});
  else $('#mainContent').scrollIntoView({behavior:'smooth'});
  if (state.view === 'fixtures') { state.filter = 'upcoming'; document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter==='upcoming')); render(); }
  if (state.view === 'scores') { state.filter = 'all'; document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all')); render(); }
}));
$('#menuBtn').addEventListener('click', () => document.querySelector('.desktop-nav').classList.toggle('nav-open'));
let installPrompt;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('#installBtn').hidden = false; });
$('#installBtn').addEventListener('click', async () => { if (installPrompt) { installPrompt.prompt(); installPrompt = null; $('#installBtn').hidden = true; } });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
loadMatches();
