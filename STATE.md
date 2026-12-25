# State (updated 2026-12-21 19:58 EET)

Live: https://amrmrwan17.github.io/mb-rit90hjtac/  (repo amrmrwan17/mb-rit90hjtac, branch main, root)
Assets currently at v=19 in index.html.

## Frozen by user (2026-12-21 ~19:49)
- 30-second preview source (Apple/iTunes) REMOVED entirely from app.js. Do not re-add.
- Redesign frozen. No new building until the user's Spotify export arrives.
- Remaining sources: Audius (full tracks) + archive.org (full audio). No SoundCloud yet.
- Public build stays on demo data only; no personal listening data, searches or history in the repo.

## Known gaps
- Arabic/franco query coverage is thin without Apple: "هادي" ~4 results, "تركيز" 0, "lofi" 15.
  archive.org can surface long unrelated religious/traditional audio for Arabic words.
- Playlists + favourites are localStorage only (keys mb_playlists_v3, mb_state_v3).
- playlists.json seeding was dropped in the v12 rewrite; not restored.
- mock/a.html, mock/b.html, mock/c.html still published (old design concepts).

## Fixed this session
- Swipe now works from anywhere including on the cover (pointerdown/up on document; images not draggable).
- Play button plays the focused track instead of resuming the previous one.
- Seek label follows the focused track.
- Search completion counter matches the number of live sources (was hard-coded 5).

## Deploy
copy /workspace/.ssh/mb_deploy to /tmp/k, chmod 600, then
GIT_SSH_COMMAND="ssh -i /tmp/k -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null" git push git@github.com:amrmrwan17/mb-rit90hjtac.git main:refs/heads/main
Bump ?v=N in index.html each deploy; Pages lag ~40-70s.

## Note on testing playback
Audio will not start from a synthetic click (autoplay policy). Use a real click on the play button ref
(tools cloud_browser click --ref ...), otherwise play() rejects with NotAllowedError.

## Dual audio element experiment (2026-12-21 ~20:29) - REVERTED
Tried a dedicated crossOrigin=anonymous element for audius/local plus a plain element for archive.
- Audius then loads in CORS mode (readyState 4, no error) BUT captureStream() returns a silent track,
  so the analyser reads zeros and the bars stay hidden. No gain -> reverted (git reset --hard 48fc98f, force-push).
- Conclusion: cross-origin audio cannot be analysed in Chrome. Bars work only for same-origin audio
  (the hosted demo library, and whatever we host ourselves later).

