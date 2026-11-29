const first=(...values)=>values.find(v=>v!==undefined&&v!==null&&v!=='');
const nameOf=v=>typeof v==='string'?v:first(v?.name,v?.teamName,v?.team_name,v?.shortName,v?.displayName);
const scoreOf=v=>v&&typeof v==='object'?first(v.total,v.goals,v.score,v.value):v;
function finalResult(rows){
 if(!Array.isArray(rows)||!rows.length)return null;
 return rows.find(r=>Number(r?.resultTypeID)===2||/full.?time|end result|final/i.test(String(r?.resultName||'')))||
  [...rows].sort((a,b)=>Number(a?.resultOrderID??a?.resultTypeID??0)-Number(b?.resultOrderID??b?.resultTypeID??0)).at(-1)||null;
}
export function normalizeMatch(match,source='SportScore'){
 const m=match||{},homeObject=m.home_team||m.homeTeam||m.home||m.team1||m.teams?.home||{},awayObject=m.away_team||m.awayTeam||m.away||m.team2||m.teams?.away||{};
 const home=first(nameOf(m.home_team),nameOf(m.homeTeam),nameOf(m.home),nameOf(m.team1),nameOf(m.teams?.home),'Home');
 const away=first(nameOf(m.away_team),nameOf(m.awayTeam),nameOf(m.away),nameOf(m.team2),nameOf(m.teams?.away),'Away');
 const statusObject=typeof m.status==='object'&&m.status?m.status:{};
 const rawStatus=String(first(statusObject.short,statusObject.long,m.match_status,m.state,typeof m.status==='string'?m.status:'')).toLowerCase();
 const halfTime=/half.?time|halftime|\bht\b|break/.test(rawStatus);
 const finished=/finished|full.?time|\bft\b|complete|ended/.test(rawStatus)||m.matchIsFinished===true;
 const live=/live|in[._ -]?(play|progress)|started|\b1h\b|\b2h\b|extra[._ -]?time|penalty[._ -]?shootout|1st[ _-]?half|2nd[ _-]?half|first[ _-]?half|second[ _-]?half/.test(rawStatus)||m.is_live===true||m.live===true||halfTime;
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
  _slug:first(m.slug,m.match_slug,m.id_slug,m.fixture?.slug),_minute:first(m.minute,m.elapsed,m.time?.elapsed,statusObject.elapsed,m.elapsed_time,m.clock),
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
