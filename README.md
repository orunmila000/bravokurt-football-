# BravoKurt Football

**The game, in full.** A football-first live-score and match-centre website, built mobile-first as a progressive web app. A product of WESTIFAKAY TECHNOLOGIES.

## Implemented

- Fast first load: the last saved scores for the day show at once, skeleton rows appear instead of a spinner, and SportScore and ESPN are fetched in parallel and merged as each one answers.
- Flashscore-style list: matches grouped by country and league with flags and logos, compact rows, a pulsing live minute, live/finished/upcoming filters, team or league search and a day strip (plus a date picker).
- Favourites: star a match or a whole league; starred leagues move to the top and the Favourites tab lists starred matches.
- Match centre (opens at `#match/<id>`): scoreboard with goal scorers, plus tabs for Summary (events, venue, referee), Lineups (formations on a pitch, starting XI, substitutes, coach), Stats (comparison bars), H2H and recent form, League table and Highlights (official video playing inside the page).
- Highlights tab with the latest official highlight videos, filterable by competition.
- League tables and top scorers (SportScore first, ESPN as fallback).
- West Africa Time (WAT) dates and kickoff times; old "live" statuses are treated as finished after 4 hours.
- Small, quota-safe browser cache (`bk3:` keys) and a service worker that keeps the app shell available offline.
- AdSense site verification (`ca-pub-6970537642038965`), ads.txt, SEO meta, JSON-LD, sitemap and robots.txt.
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

GitHub Actions runs the regression tests, browser tests and production build on pushes to `main`.

## Data coverage and source terms

- [SportScore](https://sportscore.com/developers/) supplies daily fixtures, live scores and match details. The app shows the required **Powered by SportScore** attribution.
- ESPN's public site API supplements fixtures, lineups, statistics, form and league tables. It is an unofficial, unauthenticated feed and may change without notice; the app keeps working on SportScore alone if it stops.
- [OpenLigaDB](https://www.openligadb.de/) is used only as an archive fallback when the live providers return nothing.
- Highlights come only from the public RSS feeds of official league and broadcaster YouTube channels (Premier League, LALIGA, Serie A, Bundesliga, UEFA, FIFA, CBS Sports Golazo, ESPN FC, Sky Sports Football, NBC Sports, beIN SPORTS USA, DAZN Football) and play in YouTube's own embedded player (`youtube-nocookie.com`). No streams or re-uploads are used. Videos whose owners block embedding in a country show YouTube's own message, with an "Open on YouTube" link.

Team and league logos are shown as small WebP copies through the free [wsrv.nl](https://wsrv.nl/) image proxy (some provider logos are 1–2 MB PNGs); if the proxy fails the original logo loads instead.

No paid API keys are used. Coverage of lineups, statistics and highlights depends on what the providers publish; when something is missing the app says so instead of guessing.

## Preview and deployment

- Website: https://bravokurt-football-03ez.onrender.com (free static site in the ifanioba0 Render workspace; the older bravokurt-football.onrender.com is suspended for billing)
- Repository: https://github.com/orunmila000/bravokurt-football-
- Render build command: `npm install --include=dev && npm run build`
- Render publish directory: `dist`
- Render rewrite rule (needed for highlights): `/yt/:cid` → `https://www.youtube.com/feeds/videos.xml?channel_id=:cid` (type Rewrite). In development, `vite.config.js` proxies `/yt` the same way.

## Project identity

Independent BravoKurt Football project by WESTIFAKAY TECHNOLOGIES. Not connected to any other product or repository.
