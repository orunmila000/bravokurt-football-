import './style.css';
const API = 'https://api.openligadb.de';
const SEASON = 2026;
const COMPETITION_NAMES = [/bundesliga/i, /premier league/i, /la liga/i, /serie a/i, /ligue 1/i, /champions league/i];
const state = { filter: 'all', view: 'scores', matches: [], loaded: false };
const $ = (s) => document.querySelector(s);
const date = new Date();
$('#todayLabel').textContent = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
$('#year').textContent = date.getFullYear();

function statusOf(match) {
  // Do not infer live status from kickoff time. OpenLigaDB's basic match record
  // does not provide a verified in-play clock/current-score stream.
  if (match.matchIsFinished === true) return 'finished';
  const kickoff = new Date(match.matchDateTime).getTime();
  if (Number.isFinite(kickoff) && kickoff > Date.now()) return 'upcoming';
  return 'unconfirmed';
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
    const timeText = status === 'finished' ? 'FULL TIME' : status === 'unconfirmed' ? 'STATUS NOT CONFIRMED' : new Intl.DateTimeFormat('en', {hour:'2-digit', minute:'2-digit'}).format(time);
    return `<article class="match-card"><div class="match-top"><span class="league-name">${esc(m.leagueName || 'Football')}</span><span class="match-status ${status}">${status === 'unconfirmed' ? 'STATUS UNCONFIRMED' : status === 'finished' ? 'FT' : 'UPCOMING'}</span></div><div class="teams"><div class="team"><span class="team-badge">${esc((m.team1?.teamName || 'T').slice(0,2).toUpperCase())}</span><span>${esc(m.team1?.teamName || 'Home team')}</span></div><strong class="score">${score ? score[0] + ' — ' + score[1] : '— : —'}</strong><div class="team away"><span class="team-badge">${esc((m.team2?.teamName || 'T').slice(0,2).toUpperCase())}</span><span>${esc(m.team2?.teamName || 'Away team')}</span></div></div><div class="match-bottom"><span>${esc(timeText)}</span><span>${esc(m.group?.groupName || 'Matchday')}</span></div></article>`;
  }).join('');
}
async function loadMatches() {
  $('#matchGrid').innerHTML = '<div class="loading-card"><span class="loader"></span><p>Connecting to the match centre…</p></div>';
  try {
    const leagueResponse = await fetch(`${API}/getavailableleagues/${SEASON}`, {headers:{'Accept':'application/json'}});
    if (!leagueResponse.ok) throw new Error('Competition catalogue unavailable');
    const catalogue = await leagueResponse.json();
    const leagues = (Array.isArray(catalogue) ? catalogue : []).filter(l =>
      l.sport?.sportName?.toLowerCase().includes('fußball') &&
      COMPETITION_NAMES.some(pattern => pattern.test(l.leagueName || ''))
    );
    const unique = [...new Map(leagues.map(l => [l.leagueShortcut, l])).values()].slice(0, 8);
    const results = await Promise.all(unique.map(async league => {
      const response = await fetch(`${API}/getmatchdata/${encodeURIComponent(league.leagueShortcut)}/${SEASON}`, {headers:{'Accept':'application/json'}});
      if (!response.ok) return [];
      return response.json();
    }));
    const all = results.flat().filter(m => m && m.matchDateTime);
    const startDate = new Date(); startDate.setDate(startDate.getDate() - 1);
    const endDate = new Date(); endDate.setDate(endDate.getDate() + 7);
    state.matches = all.filter(m => new Date(m.matchDateTime) >= startDate && new Date(m.matchDateTime) <= endDate)
      .sort((a,b) => new Date(a.matchDateTime) - new Date(b.matchDateTime));
    state.loaded = true;
    $('#sourceNote').textContent = `Source: OpenLigaDB (ODbL 1.0). ${unique.length} selected competition feeds checked for the 2026/27 season. This feed does not verify in-play scores; past kickoffs are marked unconfirmed, never falsely labelled LIVE.`;
    render();
  } catch {
    state.loaded = true;
    $('#matchGrid').innerHTML = '<div class="empty-card"><span class="empty-icon">↗</span><h3>Match data is unavailable</h3><p>We could not reach the current data source. No scores are being guessed or generated. Please try again shortly.</p><button class="retry-button" id="retryBtn">Try again</button></div>';
    $('#retryBtn')?.addEventListener('click', loadMatches);
  }
  if (!state.matches.length && state.loaded && !$('#retryBtn')) {
    $('#matchGrid').innerHTML = '<div class="empty-card"><span class="empty-icon">◎</span><h3>No verified matches returned</h3><p>The connected open-data feed returned no matches for its selected competitions in this date window. This is not a claim that no football is being played worldwide.</p><button class="retry-button" id="retryBtn">Refresh data</button></div>';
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
