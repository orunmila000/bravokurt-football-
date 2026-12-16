import test from 'node:test';
import assert from 'node:assert/strict';
import {safeISODate,countryForLeague,flagEmoji,competitionRank,compactMatch,teamsSimilar,sameFixture,mergeMatchLists,lineupLines,espnSummaryToDetail,sportScoreDetailToDetail,combineDetails,parseYouTubeFeed,isHighlightVideo,findMatchVideos,youtubeEmbedUrl,HIGHLIGHT_CHANNELS} from '../src/football-data.js';

test('safeISODate handles ISO without seconds, spaces and epoch values',()=>{
 assert.equal(safeISODate('2026-12-13T19:45Z'),'2026-12-13T19:45:00.000Z');
 assert.equal(safeISODate('2026-12-13 19:45:00Z'),'2026-12-13T19:45:00.000Z');
 assert.equal(safeISODate(1765655100),new Date(1765655100000).toISOString());
 assert.equal(safeISODate('not a date'),undefined);
 assert.equal(safeISODate(''),undefined);
});
test('countries and flags for league grouping',()=>{
 assert.equal(countryForLeague('Carabao Cup'),'England');
 assert.equal(countryForLeague('Italian Serie A'),'Italy');
 assert.equal(countryForLeague('Anything','Nigeria'),'Nigeria');
 assert.equal(countryForLeague('Club Friendlies'),'World');
 assert.equal(flagEmoji('Spain'),'🇪🇸');
 assert.ok(flagEmoji('England').length>2);
});
test('top competitions rank ahead of minor leagues',()=>{
 assert.ok(competitionRank('Premier League','England')<competitionRank('Azerbaijan First Division','Azerbaijan'));
 assert.ok(competitionRank('UEFA Champions League','World')<competitionRank('Serie A','Italy'));
});
test('compactMatch keeps only UI fields and drops raw payloads',()=>{
 const c=compactMatch({_home:'A',_away:'B',_hs:0,_as:null,_raw:{big:'x'.repeat(1000)},_id:'1'});
 assert.deepEqual(c,{_home:'A',_away:'B',_hs:0,_id:'1'});
});
test('fixture matching across providers ignores common words',()=>{
 assert.equal(teamsSimilar('Manchester City','Manchester City FC'),true);
 assert.equal(teamsSimilar('Independiente del Valle','Real Zaragoza vs. Barcelona | Copa del Rey'),false);
 const a={_home:'AC Milan',_away:'SSC Napoli',_date:'2026-12-13T19:45:00Z'};
 const b={_home:'Milan',_away:'Napoli',_date:'2026-12-13T19:45:00Z',_espnId:'99',_venue:'San Siro'};
 assert.equal(sameFixture(a,b),true);
 assert.equal(sameFixture(a,{...b,_date:'2026-12-14T19:45:00Z'}),false);
 const merged=mergeMatchLists([a],[b,{_home:'X',_away:'Y',_date:'2026-12-13T12:00:00Z'}]);
 assert.equal(merged.length,2);assert.equal(merged[0]._espnId,'99');assert.equal(merged[0]._venue,'San Siro');
});
test('lineupLines orders goalkeeper, defence, midfield and attack',()=>{
 const xi=[{name:'ST',pos:'F'},{name:'GK',pos:'G'},{name:'LB',pos:'LB'},{name:'CB',pos:'CD-L'},{name:'RB',pos:'RB'},{name:'CM',pos:'CM'}];
 const lines=lineupLines(xi).map(l=>l.map(p=>p.name));
 assert.deepEqual(lines[0],['GK']);
 assert.deepEqual(lines[1],['LB','CB','RB']);
 assert.deepEqual(lines.at(-1),['ST']);
});
const espnSummary={
 header:{competitions:[{competitors:[{homeAway:'home',team:{id:'1'}},{homeAway:'away',team:{id:'2'}}]}]},
 rosters:[
  {homeAway:'home',team:{displayName:'Home FC'},formation:'4-3-3',roster:[{starter:true,jersey:'1',athlete:{displayName:'Keeper'},position:{abbreviation:'G'}},{starter:false,jersey:'12',subbedIn:true,athlete:{displayName:'Sub'}}]},
  {homeAway:'away',team:{displayName:'Away FC'},formation:'4-4-2',roster:[{starter:true,jersey:'9',athlete:{displayName:'Striker'},position:{abbreviation:'F'}}]}
 ],
 keyEvents:[{type:{type:'goal',text:'Goal'},clock:{displayValue:"52'"},team:{id:'1'},participants:[{athlete:{displayName:'Scorer'}}]},{type:{type:'kickoff',text:'Kickoff'}}],
 boxscore:{teams:[{team:{id:'1'},statistics:[{name:'possessionPct',displayValue:'60.5'},{name:'totalShots',displayValue:'12'},{name:'totalPasses',displayValue:'500'},{name:'accuratePasses',displayValue:'450'}]},{team:{id:'2'},statistics:[{name:'possessionPct',displayValue:'39.5'},{name:'totalShots',displayValue:'7'},{name:'totalPasses',displayValue:'300'},{name:'accuratePasses',displayValue:'240'}]}]},
 lastFiveGames:[{team:{displayName:'Home FC'},events:[{gameResult:'W',score:'2-0',opponent:{displayName:'Other'},gameDate:'2026-12-01T20:00Z'}]}],
 gameInfo:{venue:{fullName:'Big Stadium'},officials:[{displayName:'Ref One'}]}
};
test('ESPN summary becomes lineups, events, stat bars and form',()=>{
 const d=espnSummaryToDetail(espnSummary);
 assert.equal(d.lineups.home.formation,'4-3-3');
 assert.equal(d.lineups.home.xi[0].name,'Keeper');
 assert.equal(d.lineups.home.subs[0].subIn,true);
 assert.equal(d.events.length,1);assert.equal(d.events[0].kind,'goal');assert.equal(d.events[0].side,'home');assert.equal(d.events[0].minute,'52');
 const pos=d.stats.find(s=>s.label==='Possession');assert.equal(pos.home,60.5);assert.equal(pos.suffix,'%');
 const acc=d.stats.find(s=>s.label==='Pass accuracy');assert.equal(acc.home,90);assert.equal(acc.away,80);
 assert.equal(d.form[0].results[0].r,'W');
 assert.equal(d.venue,'Big Stadium');assert.equal(d.referee,'Ref One');
});
test('SportScore detail fills gaps when ESPN has no lineup',()=>{
 const s=sportScoreDetailToDetail({home:'Home FC',away:'Away FC',lineups:{home_xi:[{name:'A',number:1,position:'G'}],home_formation:'3-5-2',home_coach:'Coach',away_xi:[{name:'B',number:9}]},incidents:[{time:10,type:'Yellow card',player:'A',side:'home'}],stats:[{label:'Shots',home:'5',away:'3'}],home_ht_score:1,away_ht_score:0});
 assert.equal(s.lineups.home.coach,'Coach');assert.equal(s.ht,'1 – 0');assert.equal(s.events[0].kind,'yellow');
 const espnEmpty=espnSummaryToDetail({...espnSummary,rosters:[{homeAway:'home',roster:[]},{homeAway:'away',roster:[]}]});
 const c=combineDetails(espnEmpty,s);
 assert.equal(c.lineups.home.formation,'3-5-2');
 assert.equal(c.lineups.away.xi[0].name,'B');
 assert.equal(combineDetails(null,null),null);
});
const feed='<feed><entry><id>yt:video:abc123DEF45</id><yt:videoId>abc123DEF45</yt:videoId><title>NAPOLI-MILAN 1-1 | EXTENDED HIGHLIGHTS &amp; GOALS</title><published>2026-12-14T08:00:00+00:00</published><author><name>Serie A</name></author></entry>'+
 '<entry><yt:videoId>zzz999yyy88</yt:videoId><title>Press conference before the derby</title><published>2026-12-12T08:00:00+00:00</published></entry>'+
 '<entry><yt:videoId>short000001</yt:videoId><title>Best goal highlights #shorts</title><published>2026-12-14T09:00:00+00:00</published></entry></feed>';
