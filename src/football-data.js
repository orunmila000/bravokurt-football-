const first=(...values)=>values.find(v=>v!==undefined&&v!==null&&v!=='');
const nameOf=v=>typeof v==='string'?v:first(v?.name,v?.teamName,v?.team_name,v?.shortName,v?.displayName);
const scoreOf=v=>v&&typeof v==='object'?first(v.total,v.goals,v.score,v.value):v;
function finalResult(rows){
 if(!Array.isArray(rows)||!rows.length)return null;
 return rows.find(r=>Number(r?.resultTypeID)===2||/full.?time|end result|final/i.test(String(r?.resultName||'')))||
  [...rows].sort((a,b)=>Number(a?.resultOrderID??a?.resultTypeID??0)-Number(b?.resultOrderID??b?.resultTypeID??0)).at(-1)||null;
}
// SportScore list rows carry no slug field; the match slug is the path segment in the url field.
export function slugFromSportScoreUrl(url){
 const m=String(url||'').match(/\/match\/([^/?#]+)/);
 return m?m[1]:undefined;
}
export function normalizeMatch(match,source='SportScore'){
 const m=match||{},homeObject=m.home_team||m.homeTeam||m.home||m.team1||m.teams?.home||{},awayObject=m.away_team||m.awayTeam||m.away||m.team2||m.teams?.away||{};
 const home=first(nameOf(m.home_team),nameOf(m.homeTeam),nameOf(m.home),nameOf(m.team1),nameOf(m.teams?.home),'Home');
 const away=first(nameOf(m.away_team),nameOf(m.awayTeam),nameOf(m.away),nameOf(m.team2),nameOf(m.teams?.away),'Away');
 const statusObject=typeof m.status==='object'&&m.status?m.status:{};
 const baseStatus=String(first(statusObject.short,statusObject.long,m.match_status,m.state,typeof m.status==='string'?m.status:'')).toLowerCase();
 // SportScore sends a generic status ("live"/"upcoming") plus a precise status_text ("2nd half", "Half time", "Postponed").
 const detailStatus=String(m.status_text||'').toLowerCase();
 const rawStatus=detailStatus&&detailStatus!=='finished'&&detailStatus!=='not started'?detailStatus:baseStatus;
 const postponed=/postpone|cancel|abandon|suspend|walkover|awarded/.test(rawStatus+' '+baseStatus);
 const delayed=/delay|interrupt/.test(rawStatus);
 const halfTime=/half.?time|halftime|\bht\b|break/.test(rawStatus);
 const finished=/finished|full.?time|\bft\b|complete|ended/.test(rawStatus)||m.matchIsFinished===true;
 const live=(/live|in[._ -]?(play|progress)|started|\b1h\b|\b2h\b|extra[._ -]?time|penalty[._ -]?shootout|1st[ _-]?half|2nd[ _-]?half|first[ _-]?half|second[ _-]?half/.test(rawStatus)||m.is_live===true||m.live===true||halfTime)&&!postponed;
 const rawKickoff=first(m.matchDateTimeUTC,m.kickoff_utc,m.kickoffUtc,m.kickoff_at,m.kickoff,m.start_time,m.scheduled_at,m.date,m.matchDateTime,m.fixture?.date,m.start?.date,typeof m.time==='string'?m.time:null,m.timestamp);
 let kickoff=rawKickoff;
 if(typeof rawKickoff==='number'||(typeof rawKickoff==='string'&&/^\d{10,13}$/.test(rawKickoff))){const n=Number(rawKickoff);kickoff=new Date(n<1e12?n*1000:n).toISOString();}
 const sc=m.score||m.scores||{},result=finalResult(m.matchResults);
 const hs=first(scoreOf(sc.live?.home),scoreOf(sc.current?.home),scoreOf(sc.fulltime?.home),scoreOf(sc.full_time?.home),scoreOf(sc.final?.home),scoreOf(sc.home),m.home_score,m.homeScore,scoreOf(m.goals?.home),scoreOf(m.result?.home),result?.pointsTeam1);
 const as=first(scoreOf(sc.live?.away),scoreOf(sc.current?.away),scoreOf(sc.fulltime?.away),scoreOf(sc.full_time?.away),scoreOf(sc.final?.away),scoreOf(sc.away),m.away_score,m.awayScore,scoreOf(m.goals?.away),scoreOf(m.result?.away),result?.pointsTeam2);
 return {...m,_source:source,_home:String(home),_away:String(away),
  _homeLogo:first(homeObject.logo,homeObject.crest,homeObject.image,homeObject.teamIconUrl,m.home_logo,m.homeTeamLogo,m.team1?.logo,m.team1?.teamIconUrl,m.teams?.home?.logo),
  _awayLogo:first(awayObject.logo,awayObject.crest,awayObject.image,awayObject.teamIconUrl,m.away_logo,m.awayTeamLogo,m.team2?.logo,m.team2?.teamIconUrl,m.teams?.away?.logo),
  _league:String(first(typeof m.competition==='string'?m.competition:null,m.competition?.name,m.competition_name,m.league?.name,typeof m.league==='string'?m.league:null,m.leagueName,m.tournament?.name,'Football')),
  _leagueLogo:first(m.competition?.logo,m.league?.logo,m.competition_logo),_leagueSlug:first(m.competition?.slug,m.league?.slug,m.competition_slug,m.leagueSlug),
  _date:kickoff,_rawStatus:rawStatus,_live:live,_halfTime:halfTime,_finished:finished,_hs:hs,_as:as,
  _slug:first(m.slug,m.match_slug,m.id_slug,m.fixture?.slug,slugFromSportScoreUrl(m.url)),_minute:first(m.minute,m.live_minute,m.elapsed,m.time?.elapsed,statusObject.elapsed,m.elapsed_time,m.clock),_postponed:postponed,_delayed:delayed,_popular:m.competition_popular===true,
  _id:first(m.id,m.match_id,m.matchID,m.fixture?.id),_events:Array.isArray(m.timeline)?m.timeline:Array.isArray(m.events)?m.events:Array.isArray(m.goals)?m.goals:[]
 };
}
export function getMatchRows(payload){
 const candidates=[Array.isArray(payload)?payload:null,payload?.matches,payload?.fixtures,payload?.results,payload?.data?.matches,payload?.data?.fixtures,payload?.data?.results,payload?.data?.items,payload?.data,payload?.items];
 return candidates.find(Array.isArray)||[];
}
export function utcDatesForWATDate(date){
 const [y,m,d]=date.split('-').map(Number),noon=new Date(Date.UTC(y,m-1,d,12));
 return [new Date(noon.getTime()-86400000).toISOString().slice(0,10),noon.toISOString().slice(0,10)];
}
export function dateKeyWAT(value){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}

// ESPN public scoreboard (site.api.espn.com): free, keyless and CORS-enabled. Used to complete days
// where SportScore's 200-row cap cuts off later kick-offs, and for league tables.
export function espnEventToMatch(event){
 const e=event||{},c=(Array.isArray(e.competitions)&&e.competitions[0])||{};
 const comps=Array.isArray(c.competitors)?c.competitors:[];
 const homeC=comps.find(x=>x.homeAway==='home')||comps[0]||{},awayC=comps.find(x=>x.homeAway==='away')||comps[1]||{};
 const type=e.status?.type||c.status?.type||{},state=String(type.state||'');
 const name=String(type.name||''),desc=String(type.description||type.detail||'');
 const postponed=/postpone|cancel|abandon|forfeit/i.test(name+' '+desc);
 const live=state==='in'&&!postponed,finished=state==='post'&&type.completed!==false&&!postponed;
 const statusText=live?(/half|extra/i.test(desc)?desc:'live'):finished?(/pen/i.test(name)?'finished penalties':/aet|extra/i.test(name+' '+desc)?'finished extra time':'finished'):postponed?'postponed':/delay/i.test(name+' '+desc)?'delayed':'upcoming';
 const started=live||finished;
 const league=String(c.altGameNote||'').split(',')[0].trim()||'Football';
 const clock=live?String(e.status?.displayClock||'').replace(/'/g,''):undefined;
 return normalizeMatch({
  id:'espn-'+e.id,_espnId:e.id,
  home:homeC.team?.displayName||homeC.team?.name,away:awayC.team?.displayName||awayC.team?.name,
  home_logo:homeC.team?.logo,away_logo:awayC.team?.logo,
  home_score:started&&homeC.score!==undefined&&homeC.score!==''?homeC.score:null,
  away_score:started&&awayC.score!==undefined&&awayC.score!==''?awayC.score:null,
  status:live?'live':finished?'finished':postponed?'postponed':'upcoming',status_text:statusText,
  live_minute:clock||undefined,
  time:e.date||c.date,competition:league,
  venue:c.venue?.fullName||e.venue?.displayName
 },'ESPN');
}
export function normalizeTeamName(name){
 return String(name||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/\b(fc|cf|afc|sc|ac|fk|sk|cd|ud|sv|bk|if)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim();
}
export function matchKey(m){
 return normalizeTeamName(m._home)+'|'+normalizeTeamName(m._away);
}
export function espnStandingsRows(payload){
 const groups=Array.isArray(payload?.children)?payload.children:[];
 const entries=groups.flatMap(g=>Array.isArray(g?.standings?.entries)?g.standings.entries:[]);
 const stat=(e,n)=>{const s=(e.stats||[]).find(x=>x.name===n);return s?(s.displayValue??s.value):undefined};
 return entries.map(e=>({
  position:Number(stat(e,'rank'))||undefined,
  team:{name:e.team?.displayName||e.team?.name,logo:Array.isArray(e.team?.logos)?e.team.logos[0]?.href:undefined},
  played:stat(e,'gamesPlayed'),won:stat(e,'wins'),drawn:stat(e,'ties'),lost:stat(e,'losses'),
  goal_difference:stat(e,'pointDifferential'),points:stat(e,'points')
 })).sort((a,b)=>(a.position??999)-(b.position??999));
}
