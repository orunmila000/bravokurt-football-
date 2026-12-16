# BravoKurt Football

**The game, in full.** A football-first live-score and match-centre website, built mobile-first as a progressive web app.

## Implemented

- Responsive football match centre with live, upcoming and finished filters.
- Exact date selection, previous/next day controls, and Today / Yesterday / Last week / Tomorrow / Next week shortcuts.
- West Africa Time (WAT) date labels, kickoff times and a live digital clock.
- SportScore live/recent scores and daily fixtures, with visible attribution.
- OpenLigaDB historical and scheduled results for selected competitions.
- Match details with events, lineups, statistics, venue and highlights only when supplied by the source.
- Competition tables and top-scorer panels where the provider returns data.
- Honest unavailable/error states; no invented scores, minutes, lineups or statistics.
- PWA manifest, app icon, update-aware service worker and browser install prompt support.
- Automated unit tests, Playwright browser tests and public-feed smoke checks.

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

GitHub Actions runs the regression tests, browser tests and production build on pushes to `main`. The public feed smoke check is also run in CI; temporary provider throttling is reported without blocking the static-site build.

## Data coverage and source terms

- [SportScore](https://sportscore.com/developers/) supplies live/recent scores, daily fixtures and match details. Its public endpoint is rate-limited and edge-cached; the app respects the provider's 60-second cache window and displays the required visible **Powered by SportScore** attribution.
- [OpenLigaDB](https://www.openligadb.de/) supplements selected historical and scheduled competitions. It is community-maintained, so league coverage and update freshness vary. Preserve attribution and comply with its [licence](https://www.openligadb.de/en/license).

This is not a guaranteed every-league global data feed. The available competitions, lineups, match events, live minutes, statistics and highlights depend on what the providers publish. When a provider does not return a detail, the app says it is unavailable instead of estimating it. Review provider terms and obtain any required commercial/data rights before a wider commercial launch.

## Remaining product work

The deployed website is the current deliverable. Native iOS/Android apps, push-notification delivery, full team/player profile pages, favourites and personalised alerts, editorial CMS, ad-network integration and a full accessibility/legal review are separate remaining work. No paid API credentials, publisher IDs or ad tags have been fabricated.

## Preview and deployment

- Website: https://bravokurt-football-03ez.onrender.com (free static site in the ifanioba0 Render workspace; the older bravokurt-football.onrender.com is suspended for billing)
- Repository: https://github.com/orunmila000/bravokurt-football-
- Render build command: `npm install && npm run build`
- Render publish directory: `dist`

## Project identity

Independent BravoKurt Football project. Not connected to any other product or repository.
