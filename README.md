# BravoKurt Football

**The game, in full.** A football-first match centre and editorial platform built as a progressive web app.

## Current foundation
- Responsive, mobile-first storefront-style football experience.
- Match centre with live / upcoming / finished filters.
- OpenLigaDB integration for selected competitions (currently a limited coverage feed, not a universal global scores service).
- Honest empty/error states: the interface never fabricates scores.
- PWA manifest, service worker shell caching and install prompt support.
- Search/social metadata and accessible navigation basics.

## Run locally
```bash
npm install
npm run dev
``

## Build
```bash
npm run build
npm run preview
``

## Match data and licensing
The current data adapter requests selected league match data from [OpenLigaDB](https://www.openligadb.de/). Coverage is selective and community-maintained. Attribution and the applicable [OpenLigaDB licence](https://www.openligadb.de/en/license) must be preserved. This does not provide universal world football coverage, and it does not grant rights to third-party club crests, league marks, player photographs or editorial content. Confirm source terms and rights before commercial distribution.

## Not yet implemented
This first foundation is not a completed production platform. Native iOS/Android applications, push notification delivery, full competition/team/player databases, match detail event feeds, editorial CMS, search, automated tests, full accessibility audit, verified icon assets, ad network tags and production deployment remain to be built and verified. No publisher IDs or API credentials have been invented.

## Preview deployment
The initial website foundation is deployed on Render: https://bravokurt-football.onrender.com

## Deployment
Configured for a Node/Vite build on a static hosting provider:
- Build command: `npm install && npm run build`
- Publish directory: `dist`

## Project identity
Independent BravoKurt Football project. Not connected to any other product or repository.
