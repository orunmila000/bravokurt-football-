// Extra free sources for every match, big or small:
//  - SportScore team widget (CORS "*"): each team's recent results, used for "Last matches", form and
//    head-to-head when no richer source has the fixture (small leagues such as the NWFL).
//  - SportScore standings widget, used only when its table belongs to the current season.
//  - 365Scores recentGames (in the h2h response), squads (age, height, birth date) and the current
//    cup round (games/current) for cup ties.
//  - The official NWFL website (WordPress REST API, CORS open) for match previews and wraps.
import { teamsSimilar, safeISODate, normalizeTeamName } from './football-data.js';
import { s365TeamImage } from './rich-sources.js';
import { safeNwflUrl } from './safe.js';

const arr=v=>Array.isArray(v)?v:[];
const num=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null};
export const SS_WIDGET='https://sportscore.com/api/widget';
export const NWFL_API='https://thenwfl.com/wp-json/wp/v2';

// One history row: {date, home, away, hs, as, league, homeLogo, awayLogo}
export function ssTeamToHistory(json){
 return arr(json?.matches).filter(m=>String(m.status).toLowerCase()==='finished'&&num(m.home_score)!==null&&num(m.away_score)!==null)
  .map(m=>({date:safeISODate(m.time)||m.time,home:m.home,away:m.away,hs:num(m.home_score),as:num(m.away_score),league:m.competition||'',homeLogo:m.home_logo,awayLogo:m.away_logo}))
  .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
export function ssTeamUpcoming(json){
 return arr(json?.matches).filter(m=>String(m.status).toLowerCase()==='upcoming')
  .map(m=>({date:safeISODate(m.time)||m.time,home:m.home,away:m.away,league:m.competition||''}))
  .sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
}
export function s365RecentToHistory(comp){
 return arr(comp?.recentGames).filter(g=>g.statusGroup===4&&num(g.homeCompetitor?.score)>=0&&num(g.awayCompetitor?.score)>=0)
  .map(g=>({date:safeISODate(g.startTime)||g.startTime,home:g.homeCompetitor.name,away:g.awayCompetitor.name,hs:num(g.homeCompetitor.score),as:num(g.awayCompetitor.score),
   league:String(g.competitionDisplayName||''),homeLogo:s365TeamImage(g.homeCompetitor.id,g.homeCompetitor.imageVersion),awayLogo:s365TeamImage(g.awayCompetitor.id,g.awayCompetitor.imageVersion),
   pens:g.homeCompetitor.penaltiesScore!==undefined?[g.homeCompetitor.penaltiesScore,g.awayCompetitor.penaltiesScore]:undefined,
   winner:g.homeCompetitor.isWinner?'home':g.awayCompetitor.isWinner?'away':undefined}))
  .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
// Drop the match being viewed (and anything later) from a team's history.
export function historyBefore(list,kickoffISO){
 const t=Date.parse(kickoffISO);if(!Number.isFinite(t))return arr(list);
 return arr(list).filter(g=>Date.parse(g.date)<t-3*3600e3);
}
// Name similarity used to decide which of two teams a name refers to (Atromitos Athinon vs
// Atromitos Athens, Al/El Mokawloon). Words shared by many clubs (Queens, Women, City...) count less.
export function teamSim(a,b){
 const na=normalizeTeamName(a),nb=normalizeTeamName(b);if(!na||!nb)return -99;
 if(na===nb)return 100;
 const ka=clubKeys(a),kb=clubKeys(b),sb=new Set(kb);
 const shared=ka.filter(k=>sb.has(k)).length;
 return shared*10+(ka[0]&&ka[0]===kb[0]?5:0)+((na.includes(nb)||nb.includes(na))?20:0)-(ka.length+kb.length-2*shared)*2;
}
// Which of the two teams (home/away) a name means, or null if it matches neither.
export function sideOf(name,home,away){
 const h=teamSim(name,home),a=teamSim(name,away);
 if(h<=0&&a<=0)return null;
 return h>=a?'home':'away';
}
export const sameClub=(a,b)=>teamSim(a,b)>=25;
export function isFixtureOf(g,home,away){
 const x=sideOf(g.home,home,away),y=sideOf(g.away,home,away);
 return !!x&&!!y&&x!==y;
}
export function isHomeIn(g,team){return teamSim(g.home,team)>=teamSim(g.away,team)}
export function resultFor(g,team){
 if(g.hs===null||g.as===null||g.hs===undefined||g.as===undefined)return null;
 const home=isHomeIn(g,team);
 if(g.hs===g.as){if(g.winner)return (g.winner==='home')===home?'W':'L';return 'D'}
 return (g.hs>g.as)===home?'W':'L';
}
export function h2hFromHistory(lists,teamA,teamB){
 const seen=new Set(),out=[];
 for(const g of lists.flatMap(arr)){
  if(!isFixtureOf(g,teamA,teamB))continue;
  const k=String(g.date).slice(0,10);if(seen.has(k))continue;seen.add(k);
  out.push({date:g.date,home:g.home,away:g.away,score:g.hs+'-'+g.as,league:g.league});
 }
 return out.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
export function formOf(list,team,n=5){return arr(list).slice(0,n).map(g=>resultFor(g,team)).filter(Boolean)}
// SportScore standings: accept only a table for the current season (e.g. "2026/2027" or "2026").
export function ssStandingsToTable(json,now=new Date()){
 const tables=arr(json?.tables);if(!tables.length)return null;
 const y=now.getUTCFullYear(),m=now.getUTCMonth()+1;
 const current=g=>{const ys=String(g||'').match(/\d{4}/g)?.map(Number)||[];if(!ys.length)return true;const last=Math.max(...ys);return last>=y||(last===y-1&&m<=7)||(ys.length===2&&last===y+1)};
 const t=tables.find(t=>current(t.group));if(!t)return null;
 const rows=arr(t.rows).map(r=>({pos:r.pos,team:r.team,logo:r.team_logo,p:r.p,w:r.w,d:r.d,l:r.l,gd:r.gd,pts:r.pts,gf:r.gf,ga:r.ga}));
 return rows.length>=4?{name:(json.competition||'')+(t.group?' · '+t.group:''),rows,source:'SportScore'}:null;
}
// 365Scores squads -> {athleteId: {age, height, birthdate, pos}}
export function s365SquadsToInfo(json){
 const out={};
 for(const s of arr(json?.squads))for(const a of arr(s.athletes))if(a.id!==undefined)out[a.id]={age:num(a.age),height:num(a.height),birthdate:a.birthdate?String(a.birthdate).slice(0,10):undefined,pos:a.formationPosition?.name||a.position?.name,nat:a.nationalityId};
 const countries={};for(const c of arr(json?.countries))countries[c.id]=c.name;
 for(const k in out)if(out[k].nat!==undefined){out[k].nation=countries[out[k].nat];delete out[k].nat}
 return out;
}
// Current cup round from 365Scores games/current: [{name, games:[...]}], newest round first.
export function s365CupRounds(json,stageName){
 const games=arr(json?.games);if(!games.length)return null;
 const by=new Map();
 for(const g of games){const k=g.stageNum??g.roundNum??0;if(!by.has(k))by.set(k,[]);by.get(k).push(g)}
 const keys=[...by.keys()].sort((a,b)=>b-a);
 const rounds=keys.map((k,i)=>({name:by.get(k)[0].stageName||(i===0&&stageName)||'Round',
  games:by.get(k).map(g=>({date:safeISODate(g.startTime)||g.startTime,home:g.homeCompetitor?.name,away:g.awayCompetitor?.name,hs:num(g.homeCompetitor?.score)>=0?num(g.homeCompetitor.score):null,as:num(g.awayCompetitor?.score)>=0?num(g.awayCompetitor.score):null,
   finished:g.statusGroup===4,live:g.statusGroup===3,status:g.shortStatusText||g.statusText,homeLogo:s365TeamImage(g.homeCompetitor?.id,g.homeCompetitor?.imageVersion),awayLogo:s365TeamImage(g.awayCompetitor?.id,g.awayCompetitor?.imageVersion),
   pens:g.homeCompetitor?.penaltiesScore!==undefined&&g.homeCompetitor.penaltiesScore>=0?[g.homeCompetitor.penaltiesScore,g.awayCompetitor?.penaltiesScore]:undefined,
   winner:g.homeCompetitor?.isWinner?'home':g.awayCompetitor?.isWinner?'away':undefined})).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date))}));
 return rounds;
}
// Official NWFL articles: keep posts within ~10 days of kick-off that mention both clubs, and pull
// out the paragraphs about this fixture.
const decode=s=>String(s||'').replace(/<[^>]+>/g,' ').replace(/&#8217;|&rsquo;/g,'’').replace(/&#8216;|&lsquo;/g,'‘').replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g,'"').replace(/&#8211;|&ndash;/g,'–').replace(/&#8212;|&mdash;/g,'—').replace(/&amp;/g,'&').replace(/&nbsp;|&#160;/g,' ').replace(/&#(\d+);/g,(m,c)=>String.fromCharCode(Number(c))).replace(/\s+/g,' ').trim();
const STOP=new Set(['women','queens','angels','fc','w','the','ladies','amazons','babes','fc.','f.c.','city','united','town','county','athletic','rovers','wanderers','club','sporting','real','sc','ac','cf','afc','fk','sk','sv','cd','ud','sd','u19','u20','u21','u23','ii','b']);
export function clubKeys(name){
 const words=normalizeTeamName(String(name).replace(/\(w\)|women/ig,'')).split(' ').filter(Boolean);
 const keys=words.filter(w=>w.length>=3&&!STOP.has(w));
 return keys.length?keys:words.slice(0,1);
}
const mentions=(text,name)=>{const t=normalizeTeamName(text);return clubKeys(name).some(k=>new RegExp('(^| )'+k+'( |$)').test(t))};
export function nwflPostsToArticles(posts,home,away,kickoffISO){
 const t=Date.parse(kickoffISO);
 const out=[];
 for(const p of arr(posts)){
  const pt=Date.parse(p.date);
  if(Number.isFinite(t)&&Number.isFinite(pt)&&Math.abs(pt-t)>12*86400e3)continue;
  const html=String(p.content?.rendered||'');
  const paras=(html.match(/<p[^>]*>[\s\S]*?<\/p>/g)||[]).map(decode).filter(x=>x.length>30);
  const both=paras.filter(x=>mentions(x,home)&&mentions(x,away));
  const either=paras.filter(x=>mentions(x,home)||mentions(x,away));
  if(!both.length&&!(mentions(decode(p.title?.rendered),home)&&mentions(decode(p.title?.rendered),away)))continue;
  const i=paras.indexOf(both[0]??either[0]);
  const pick=i>=0?paras.slice(i,i+3).filter(x=>either.includes(x)||x===paras[i]):either.slice(0,3);
  const title=decode(p.title?.rendered);
  out.push({title,date:p.date,link:safeNwflUrl(p.link),paras:pick.slice(0,3),kind:/preview/i.test(title)?'Preview':/wrap|report|beat|win|draw|share|held|stun/i.test(title)?'Report':'News',source:'NWFL (official)'});
 }
 return out.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,3);
}
export function nwflLatest(posts,n=4){return arr(posts).slice(0,n).map(p=>({title:decode(p.title?.rendered),date:p.date,link:safeNwflUrl(p.link)}))}
export const isNigerianWomen=m=>/nigeria/i.test(String(m._country||'')+' '+String(m._league||''))&&/women|nwfl/i.test(String(m._league||''));

// A short written report or preview built only from the published data (no invented facts).
export function autoReport(m,d){
 const H=m._home,A=m._away,hs=num(m._hs),as=num(m._as);
 const evs=arr(d?.events);
 const goals=evs.filter(e=>e.kind==='goal'||e.kind==='own-goal');
 const ord=n=>{const x=Number(n),t=x%100;return x+((t>10&&t<14)?'th':x%10===1?'st':x%10===2?'nd':x%10===3?'rd':'th')};
 const mm=e=>e.minute+(e.added?'+'+e.added:'')+'′';
 const who=e=>!e.player?mm(e):e.player+(e.kind==='own-goal'?' (own goal)':e.label==='Penalty'?' (pen.)':'')+' '+mm(e);
 const teamGoals=side=>goals.filter(e=>e.side===side);
 const s=[];
 const hist=d?.history||{};
 const form=(list,team)=>{const f=formOf(list,team,5);if(!f.length)return '';const w=f.filter(x=>x==='W').length,dr=f.filter(x=>x==='D').length,l=f.filter(x=>x==='L').length;return team+' won '+w+', drew '+dr+' and lost '+l+' of their last '+f.length+' games'};
 if(m._finished&&hs!==null&&as!==null){
  s.push(hs===as?H+' and '+A+' drew '+hs+'–'+as+'.':(hs>as?H+' beat '+A+' '+hs+'–'+as:A+' won '+as+'–'+hs+' away at '+H)+'.');
  if(d?.ht)s.push('It was '+String(d.ht).replace(' – ','–')+' at half-time.');
  const scored=(side,T)=>{const g=teamGoals(side);if(!g.length)return;
   if(g.every(e=>!e.player)){const mins=g.map(e=>ord(e.minute)+(e.added?'+'+e.added:''));s.push(T+' scored '+(g.length===1?'in the '+mins[0]+' minute':'in the '+mins.slice(0,-1).join(', ')+' and '+mins.slice(-1)+' minutes')+'.')}
   else s.push(T+"'s goal"+(g.length>1?'s':'')+': '+g.map(who).join(', ')+'.')};
  scored('home',H);scored('away',A);
  const reds=evs.filter(e=>e.kind==='red');if(reds.length)s.push(reds.map(e=>(e.player||'A player')+' ('+(e.side==='home'?H:A)+') was sent off in the '+ord(e.minute)+' minute').join('; ')+'.');
  const yel=evs.filter(e=>e.kind==='yellow').length;if(yel)s.push('The referee'+(d?.referee?', '+d.referee+',':'')+' showed '+yel+' yellow card'+(yel>1?'s':'')+'.');
  const poss=arr(d?.statGroups).flatMap(g=>g.items).find(i=>/possession/i.test(i.label));
  if(poss)s.push(H+' had '+poss.ht+' of the ball'+(String(poss.ht).includes('%')?'':'%')+'.');
 }else if(m._live&&hs!==null&&as!==null){
  s.push(H+' '+hs+'–'+as+' '+A+' is in progress'+(m._minute?' ('+String(m._minute).replace(/[′']/g,'')+'′)':'')+'.');
  if(goals.length)s.push('Goals so far: '+goals.map(e=>(e.side==='home'?H:A)+' – '+who(e)).join('; ')+'.');
 }else{
  s.push(H+' host '+A+(m._league?' in the '+m._league+(d?.stage?' ('+d.stage+')':''):'')+(d?.venue?' at '+d.venue:'')+'.');
  const fh=form(hist.home,H),fa=form(hist.away,A);if(fh)s.push(fh+'.');if(fa)s.push(fa+'.');
  const h2h=arr(d?.h2h);if(h2h.length){const g=h2h[0];s.push('They last met on '+new Date(g.date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})+': '+g.home+' '+String(g.score).replace('-','–')+' '+g.away+'.')}
 }
 return s.join(' ');
}
