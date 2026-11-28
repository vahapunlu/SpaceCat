# TERELLA discovery command — CODEX · 2026-11-26

`terella` opens an optional recorded globe showcase inside the terminal. No
opening-screen card, web-app embed, pricing promise, checkout or tracking.
App Store / Google Play links target the native paid TERELLA app, not SPACE CAT.
User confirms both stores are published; old TERELLA local availability flags
are not used. English, Turkish, Spanish, French, Japanese, German, Russian and
Chinese descriptions live in `view.mjs`; command and technical labels stay fixed.

Module and CSS load only on command; media loads only when visible and enabled.
Reduced motion / Save-Data use the poster until explicit play. Visibility,
manual pause, video failure, Escape, home, repeated invocation and next command
are handled; cleanup releases media/listeners/observer, including late imports.
The command dock stays editable (ambient kernel owner, not a dominant lock).

## Existing scene provenance

Final source: `/Users/vahap/Documents/GDELT/site/public/experience/news-orbit-1080-v1.mp4`.
TERELLA's `provenance.json` identifies an unmodified app-scene recording from
2026-09-18T11:01:50.209Z, 24 seconds / 24fps. Layers include news tone/activity,
earthquakes, thermal hot spots, aurora, ISS ephemeris and three planned launch
markers. The camera follows an editorial periodic arc; this is not a live feed,
interactive globe or actual flight footage. News tone is NOT a danger map.
Original `news-orbit-poster-v1.jpg` copied unchanged. MP4 encoded by ffmpeg to
720×720, H.264, CRF24, yuv420p, faststart, no audio (~1.9 MB; poster ~764 KB).
Eight languages disclose the recording date, data interpretation and sources.
GDELT attribution is linked. Earlier plain `earth.*` assets are unused.

## QA and publication

`node tools/test_web_terella.mjs` covers locale/links/entrypoint, lazy loading,
cleanup, visibility, manual pause, reduced motion, Save-Data and media failure.
All 44 `test_web_*` scripts passed during integration. Browser QA uses the actual
terminal through `prototypes/terella-corner/terminal-server.mjs`, loopback8903.
The earlier isolated homepage-corner prototype on8902 is superseded by this
command design, not part of production.

All eight languages inspected at 1280×900 and 375×812 in the browser; no
horizontal overflow. Native physical-device QA is not claimed. Final release
status is recorded in docs/CODEX_WEB_UPDATES.md. Published 2026-11-26 as
`03862238.spacecat.pages.dev` to production/main; public bytes/MIME/video206,
default English, playback/pause/home and both store pages verified.
This internal provenance README was excluded from the staged release assets.
