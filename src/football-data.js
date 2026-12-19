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
  _leagueLogo:first(m.competition?.logo,m.league?.logo,m.competition_logo),_homeSlug:m.home_slug||undefined,_awaySlug:m.away_slug||undefined,_leagueSlug:first(m.competition?.slug,m.league?.slug,m.competition_slug,m.leagueSlug),
  _country:typeof m.country==='string'?m.country:m.country?.name,_countryLogo:first(m.country_logo,m.country?.logo),_venue:typeof m.venue==='string'?m.venue:m.venue?.name,
  _date:safeISODate(kickoff)??kickoff,_rawStatus:rawStatus,_live:live,_halfTime:halfTime,_finished:finished,_hs:hs,_as:as,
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


// ---------------------------------------------------------------------------
// Dates, countries and competition ordering
// ---------------------------------------------------------------------------
// Returns a full ISO string, or undefined when the value cannot be parsed. ESPN sends
// "2026-12-16T14:30Z" (no seconds), which older Safari versions reject, so seconds are added.
export function safeISODate(value){
 if(value===undefined||value===null||value==='')return undefined;
 let v=value;
 if(typeof v==='string'){
  v=v.trim();
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(Z|[+-]\d{2}:?\d{2})$/.test(v))v=v.replace(/(T\d{2}:\d{2})/,'$1:00');
  if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v))v=v.replace(' ','T');
  if(/^\d{10,13}$/.test(v))v=Number(v);
 }
 if(typeof v==='number')v=v<1e12?v*1000:v;
 const d=new Date(v);
 return Number.isNaN(d.getTime())?undefined:d.toISOString();
}
const DEMONYMS=[['english','England'],['scottish','Scotland'],['welsh','Wales'],['spanish','Spain'],['italian','Italy'],['german','Germany'],['french','France'],['dutch','Netherlands'],['portuguese','Portugal'],['belgian','Belgium'],['turkish','Turkey'],['greek','Greece'],['saudi','Saudi Arabia'],['japanese','Japan'],['korean','South Korea'],['chinese','China'],['indian','India'],['australian','Australia'],['american','USA'],['mexican','Mexico'],['brazilian','Brazil'],['argentine','Argentina'],['colombian','Colombia'],['chilean','Chile'],['peruvian','Peru'],['bolivian','Bolivia'],['ecuadorian','Ecuador'],['uruguayan','Uruguay'],['paraguayan','Paraguay'],['honduran','Honduras'],['costa rican','Costa Rica'],['egyptian','Egypt'],['nigerian','Nigeria'],['ghanaian','Ghana'],['kenyan','Kenya'],['moroccan','Morocco'],['south african','South Africa'],['austrian','Austria'],['swiss','Switzerland'],['danish','Denmark'],['swedish','Sweden'],['norwegian','Norway'],['polish','Poland'],['russian','Russia'],['ukrainian','Ukraine'],['croatian','Croatia'],['serbian','Serbia'],['czech','Czech Republic'],['romanian','Romania'],['qatari','Qatar'],['emirati','UAE'],['iranian','Iran'],['iraqi','Iraq'],['indonesian','Indonesia'],['thai','Thailand'],['vietnamese','Vietnam'],['malaysian','Malaysia']];
const LEAGUE_COUNTRY=[[/carabao|efl cup|fa cup|wsl|premier league 2|^championship$/i,'England'],[/copa del rey|liga f\b|laliga|la liga/i,'Spain'],[/coppa italia|serie a\b/i,'Italy'],[/dfb|bundesliga/i,'Germany'],[/coupe de france|ligue 1/i,'France'],[/knvb|eredivisie/i,'Netherlands'],[/ta[cç]a de portugal|primeira liga|liga portugal/i,'Portugal'],[/npfl|nigeria/i,'Nigeria'],[/liga fpd/i,'Costa Rica'],[/^mls|major league soccer/i,'USA'],[/uefa|europa|conference league|champions league/i,'Europe'],[/caf |afcon|africa cup/i,'Africa'],[/concacaf/i,'North America'],[/conmebol|libertadores|sudamericana/i,'South America'],[/afc /i,'Asia'],[/world cup|intercontinental|club friendly|friendl|fifa/i,'World']];
export function countryForLeague(league,country){
 if(country&&String(country).trim())return String(country).trim();
 const l=String(league||'');
 for(const [re,c] of LEAGUE_COUNTRY)if(re.test(l))return c;
 const lower=l.toLowerCase();
 for(const [dem,c] of DEMONYMS)if(lower.startsWith(dem+' ')||lower.includes(' '+dem+' '))return c;
 return 'World';
}
const FLAG_CODES={England:'gb-eng',Scotland:'gb-sct',Wales:'gb-wls',Spain:'ES',Italy:'IT',Germany:'DE',France:'FR',Netherlands:'NL',Portugal:'PT',Belgium:'BE',Turkey:'TR',Greece:'GR','Saudi Arabia':'SA',Japan:'JP','South Korea':'KR',China:'CN',India:'IN',Australia:'AU',USA:'US',Mexico:'MX',Brazil:'BR',Argentina:'AR',Colombia:'CO',Chile:'CL',Peru:'PE',Bolivia:'BO',Ecuador:'EC',Uruguay:'UY',Paraguay:'PY',Honduras:'HN','Costa Rica':'CR',Egypt:'EG',Nigeria:'NG',Ghana:'GH',Kenya:'KE',Morocco:'MA','South Africa':'ZA',Austria:'AT',Switzerland:'CH',Denmark:'DK',Sweden:'SE',Norway:'NO',Poland:'PL',Russia:'RU',Ukraine:'UA',Croatia:'HR',Serbia:'RS','Czech Republic':'CZ',Romania:'RO',Qatar:'QA',UAE:'AE',Iran:'IR',Iraq:'IQ',Indonesia:'ID',Thailand:'TH',Vietnam:'VN',Malaysia:'MY'};
export function flagEmoji(country){
 const code=FLAG_CODES[country];
 if(code==='gb-eng')return '🏴󠁧󠁢󠁥󠁮󠁧󠁿';if(code==='gb-sct')return '🏴󠁧󠁢󠁳󠁣󠁴󠁿';if(code==='gb-wls')return '🏴󠁧󠁢󠁷󠁬󠁳󠁿';
 if(code&&/^[A-Z]{2}$/.test(code))return String.fromCodePoint(...[...code].map(c=>0x1F1E6+c.charCodeAt(0)-65));
 if(country==='Europe')return '🇪🇺';
 return '🌍';
}
const TOP_COMPETITIONS=[/uefa champions league|^champions league/,/(england|english).*premier league$|^premier league$/,/(spain|spanish).*la ?liga$|^la ?liga$/,/(italy|italian).*serie a$|^serie a$/,/(germany|german).*bundesliga$|^bundesliga$/,/(france|french).*ligue 1$|^ligue 1$/,/europa league/,/conference league/,/nigeria|npfl/,/caf champions|africa cup of nations|afcon/,/world cup/,/fa cup/,/carabao|efl cup/,/copa del rey/,/coppa italia/,/dfb/,/saudi.*pro league/,/^mls|major league soccer/,/eredivisie/,/primeira liga|liga portugal/,/(england|english).*championship/];
export function competitionRank(league,country,popular){
 const key=(String(country||'')+' '+String(league||'')).toLowerCase().trim();
 const l=String(league||'').toLowerCase().trim();
 const i=TOP_COMPETITIONS.findIndex(re=>re.test(key)||re.test(l));
 if(i>=0)return i;
 return popular?50:100;
}
// Keep only the fields the UI needs, so the day cache stays small (localStorage is ~5 MB on iPhone).
export function compactMatch(m){
 const out={};
 for(const k of ['_source','_home','_away','_homeLogo','_awayLogo','_league','_leagueLogo','_country','_countryLogo','_date','_rawStatus','_live','_halfTime','_finished','_postponed','_delayed','_popular','_hs','_as','_slug','_minute','_minuteAt','_id','_espnId','_venue','_homeSlug','_awaySlug','_leagueSlug'])if(m[k]!==undefined&&m[k]!==null&&m[k]!=='')out[k]=m[k];
 return out;
}

