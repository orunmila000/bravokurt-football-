# BravoScore

**The game, in full.** A football-first live-score and match-centre website, built mobile-first as a progressive web app. A product of WESTIFAKAY TECHNOLOGIES.

## Implemented

- Fast first load: the last saved scores for the day show at once, skeleton rows appear instead of a spinner, and SportScore and ESPN are fetched in parallel and merged as each one answers.
- Flashscore-style list: matches grouped by country and league with flags and logos, compact rows, a pulsing live minute, live/finished/upcoming filters, team or league search and a day strip (plus a date picker).
- Favourites: star a match or a whole league; starred leagues move to the top and the Favourites tab lists starred matches.
- Match centre (opens at `#match/<id>`), Flashscore-style: Summary split into 1st/2nd half with scorers, assists, cards and substitutions; Lineups on a pitch with player photos, shirt numbers, ratings and event icons, plus substitutes and coaches; Stats grouped (top stats, shots with xG/xGOT, attack, passes, duels, defence) with comparison bars and 1st/2nd-half views where published; Player stats table (rating, minutes, goals, assists, shots, xG, passes, touches); H2H with past results; Standings with both teams highlighted; Highlights playing inside the page. The live minute ticks between refreshes and an open live match refreshes every 30 seconds.
- Highlights tab with the latest official highlight videos, filterable by competition.
- League tables and top scorers (SportScore first, ESPN as fallback).
- West Africa Time (WAT) dates and kickoff times; old "live" statuses are treated as finished after 4 hours.
- Small, quota-safe browser cache (`bk3:` keys) and a service worker that keeps the app shell available offline.
- AdSense site verification (`ca-pub-6970537642038965`), ads.txt, SEO meta, JSON-LD, sitemap and robots.txt.
- Installable PWA: web manifest, maskable icons, Apple touch icon, theme colours and service worker registration.
- Unit tests (node:test) and Playwright browser tests with mocked feeds.

## Run locally

```bash
npm install
npm run dev
```

## Verify and build

```bash
npm test
npm run test:e2e
npm run smoke:feeds
npm run build
npm run preview
```

GitHub Actions runs the regression tests, browser tests and production build on pushes and pull requests to `main`. After a merge to `main`, CI also waits for the Render release and re-runs the browser tests against production.

## Data coverage and source terms

- [SportScore](https://sportscore.com/developers/) supplies daily fixtures, live scores and match details. The app shows the required **Powered by SportScore** attribution.
- Match details come from several free public JSON feeds, loaded in parallel and merged section by section (the first source that really has the data wins): **SofaScore** (`api.sofascore.com`, called straight from the visitor's browser, which it allows), then **365Scores** (`webws.365scores.com`), then ESPN, then SportScore. Player photos come from `img.sofascore.com` and `imagecache.365scores.com`. These are unofficial feeds and may change or block requests; SofaScore refuses requests from data-centre servers (including Render and this build box), so it only answers normal phone and home connections. Responses are cached in the browser (live about 20 s, finished matches for hours).
- ESPN's public site API supplements fixtures, lineups, statistics, form and league tables. It is an unofficial, unauthenticated feed and may change without notice; the app keeps working on SportScore alone if it stops.
- [OpenLigaDB](https://www.openligadb.de/) is used only as an archive fallback when the live providers return nothing.
- Highlights come only from the public RSS feeds of official league and broadcaster YouTube channels (Premier League, LALIGA, Serie A, Bundesliga, UEFA, FIFA, CBS Sports Golazo, ESPN FC, Sky Sports Football, NBC Sports, beIN SPORTS USA, DAZN Football) and play inside the page with the YouTube IFrame player on `youtube-nocookie.com` (`playsinline=1`, `rel=0`). Before a clip is shown, YouTube's oEmbed endpoint confirms embedding is allowed; if the player still reports error 101/150 (blocked in the viewer's country), the next official clip plays instead, and clips that can't play are hidden. The app has no links out to YouTube. No streams or re-uploads are used. ScoreBat is not used: its current video API needs a registered token and its old free feed stopped updating in April 2026.

Team and league logos are shown as small WebP copies through the free [wsrv.nl](https://wsrv.nl/) image proxy (some provider logos are 1–2 MB PNGs); if the proxy fails the original logo loads instead.

No paid API keys are used. Coverage of lineups, statistics and highlights depends on what the providers publish; when something is missing the app says so instead of guessing.

## Preview and deployment

- Website: https://bravokurt-football-03ez.onrender.com (free static site in the ifanioba0 Render workspace; the older bravokurt-football.onrender.com is suspended for billing)
- Repository: https://github.com/orunmila000/bravokurt-football-
- Render build command: `npm install --include=dev && npm run build`
- Render publish directory: `dist`
- Render rewrite rule (needed for highlights): `/yt/:cid` → `https://www.youtube.com/feeds/videos.xml?channel_id=:cid` (type Rewrite). In development, `vite.config.js` proxies `/yt` the same way.
- Security headers for production are listed in `render.yaml`. If this static site was created in the Render Dashboard rather than from a Blueprint, copy those headers into **Settings → Headers**. Render already redirects HTTP to HTTPS and issues TLS certificates.

## Project identity

Independent BravoScore project by WESTIFAKAY TECHNOLOGIES. Not connected to any other product or repository.

### Extra free sources (round 4)
- SportScore team widget (/api/widget/team/, CORS open): each team's recent results, used for "Last matches", form and a head-to-head built from both teams' histories when no richer source covers the fixture (small leagues such as the Nigeria Women's Football League).
- SportScore standings widget: shown only when the table belongs to the current season.
- 365Scores: recentGames (last matches with competition), squads (age, height, nationality for the Lineups Age/Height views) and games/current (current and previous cup round for cup ties).
- Official NWFL website (thenwfl.com/wp-json/wp/v2/posts, WordPress REST API with CORS): match previews and wraps that mention both clubs, plus the latest league news, always linked to the original.
- The written match report/preview at the top of Summary is generated only from published data (score, scorers, cards, possession, form, last meeting); nothing is invented.
- SofaScore answers 403 "challenge" to requests that do not come from its own site (seen from servers and from iPhone Safari), so the app no longer depends on it; it is used only if it ever answers.
- Market values are not published by any free source we can use, so there is no Market value view.