test('official YouTube feeds parse into highlight videos',()=>{
 const v=parseYouTubeFeed(feed,'Serie A');
 assert.equal(v.length,3);
 assert.equal(v[0].title,'NAPOLI-MILAN 1-1 | EXTENDED HIGHLIGHTS & GOALS');
 assert.equal(v[0].thumb,'https://i.ytimg.com/vi/abc123DEF45/mqdefault.jpg');
 assert.equal(isHighlightVideo(v[0]),true);
 assert.equal(isHighlightVideo(v[1]),false);
 assert.equal(isHighlightVideo(v[2]),false);
 assert.ok(HIGHLIGHT_CHANNELS.length>=10);
});
test('match videos need both teams and a matching date',()=>{
 const v=parseYouTubeFeed(feed,'Serie A');
 assert.equal(findMatchVideos(v,{_home:'Napoli',_away:'AC Milan',_date:'2026-12-13T19:45:00Z'})[0].id,'abc123DEF45');
 assert.equal(findMatchVideos(v,{_home:'Napoli',_away:'Juventus',_date:'2026-12-13T19:45:00Z'}).length,0);
 assert.equal(findMatchVideos(v,{_home:'Napoli',_away:'AC Milan',_date:'2026-10-01T19:45:00Z'}).length,0);
 const u=youtubeEmbedUrl('abc123DEF45');
 assert.ok(u.startsWith('https://www.youtube-nocookie.com/embed/abc123DEF45?'));assert.ok(u.includes('autoplay=1'));
 assert.ok(!youtubeEmbedUrl('abc123DEF45',false).includes('autoplay'));
});