// ---------------------------------------------------------------------------
// Fixture matching between providers
// ---------------------------------------------------------------------------
const GENERIC_TOKENS=new Set(['city','united','real','club','sporting','athletic','atletico','inter','fc','sc','ac','cf','de','la','el','al','the','and','town','county','rovers','wanderers','u19','u20','u21','u23','women','w','ii','b','fk','sk','cd','ud','sv','afc','sd','deportivo','racing','olympique','stade','borussia','union','saint','st','san','santa','dynamo','dinamo','sport','sports','academy','fk','nk','hnk','ca','cs','ss','us','as','calcio','1','2','del','los','las','der','den','van','von','des','les','dos','das','copa','rey','cup','liga','league','serie','highlights','extended','football','futbol','vs']);
function distinctTokens(name){return normalizeTeamName(name).split(' ').filter(t=>t.length>=3&&!GENERIC_TOKENS.has(t))}
export function teamsSimilar(a,b){
 const x=normalizeTeamName(a),y=normalizeTeamName(b);
 if(!x||!y)return false;
 if(x===y||x.includes(y)||y.includes(x))return true;
 const tx=distinctTokens(a),ty=new Set(distinctTokens(b));
 return tx.some(t=>ty.has(t));
}
export function sameFixture(a,b){
 if(!a||!b)return false;
 const ta=Date.parse(a._date),tb=Date.parse(b._date);
 if(Number.isNaN(ta)||Number.isNaN(tb)||Math.abs(ta-tb)>3*60*60*1000)return false;
 if(matchKey(a)===matchKey(b))return true;
 return teamsSimilar(a._home,b._home)&&teamsSimilar(a._away,b._away);
}
// Merge provider lists: SportScore is the primary list; ESPN fills gaps and adds its event id
// (used for richer lineups and statistics in the match centre).
export function mergeMatchLists(primary,secondary){
 const out=primary.map(m=>({...m}));
 for(const s of secondary){
  const hit=out.find(m=>sameFixture(m,s));
  if(hit){
   if(!hit._espnId&&s._espnId)hit._espnId=s._espnId;
   if(!hit._venue&&s._venue)hit._venue=s._venue;
   if(hit._minute===undefined&&s._minute!==undefined)hit._minute=s._minute;
   if(!hit._homeLogo&&s._homeLogo)hit._homeLogo=s._homeLogo;
   if(!hit._awayLogo&&s._awayLogo)hit._awayLogo=s._awayLogo;
  }else out.push({...s});
 }
 return out;
}