## 2026-12-21 ~21:26 (v=34) - list browsing, themes, extras toggle
- Song display is a vertical list again (#list / .trow): cover, title, artist, duration; tap = focus + play; current row highlighted.
  The floating orbit is gone (#orbit display:none, markup kept but empty).
- Hero stays on top at 36% as the now-playing display; status line sits just above the list.
- Themes: data-theme on <html>, values night | terminal | paper | amber | mono, stored in localStorage mb_theme.
  Palette lives in CSS vars (--bg --tx --mu --dim --g --ln --surface --surface-2 --panel --scrim --dockbg).
  Artwork accent only applies in the night theme.
- Lyrics + visualiser are behind one toggle in the settings sheet (localStorage mb_extras, default off).
  Off = no lyric requests at all, canvas hidden.
- Settings sheet opens from the palette button in the top bar.

## 2026-12-21 ~21:34 (v=41) - Spotify-style layout (supersedes the hero/orbit design)
- Structure: fixed header (brand + theme + playlists) -> search field -> scrollable page (#scroll)
  with greeting, wrapped chips (no horizontal scroll anywhere), section title, vertical rows (#list).
- Bottom dock: seek row (times both ends) + now-playing bar (48px art, title/artist, play, next)
  + a tools row (shuffle, prev, repeat, fav, add, download, source chip).
- #hero no longer exists; its children (#heroArt/#heroImg/#heroPh/#heroTitle/#heroMeta) now live inside the dock.
  #orbit is a hidden empty div kept only so older gesture code does not touch null.
- Verified at 390x844 (set-viewport mobile): scrollWidth == 390, no horizontal overflow, rows play on tap,
  search renders in the same list, themes switch and persist, lyrics/viz hidden by default.
- Theme sheet opens from the palette button; extras toggle inside it.

## 2026-12-21 ~21:47 (v=57) - v2 data-driven app
Files:
- data.js        model + storage (localStorage mb_data_v1) + import merge + queries
- import-worker.js  parses Spotify export files off the main thread
- app.js         views (home/search/library/playlist/player), audio engine, lyrics, viz, themes
- index.html     shell: header, search, #view, dock (bar + 3 tabs), player overlay, theme + import sheets
DB.D is exposed through a getter (defineProperty) - do not revert to a plain property, it goes stale after load().

Verified at 390x844: home sections, search grouped + empty state, library tabs, playlist page,
full player (art/seek/transport/queue/like), import of a synthetic export (3 likes, 1 playlist with 2 tracks,
2 history rows, 8 tracks) with the page staying responsive.

Known stubs: imported tracks have no audio/duration/cover until files are hosted; artist/album pages route to search;
queue shows the next 5 only; remote catalogue (Audius/archive) backs search until his data is imported.

## 2026-12-21 ~21:56 (v=61) - local audio + artist/album pages
New:
- files.js: audio files stored in IndexedDB (mb_files). No upload, no server. Object URLs cached per file.
- Import sheet: "أضف ملفات صوت" (MP3/M4A/WAV). Each file is stored, its duration probed, then matched to an existing
  track by normalized file name (title, "artist title", "artist - title"); unmatched files become new tracks.
- Tracks with file "idb:<id>" resolve to a blob URL at play time; blob URLs count as same-origin, so the visualiser works.
- Artist page (renderArtist), album page (renderAlbum), all-tracks page (renderAll), liked-songs page (renderLiked).
- Home grid starts with the liked-songs tile; "شغّلت قريب" / "الأكثر تشغيل" have "الكل" links; search has an albums section.
- hydrateDurations(): fills missing durations for hosted/local files after the demo library loads.
- Library liked tab has a "كل الأغاني" row (entry point for hosted/imported tracks that belong to no playlist).

Verified at 390x844 in the cloud browser: home with liked tile + الکل links, all-tracks page, artist page, album page,
library artists tab, import sheet with the audio picker, upload of a real mp3 -> stored in IndexedDB, duration probed,
new track created. Durations from songs.json show correctly.
NOT verified in the cloud browser: playback of the hosted demo mp3s (the browser's own fetch of audio/*.mp3 from the
Pages origin stalls, rs=0 / AbortError; curl from the server side returns 200 audio/mp3 with CORS *). Remote Audius
streams do play in the same session, and IDB blob files probe fine, so this reads as a browser-session/network limit,
not an app bug. Re-check on a phone or a fresh browser session.

## 2026-12-21 ~22:15 (v=62) - tap safety + light transitions
- playList()/queue taps: if the tapped track is already current and audio.src is set, the audio is never reloaded;
  the now-playing view opens instead (sameCurrent()).
- Row taps build the queue from their own container (.rows / .grid), not from every data-play button in the view.
- go() restarts a 140ms viewIn animation (transform/opacity only); .player and .sheet-panel use a 150ms upIn;
  prefers-reduced-motion disables them.
- mb_now now also stores qi + the queue ids, and boot restores queue, position (pendingSeek) and src.
Verified at 390x844: tapped the playing row -> audio "emptied" event count unchanged (no reload), same src, queue 22 intact;
navigated library -> home -> search -> back, same track still playing at 9.7s with the same queue.

## 2026-12-22 ~06:33 (v=63) - playlists are a full system
- data.js: createPlaylist / renamePlaylist / deletePlaylist / addToPlaylist / removeFromPlaylist / moveInPlaylist.
  Playlists carry owner + mine; imported and created playlists behave the same.
- rowHTML() now renders <div class="trow"><button class="tmain" data-play>…</button><button class="rmenu" data-menu>
  [<button class="drag" data-drag>]</div> (no nested buttons). Every row everywhere has a "⋯" menu:
  add to playlist (list + counts, or create-and-add), like/unlike, and remove-from-playlist inside a playlist.
- Playlist cards (.plcard, square 1:1 art, name, "بلاي ليست · N أغنية") in home "قوايمك" and in library > قوايم,
  with a "＋ بلاي ليست جديدة" card first.
- Playlist page: header (art, "بلاي ليست", name, owner · count · minutes), تشغيل / عشوائي / ⋯, then standard rows
  with drag handles. ⋯ = rename (prefilled sheet) or delete (with a confirm sheet).
- Drag reorder: pointerdown on the handle, transform follows the finger, index = from + round(dy/rowHeight),
  committed with moveInPlaylist + re-render.
- Two new sheets in index.html: #menu (dynamic items) and #edit (name input).
Verified at 390x844: created "عربي هادي", added Fake Love + Blinding Lights from two row menus, renamed to "عربي هادي ٢",
removed a track, reordered "ليل هادي" by drag (Blinding Lights/Tamally Maak swapped), deleted a throwaway playlist
with confirm, and after a full reload the playlist kept its name and its 1 track.

## 2026-12-22 ~07:14 (v=71) - UX pass
Navigation: navStack + history.pushState/popstate; #backBtn in the header (chevron) shows on playlist/artist/album/liked/all
and on search results; back restores the previous view AND its #view scrollTop. go() persists the active tab.
Empty states: emptyState(title, sub, label, go) used for liked/albums/artists/playlist/all/artist/album/search-no-results;
every one has a next action. No blank screens.
Feedback: skeletonRows(6) while a search loads; audio 'error' toast names the track; worker.onerror and an empty-parse
branch explain a bad import.
Touch: rmenu/drag/ghost-btn 44px, chip/seg-b/tab min-height 44px; destructive actions live in the sheet, never next to a row tap.
Search: 350ms debounce, removable recent chips (.chipwrap/.chipx), "امسح البحث" in the no-results state.
Layout: .view padding-bottom calc(168px + safe-area), dock already had safe-area, artwork initials sit under the <img>
so a slow/broken cover never shows a blank tile.
Persistence: mb_now stores cur + qlist (full track metadata, capped at 120) so remote tracks and the queue survive a reload;
saveState() keeps the previous entry when nothing is loaded yet; last tab restored on boot; boot does not preload the stream.
Gestures: swipe down on the now-playing body closes it (>100px), horizontal swipe on a row adds to queue, long-press (450ms)
opens the row menu; a suppressUntil timestamp stops the synthetic click after a gesture.
Themes: paper theme greys lifted (--mu #565b6b, --dim #6b7280).
Fixes found during the pass: now-playing artwork collapsed to 0 height (flex child shrink) -> .player>*{flex:0 0 auto} and an
explicit height; header art placeholder sizing.

## 2026-12-22 ~11:48 (v=74) - English by default, Arabic optional
- i18n.js: an AR->EN map keyed by the Arabic source text (150 entries), t()/T() lookup, set(lang) that sets
  html lang+dir, applies [data-en] / [data-en-ph] / [data-en-al] on the static markup, updates the EN/AR buttons,
  persists to localStorage mb_lang (default 'en') and calls window.__relang().
- app.js renders every user-facing string through T('...'); the helper is named T because many functions use t for a track.
- index.html carries data-en attributes on the static UI, a Language row in the theme sheet (EN / AR), and loads i18n.js first.
- LTR fixes: the back chevron is rotated 180 in LTR, unicode-bidi:plaintext on titles so Arabic names still read RTL
  inside the English UI, the recent-search ✕ sits at the inline end in both directions.
Verified at 390x844: default load is English + LTR; AR flips to RTL with Arabic strings; the choice survives a reload;
an Arabic track ("تملي معاك" / "بحك") renders right-aligned RTL inside the English UI.

## 2026-12-22 ~12:40 (v=75) - recent searches fixed
- commitSearch(q) records a query only when it is committed: Enter, tapping a result, tapping a chip, or a 1400ms idle
  pause after typing. Typing itself no longer records anything.
- pruneRecents() drops any entry that is a prefix of a longer entry; commitSearch skips adding a query when a longer
  stored entry already starts with it. The stored list is pruned at boot, so old fragment lists clean themselves.
Verified at 390x844: seeded ["ج","جر","جري","جريه اوي","لوفاي"] -> boot left ["جريه اوي","لوفاي"]; typing ج/جر/جري recorded
nothing; idle commit skipped "جري" because "جريه اوي" already covers it; Enter on "lofi" added exactly one chip.

## Source audit (for the "where do the songs come from" question)
- 5 seed tracks: the files the user supplied at kickoff, transcoded to 96 kbps, hosted in this repo at audio/*.mp3 and
  served by GitHub Pages. Covers are generated by us (400x400 gradient + initials). ID3 tags on the files carry
  third-party download-site names (TehranMusic, PMEDIA) -> these are commercial recordings with unclear rights.
- Search: Audius (api.audius.co tracks/search + /stream) and Internet Archive (advancedsearch, metadata, download).
  Audio and artwork come from those services, never stored here. Archive.org user uploads can include unlicensed material.
- User-added audio: IndexedDB in his browser only. Spotify export: parsed locally, localStorage only. Never uploaded.
- Lyrics: lrclib.net and api.lyrics.ovh. Fonts: fonts.googleapis.com. No analytics, no trackers, no Spotify/YouTube calls.

## 2026-12-22 ~12:42 (v=76) - recent searches dedupe hardened
cleanQ(): collapse whitespace + trim. normQ(): DB.norm(cleanQ(x)) so case, Arabic letter shapes (أ/ا، ى/ي، ة/ه) and
punctuation all compare equal. pruneRecents(): normalises every entry, drops duplicates by normalised key, then drops
prefixes of longer entries. commitSearch() compares on the normalised key and skips a query when a longer stored entry
starts with it. Chips always render the pruned list; removing a chip removes every variant of that query.
Verified at 390x844: seeded [" جريه اوي","جريه اوي","جريه  اوي","جري","Lofi","lofi ","LOFI"] -> after boot only
["جريه اوي","Lofi"]. Typing "  لوفاي   اوي " + Enter stored "لوفاي اوي"; typing "لوفاي" + Enter added nothing.

## 2026-12-22 13:25 (v=77/78) - external search removed, library is the catalogue
Parent directive (1:23pm): remove internet search entirely. Deleted audiusSearch, archiveSearch, remoteSearch, fetchJSON,
S.remote and S.searching everywhere; search is DB.find() over the local library only. Empty state rewritten
("Nothing in your library for «q»" + "Search looks inside your library only"), with Clear search + Import from Spotify.
Deleted mock/ (stale, mentioned audius) and rewrote README (it still described Audius / Internet Archive / iTunes previews).
Verified live at 390x844: searching "weeknd" returns 3 local tracks and window.__net stays empty; "taylor swift" shows the
empty state with zero fetches. Next: taste engine (local event log + scoring + autoqueue) and an event schema that can
absorb a Spotify export. Plan sent to parent 13:27, waiting on: lyrics source (lrclib still external), whether to build
recommendations on 5 tracks, rights of the 5 hosted tracks, History page.

## 2026-12-22 14:15 (v=80..85)
- v80: taste engine scoring works on ms-only (Spotify) rows; playlist membership signals; rows with no audio marked.
- v81/82/83: playlist JSON import (scrape shape) + worker cache-busting + playlist source kept.
- v84: one record per song - id = sp:<spotifyTrackId> when known, else t:<norm artist>|<norm title>.
  Verified: two playlists sharing a track id added 3 tracks, not 4; shared song referenced once.
- v85: Library -> "Your taste" tab: plays/songs/likes/confidence, top artists, on repeat, listening clock (24h).
Data: 10 distinct Spotify playlists scraped = 955 rows, 672 unique songs (283 dupes removed; 235 songs in 2+ playlists).
Files kept privately in /workspace/spotify-export/playlists/ (never committed).

## 2026-12-25 (v174) — full Spotify library, recommendation feed, stats
Owner of frontend/deploy/library from here: task agent «دمج داتا سبوتيفاي» (deploy key mb-agent-2, private key at /workspace/.ssh/mb2 → copy to /tmp/k, chmod 600, push with an explicit ssh URL; the workspace refuses changing `origin`).

Data (all precomputed in python, shipped inside library.json):
- `tracks` 2442 (923 old + 1519 from StreamingHistory; deduped by normalized artist|title, audio entry wins), `playlists` 17 (export Playlist1 merged by name), `stats`, `rec`.
- `stats.totals` 13695 plays / 405.7h / 2006 tracks / 814 artists, 2025-12-23..2026-12-23. `stats.topTaste` excludes the motivational set.
- `rec` rows: repeat (30-day decayed weight), 4× because-you-listened (co-listening from ≤30-min sessions), forgot (≥4 plays, ≥45 days), new (unplayed by top artists), 4× time-of-day buckets, 4 playlist shelves. Client picks the bucket from the phone's local hour.
- **Motivational rule (Marwan, 2026-12-25, permanent):** artists Fares Hemeada / Banque Misr / Islam Sobhi + titles انت المثابر / اكمل مسيرك / جواك بطل (28 tracks) carry zero taste weight, are excluded from co-listening and every rec row, and live in the playlist «تحفيز». Re-apply in any rebuild.
- Tracks with no `file` render as unavailable (dimmed, duration «—») instead of being hidden.

Client changes: 4th tab «لك» (discover), stats view («رقمك»), home uses `stats.topTaste` for tiles + Most played, `recHomeBlock()` on home, `LIBREC`/`LIBSTATS` globals set in `loadLibraryData` and the current view is re-rendered after every library load. Google Fonts removed (system mono stack).

Perf: no eager duration probing (it pulled ~96 MB of audio on a slow link); duration is learned on first play. Live Slow 3G (400/400): first paint 2.1 s, rec visible 3.4 s, 899 KB total.

Known gaps: 1614 tracks have no audio. YouTube is blocked from the sandbox for every client (android/ios/tv/web_embedded/web_safari + node runtime) → «Sign in to confirm you're not a bot»; Invidious endpoint disabled, Piped 521. Needs cookies.txt from the user or a PO-token provider. Cover/duration enrichment from iTunes Search is partial (~800/1697 processed, resume with /workspace/build/enrich.py, state in enrich_state.json).
