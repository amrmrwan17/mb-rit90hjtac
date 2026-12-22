# Taste engine — schema and algorithm

Everything here runs in the browser. No server, no API calls, no analytics.
The event log lives in IndexedDB (`mb_taste` → `events`); the library lives in
`localStorage` (`mb_data_v1`). Nothing leaves the device.

## 1. The event

One row per thing that happened, shaped as a **superset of Spotify's
`StreamingHistory` fields** so an export imports without a migration:

| field | type | meaning |
| --- | --- | --- |
| `id` | auto | IndexedDB key |
| `ts` | epoch ms | when it happened (`ts` in Spotify's export) |
| `type` | `play` \| `skip` \| `complete` \| `like` \| `unlike` \| `search` | what happened |
| `t` | track id | `t:<norm artist>\|<norm title>` (same key the import builds) |
| `ms` | int | milliseconds actually heard (Spotify: `ms_played`) |
| `pct` | 0..1 | `ms / duration` |
| `dur` | int seconds | track length |
| `hour`, `dow` | int | local hour 0-23 and weekday 0-6, copied at write time |
| `session` | string | one id per listening session (30 min idle gap starts a new one) |
| `source` | `app` \| `spotify` | where the row came from |
| `platform` | string | `web` for us, Spotify's own `platform` when imported |
| `offline` | bool | Spotify: `offline` |
| `skipped` | bool | Spotify: `skipped` |
| `reasonStart` | string | `clickrow` \| `trackdone` \| `fwdbtn` \| `backbtn` \| `playbtn` \| `appload` \| `unknown` |
| `reasonEnd` | string | `trackdone` \| `fwdbtn` \| `backbtn` \| `endplay` \| `trackchange` \| `unexpected` \| `unknown` |
| `replay` | bool | same track started again within 2 minutes of the last one ending |
| `q` | string | the query, for `type: search` |
| `view` | string | which screen the action came from (`home`, `search`, `player`, …) |

`mb_data_v1.plays` keeps a capped (20k) copy of the same records for the UI;
the IndexedDB log is the source of truth for scoring.

## 2. From events to a taste profile

Every event becomes a weight, then decays with age (half-life **14 days**), so
the profile follows taste instead of averaging a lifetime:

```
weight(event):
  like            +2.5
  unlike          -1.5
  skipped         -0.7          # a skip is a real signal, not a missing one
  pct >= 0.90     +1.2          # played through
  0.50..0.90       pct          # partial listen
  pct < 0.50       pct * 1.2    # short listen counts for little
  + replay        0.6           # replaying a song is one of the strongest signals

decay(ts) = 0.5 ^ (ageDays / 14)
contribution = weight * decay
```

Aggregated per track and per artist (`DB.norm(artist)` as the key), plus two
context vectors:

* `hours[24]` — how much listening weight lands in each hour of the day
* `dows[7]` — same by weekday

A skip is counted separately (`skips / plays` per track) because "he keeps
skipping this" is different from "he never heard it".

## 3. Confidence, not fake certainty

| state | condition | what the UI does |
| --- | --- | --- |
| `cold` | < 12 plays or < 2 distinct tracks | no recommendations at all, just "Still learning your taste — N more plays" |
| `warming` | >= 12 plays, >= 2 distinct tracks | "Made for you" appears |
| `ok` | >= 40 plays, >= 3 distinct tracks | full ranking |

The engine never dresses up a guess as a recommendation.

## 4. Auto-queue

When the queue runs out (and repeat is off), the engine picks the next three
tracks from the library:

```
score(track) =
    trackWeight                    # learned taste
  + 0.35 * artistWeight            # artist affinity
  + hourMatch * 0.8                # how much of your listening is in this hour
  + 0.6  if never played           # exploration
  - 2.2  if played in the last 45 minutes
  - 1.2  if more than 60% of its plays were skips
  + random * 0.9                   # so the queue isn't identical every time
```

Tracks with no playable file are excluded. Nothing repeats until the recent
window clears.

## 5. Spotify import

`StreamingHistory_music_*.json` (old export) and
`Streaming_History_Audio_*.json` (new export) both map to the event table:
`ts` → `ts`, `ms_played` → `ms`, `skipped` → `skipped`,
`reason_start` / `reason_end` kept as-is, `offline` and `platform` kept,
`source: 'spotify'`. `YourLibrary.json` becomes likes/artists/albums,
`Playlist1.json` becomes playlists and their items.

A playlist JSON in this shape is imported too (that is what a scraped or
exported playlist looks like):

```json
{ "name": "Phonk", "tracks": [ { "title": "…", "artist": "…", "album": "…", "dur": "2:31" } ] }
```

Each playlist becomes a `playlists` row plus ordered `trackIds` (the
`playlist_items` order), and its membership is written to the event log as
`type: "playlist"` events weighted by position (first five rows count most,
a Spotify-generated playlist ×1.5). Those events do not decay: a playlist he
kept is a standing statement of taste, not a listening moment.

The same scoring code then runs over imported history, so recommendations work
from the first day instead of after weeks of new listening.

## 6. What is deliberately not here

No collaborative filtering (it needs other users), no audio embeddings (they
need a server or a model download), no lyrics/audio feature extraction, no
calls to any music API. Taste is learned from behaviour on this device only.