// ---------------------------------------------------------------------------
// Match centre parsers
// ---------------------------------------------------------------------------
const num=v=>{const n=parseFloat(String(v??'').replace('%',''));return Number.isFinite(n)?n:null};
function eventKind(text){
 const t=String(text||'').toLowerCase();
 if(/own.?goal/.test(t))return 'own-goal';
 if(/penalty.*(miss|saved)|missed.*penalty/.test(t))return 'pen-miss';
 if(/goal|penalty.*scored|scored/.test(t))return 'goal';
 if(/second yellow|yellow.?red|red/.test(t))return 'red';
 if(/yellow/.test(t))return 'yellow';
 if(/sub/.test(t))return 'sub';
 if(/var/.test(t))return 'var';
 if(/half.?time|halftime/.test(t))return 'ht';
 return 'other';
}
export function lineupLines(players){
 // Groups a starting XI into pitch lines from goalkeeper to attack using position codes.
 const rank=p=>{
  const s=String(p.pos||'').toUpperCase();
  if(/^G|GK|GOAL/.test(s))return 0;
  if(/^(CD|CB|LB|RB|LWB|RWB|D|SW|DEF)/.test(s))return 1;
  if(/^(DM|CDM)/.test(s))return 2;
  if(/^(AM|CAM|SS)/.test(s))return 4;
  if(/^(F|CF|ST|LW|RW|FW|ATT)/.test(s))return 5;
  if(/^(M|CM|LM|RM|MID)/.test(s))return 3;
  return 3;
 };
 const side=p=>{const s=String(p.pos||'').toUpperCase();return /(^L|-L$|^LW|^LB|^LM)/.test(s)?0:/(^R|-R$|^RW|^RB|^RM)/.test(s)?2:1};
 const lines=[];
 for(const p of players){const r=rank(p);(lines[r]||(lines[r]=[])).push(p)}
 return lines.filter(Boolean).map(line=>line.sort((a,b)=>side(a)-side(b)));
}
const ESPN_STATS=[['possessionPct','Possession','%'],['totalShots','Total shots'],['shotsOnTarget','Shots on target'],['blockedShots','Blocked shots'],['wonCorners','Corners'],['offsides','Offsides'],['foulsCommitted','Fouls'],['yellowCards','Yellow cards'],['redCards','Red cards'],['saves','Goalkeeper saves'],['totalPasses','Passes'],['accuratePasses','Accurate passes'],['totalTackles','Tackles'],['totalClearance','Clearances']];
export function espnSummaryToDetail(sum){
 const s=sum||{};
 const comp=s.header?.competitions?.[0]||{};
 const competitors=Array.isArray(comp.competitors)?comp.competitors:[];
 const homeId=String(competitors.find(c=>c.homeAway==='home')?.team?.id||competitors.find(c=>c.homeAway==='home')?.id||'');
 const rosters=Array.isArray(s.rosters)?s.rosters:[];
 const team=h=>{
  const r=rosters.find(x=>x.homeAway===h);if(!r)return null;
  const map=p=>({name:p.athlete?.displayName||p.athlete?.fullName,number:p.jersey,pos:p.position?.abbreviation,subIn:!!p.subbedIn,subOut:!!p.subbedOut});
  const list=Array.isArray(r.roster)?r.roster:[];
  return {name:r.team?.displayName,formation:r.formation||null,xi:list.filter(p=>p.starter).map(map),subs:list.filter(p=>!p.starter).map(map)};
 };
 const events=(Array.isArray(s.keyEvents)?s.keyEvents:[]).map(e=>{
  const kind=eventKind((e.type?.type||'')+' '+(e.type?.text||''));
  const players=(e.participants||[]).map(p=>p.athlete?.displayName).filter(Boolean);
  return {minute:String(e.clock?.displayValue||'').replace(/'/g,''),kind,label:e.type?.text,player:kind==='sub'?players[0]:players[0],extra:kind==='sub'?players[1]:kind==='goal'?players[1]:undefined,side:e.team?.id?(String(e.team.id)===homeId?'home':'away'):null};
 }).filter(e=>e.kind!=='other');
 const teams=Array.isArray(s.boxscore?.teams)?s.boxscore.teams:[];
 const ht=teams.find(t=>String(t.team?.id)===homeId)||teams[0],at=teams.find(t=>t!==ht)||teams[1];
 const val=(t,n)=>num((t?.statistics||[]).find(x=>x.name===n)?.displayValue);
 const stats=[];
 if(ht&&at){
  for(const [n,label,suffix] of ESPN_STATS){const h=val(ht,n),a=val(at,n);if(h===null&&a===null)continue;stats.push({label,home:h??0,away:a??0,suffix:suffix||''})}
  const hp=val(ht,'accuratePasses'),htot=val(ht,'totalPasses'),ap=val(at,'accuratePasses'),atot=val(at,'totalPasses');
  if(htot&&atot)stats.splice(stats.findIndex(x=>x.label==='Accurate passes')+1||stats.length,0,{label:'Pass accuracy',home:Math.round(100*hp/htot),away:Math.round(100*ap/atot),suffix:'%'});
 }
 const form=(Array.isArray(s.lastFiveGames)?s.lastFiveGames:[]).map(t=>({team:t.team?.displayName,results:(t.events||[]).map(e=>({r:e.gameResult,score:e.score,opponent:e.opponent?.displayName,date:safeISODate(e.gameDate)}))}));
 const h2h=(Array.isArray(s.headToHeadGames)?s.headToHeadGames:[]).flatMap(g=>(g.events||[]).map(e=>({date:safeISODate(e.gameDate),score:e.score,home:e.homeTeamId===g.team?.id?g.team?.displayName:e.opponent?.displayName,away:e.homeTeamId===g.team?.id?e.opponent?.displayName:g.team?.displayName,league:e.leagueName})));
 const group=s.standings?.groups?.[0];
 const st=(e,n)=>(e.stats||[]).find(x=>x.name===n)?.displayValue;
 const table=group?{name:s.standings?.header||'',rows:(group.standings?.entries||[]).map(e=>({pos:num(st(e,'rank')),team:typeof e.team==='string'?e.team:e.team?.displayName,id:String(e.id||e.team?.id||''),p:st(e,'gamesPlayed'),w:st(e,'wins'),d:st(e,'ties'),l:st(e,'losses'),gd:st(e,'pointDifferential'),pts:st(e,'points')})).sort((a,b)=>(a.pos??99)-(b.pos??99))}:null;
 return {source:'ESPN',events,lineups:{home:team('home'),away:team('away')},stats,form,h2h,table,
  venue:s.gameInfo?.venue?.fullName,referee:(s.gameInfo?.officials||[]).map(o=>o.displayName).filter(Boolean).join(', ')||undefined,attendance:s.gameInfo?.attendance||undefined,teamIds:{home:homeId}};
}
export function sportScoreDetailToDetail(match){
 const m=match||{};
 const lu=m.lineups||{};
 const mapP=p=>({name:p.name||p.player?.name,number:p.number??p.shirt_number,pos:p.position,subIn:!!p.subbed_in,subOut:!!p.subbed_out});
 const team=(side)=>{
  const xi=Array.isArray(lu[side+'_xi'])?lu[side+'_xi']:Array.isArray(lu[side]?.players)?lu[side].players:[];
  const subs=Array.isArray(lu[side+'_subs'])?lu[side+'_subs']:[];
  if(!xi.length&&!subs.length)return null;
  return {name:side==='home'?m.home:m.away,formation:lu[side+'_formation']||null,coach:lu[side+'_coach']||null,xi:xi.map(mapP),subs:subs.map(mapP)};
 };
 const events=(Array.isArray(m.incidents)?m.incidents:[]).map(e=>{
  const kind=e.is_sub?'sub':eventKind(e.type);
  return {minute:String(e.time??''),kind,label:e.type,player:kind==='sub'?e.player_in||e.player:e.player,extra:kind==='sub'?e.player_out:e.assist||undefined,side:e.side==='home'||e.side==='away'?e.side:null};
 }).filter(e=>e.kind!=='other'||e.player);
 const stats=(Array.isArray(m.stats)?m.stats:[]).map(x=>({label:x.label||x.name,home:num(x.home)??0,away:num(x.away)??0,suffix:x.suffix||''}));
 const ht=m.home_ht_score!==undefined&&m.home_ht_score!==null&&m.away_ht_score!==undefined&&m.away_ht_score!==null?m.home_ht_score+' – '+m.away_ht_score:null;
 return {source:'SportScore',events,lineups:{home:team('home'),away:team('away')},stats,form:[],h2h:[],table:null,venue:typeof m.venue==='string'?m.venue:m.venue?.name,referee:typeof m.referee==='string'?m.referee:m.referee?.name,ht};
}
// ESPN is preferred for lineups/stats (formations, subs, many stats); SportScore fills anything missing.
export function combineDetails(espn,sport){
 const a=espn||null,b=sport||null;
 if(!a&&!b)return null;
 if(!a)return b;if(!b)return a;
 const pick=(x,y)=>x&&(Array.isArray(x)?x.length:true)?x:y;
 const full=t=>t&&Array.isArray(t.xi)&&t.xi.length?t:null;
 return {source:'ESPN + SportScore',events:pick(a.events,b.events),lineups:{home:full(a.lineups?.home)||full(b.lineups?.home)||a.lineups?.home||b.lineups?.home||null,away:full(a.lineups?.away)||full(b.lineups?.away)||a.lineups?.away||b.lineups?.away||null},stats:a.stats.length>=b.stats.length?a.stats:b.stats,form:a.form,h2h:a.h2h,table:a.table,venue:a.venue||b.venue,referee:a.referee||b.referee,attendance:a.attendance,ht:b.ht,teamIds:a.teamIds};
}

// ---------------------------------------------------------------------------
// Highlights from official YouTube channels (public RSS feeds, embedded with YouTube's player)
// ---------------------------------------------------------------------------
export const HIGHLIGHT_CHANNELS=[
 ['UCG5qGWdu8nIRZqJ_GgDwQ-w','Premier League'],['UCTv-XvfzLX3i4IGWAm4sbmA','LALIGA'],['UCBJeMCIeLQos7wacox4hmLQ','Serie A'],['UC6UL29enLNe4mqwTfAyeNuw','Bundesliga'],['UCyGa1YEx9ST66rYrJTGIKOw','UEFA'],['UCpcTrCXblq78GZrTUTLWeBw','FIFA'],
 ['UCET00YnetHT7tOpu12v8jxg','CBS Sports Golazo'],['UC6c1z7bA__85CIWZ_jpCK-Q','ESPN FC'],['UCZ7wY7MRDSygp63HIEfdQZA','Sky Sports Football'],['UCqZQlzSHbVJrwrn5XvzrzcA','NBC Sports'],['UC0YatYmg5JRYzXJPxIdRd8g','beIN SPORTS USA'],['UCSZ21xyG8w_33KriMM69IxQ','DAZN Football']
];
const decodeXml=s=>String(s||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,'&');
export function parseYouTubeFeed(xml,channelName){
 const out=[];
 for(const chunk of String(xml||'').split('<entry>').slice(1)){
  const id=(chunk.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)||[])[1];
  const title=decodeXml((chunk.match(/<title>([^<]*)<\/title>/)||[])[1]);
  const published=safeISODate((chunk.match(/<published>([^<]+)<\/published>/)||[])[1]);
  if(!id||!title||!/^[\w-]{6,20}$/.test(id))continue;
  out.push({id,title,published,channel:channelName||decodeXml((chunk.match(/<name>([^<]*)<\/name>/)||[])[1]),thumb:'https://i.ytimg.com/vi/'+id+'/mqdefault.jpg'});
 }
 return out;
}
export function isHighlightVideo(v){
 const t=String(v?.title||'');
 if(/#shorts?\b/i.test(t))return false;
 return /highlight|resumen|sintesi|all goals|goals? (and|&) highlights|game recap|match recap/i.test(t);
}
export function findMatchVideos(videos,match){
 const kick=Date.parse(match?._date);
 const norm=s=>' '+normalizeTeamName(s)+' ';
 const has=(title,team)=>{
  const t=norm(title),full=normalizeTeamName(team);
  if(full&&t.includes(' '+full+' '))return 2;
  return distinctTokens(team).some(tok=>t.includes(' '+tok+' '))?1:0;
 };
 return (videos||[]).filter(isHighlightVideo).map(v=>{
  const h=has(v.title,match._home),a=has(v.title,match._away);
  const pub=Date.parse(v.published);
  const timely=Number.isNaN(kick)||Number.isNaN(pub)||(pub>=kick-6*3600e3&&pub<=kick+6*86400e3);
  return {v,score:h&&a&&timely?h+a+(/extended/i.test(v.title)?0.5:0):0};
 }).filter(x=>x.score>0).sort((x,y)=>y.score-x.score||Date.parse(y.v.published)-Date.parse(x.v.published)).slice(0,4).map(x=>x.v);
}
export function youtubeEmbedUrl(id,autoplay=true){
 const safe=/^[\w-]{6,20}$/.test(String(id||''))?String(id):'';
 if(!safe)return 'about:blank';
 return 'https://www.youtube-nocookie.com/embed/'+encodeURIComponent(safe)+'?rel=0&modestbranding=1&playsinline=1'+(autoplay?'&autoplay=1':'');
}
