/* MRWAN.AI — data model, storage and Spotify-export import.
   Everything stays in this browser (localStorage). Nothing is uploaded. */
(function () {
  'use strict';
  var KEY = 'mb_data_v1';
  var MAX_HISTORY = 20000;
  var SCHEMA = 2;

  /* v2 adds `plays`: one record per listening segment, shaped as a superset of
     Spotify's StreamingHistory rows (ms_played / skipped / reason_start /
     reason_end / offline / platform), so an export lands on the same schema. */
  var D = {
    v: SCHEMA,
    tracks: {}, artists: {}, albums: {}, playlists: {},
    likes: [], history: [], searches: [], plays: []
  };

  /* Arabic-aware folding: strip harakat/tatweel first (they are marks, not
     letters, so dropping non-letters first would split words apart), then unify
     alef/ya/ta-marbuta/hamza seats, lowercase, collapse spaces. */
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function lev1(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, diff = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++diff > 1) return false;
      if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
    }
    return diff + (la - i) + (lb - j) <= 1;
  }
  function tokens(s) { var n = norm(s); return n ? n.split(' ') : []; }
  /* every query word must hit somewhere in the target text */
  function hits(textN, qTokens) {
    if (!qTokens.length) return 0;
    var tt = textN ? textN.split(' ') : [];
    var score = 0;
    for (var i = 0; i < qTokens.length; i++) {
      var q = qTokens[i], best = 0;
      for (var j = 0; j < tt.length; j++) {
        if (tt[j] === q) { best = Math.max(best, 3); break; }
        if (tt[j].indexOf(q) === 0) { best = Math.max(best, 2); }
        else if (tt[j].indexOf(q) > -1) { best = Math.max(best, 1); }
        else if (q.length >= 4 && tt[j].length >= 4 && lev1(tt[j], q)) { best = Math.max(best, 1); }
      }
      if (!best) return -1;
      score += best;
    }
    return score;
  }
  function key(a, b) { return norm(a) + '|' + norm(b); }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && (p.v === 1 || p.v === 2)) {
          D = p;
          if (p.v === 1) {
            // v1 -> v2: old history entries become play records (no ms/skip info)
            D.plays = (p.history || []).map(function (h) {
              return { t: h.t, ts: h.ts, ms: h.ms || 0, skipped: false, reasonStart: 'unknown',
                       reasonEnd: 'unknown', offline: false, platform: 'web', source: 'app', session: '' };
            });
            D.v = 2;
            save(true);
          }
          if (!D.plays) D.plays = [];
        }
      }
    } catch (e) {}
    return D;
  }
  var saveTimer = null;
  function save(now) {
    clearTimeout(saveTimer);
    var write = function () {
      try { localStorage.setItem(KEY, JSON.stringify(D)); }
      catch (e) {
        // quota: drop oldest history, then retry once
        D.history = D.history.slice(-2000);
        try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e2) {}
      }
    };
    if (now) write(); else saveTimer = setTimeout(write, 400);
    /* playlists are mirrored to the worker; the hook debounces and no-ops when
       nothing about the playlists changed */
    try { if (window.__plTouch) window.__plTouch(); } catch (e) {}
  }

  /* ---------- entities ---------- */
  function addTrack(t) {
    if (!t || !t.title) return null;
    var id = t.id || ('t:' + key(t.artist, t.title));
    var cur = D.tracks[id] || {};
    D.tracks[id] = {
      id: id,
      title: t.title || cur.title || '',
      artist: t.artist || cur.artist || '',
      artistId: t.artistId || cur.artistId || '',
      album: t.album || cur.album || '',
      albumId: t.albumId || cur.albumId || '',
      cover: t.cover || cur.cover || '',
      duration: t.duration || cur.duration || 0,
      file: t.file || cur.file || '',        // same-origin audio file (hosted)
      stream: t.stream || cur.stream || '',  // same-origin url; never a third-party catalogue
      src: t.src || cur.src || '',           // local | hosted (library only, no external streams)
      spotifyUri: t.spotifyUri || cur.spotifyUri || '',
      addedAt: cur.addedAt || Date.now()
    };
    if (D.tracks[id].artist && !D.artists[norm(D.tracks[id].artist)]) {
      D.artists[norm(D.tracks[id].artist)] = { id: norm(D.tracks[id].artist), name: D.tracks[id].artist, image: '' };
    }
    if (D.tracks[id].album && !D.albums[norm(D.tracks[id].album)]) {
      D.albums[norm(D.tracks[id].album)] = {
        id: norm(D.tracks[id].album), name: D.tracks[id].album,
        artist: D.tracks[id].artist, cover: D.tracks[id].cover, year: '',
        single: D.tracks[id].altype === 'single'
      };
    }
    return D.tracks[id];
  }
  function addArtist(a) {
    if (!a || !a.name) return null;
    var id = a.id || norm(a.name);
    D.artists[id] = { id: id, name: a.name, image: a.image || (D.artists[id] && D.artists[id].image) || '' };
    return D.artists[id];
  }
  function addAlbum(al) {
    if (!al || !al.name) return null;
    var id = al.id || norm(al.name);
    D.albums[id] = {
      id: id, name: al.name, artist: al.artist || '',
      cover: al.cover || (D.albums[id] && D.albums[id].cover) || '', year: al.year || ''
    };
    return D.albums[id];
  }
  function addPlaylist(p) {
    if (!p || !p.name) return null;
    var id = p.id || ('p:' + norm(p.name));
    if (plDead()[id]) return null;                      // deleted for good: the payload cannot rebuild it
    var cur = D.playlists[id] || { trackIds: [] };
    D.playlists[id] = {
      id: id, name: p.name, desc: p.desc || cur.desc || '', owner: p.owner || cur.owner || 'أنت',
      cover: p.cover || cur.cover || '',
      source: p.source || cur.source || '',              // '' | spotify | spotify-made | scrape
      externalId: p.externalId || cur.externalId || '',  // the Spotify playlist id
      spotifyMade: p.spotifyMade != null ? !!p.spotifyMade : !!cur.spotifyMade,
      private: p.private != null ? !!p.private : !!cur.private,
      trackIds: (p.trackIds && p.trackIds.length) ? p.trackIds : (cur.trackIds || []),
      created: cur.created || Date.now()
    };
    return D.playlists[id];
  }
  /* the likes array is the one piece of state a broken/partial restore could
     leave in a bad shape, and every like control calls these two. Coerce instead
     of throwing, so a damaged store can never make the heart look dead. */
  function likeList() {
    if (!Array.isArray(D.likes)) D.likes = [];
    return D.likes;
  }
  function like(trackId, on) {
    var L = likeList();
    var i = L.indexOf(trackId);
    if (on === false) { if (i > -1) L.splice(i, 1); }
    else if (i === -1) L.push(trackId);
  }
  function isLiked(trackId) { return likeList().indexOf(trackId) > -1; }
  function play(trackId, ts) {
    D.history.push({ t: trackId, ts: ts || Date.now() });
    if (D.history.length > MAX_HISTORY) D.history = D.history.slice(-MAX_HISTORY);
  }
  function addPlay(rec) {
    if (!rec || !rec.t) return null;
    var r = {
      t: rec.t, ts: rec.ts || Date.now(), ms: Math.round(rec.ms || 0),
      skipped: !!rec.skipped, reasonStart: rec.reasonStart || 'unknown',
      reasonEnd: rec.reasonEnd || 'unknown', offline: !!rec.offline,
      platform: rec.platform || 'web', source: rec.source || 'app', session: rec.session || '',
      pct: rec.pct == null ? null : rec.pct, replay: !!rec.replay
    };
    D.plays.push(r);
    if (D.plays.length > MAX_HISTORY) D.plays = D.plays.slice(-MAX_HISTORY);
    return r;
  }
  function search(q) {
    q = String(q || '').trim();
    if (q.length < 2) return;
    D.searches = [q].concat(D.searches.filter(function (x) { return norm(x) !== norm(q); })).slice(0, 12);
  }

  /* ---------- queries ---------- */
  /* ---- private shelf: server flag (t.pv / LIBPV) + this device's own hide/restore ---- */
  var PV_H = {}, PV_S = {};
  function pvLoad() {
    try { (JSON.parse(localStorage.getItem('mb_pvh') || '[]') || []).forEach(function (i) { PV_H[i] = 1; }); } catch (e) { PV_H = {}; }
    try { (JSON.parse(localStorage.getItem('mb_pvs') || '[]') || []).forEach(function (i) { PV_S[i] = 1; }); } catch (e) { PV_S = {}; }
  }
  function pvBase(id) { return String(id || '').replace(/_\d+$/, ''); }
  pvLoad();
  function isPv(t) {
    if (!t) return false;
    var b = pvBase(t.id);
    if (PV_S[t.id] || PV_S[b]) return false;                 // restored by hand on this device
    return !!(t.pv || PV_H[t.id] || PV_H[b] || (window.LIBPV && (window.LIBPV[t.id] || window.LIBPV[b])));
  }
  function setPv(id, on) {
    var b = pvBase(id);
    if (on) { delete PV_S[id]; delete PV_S[b]; PV_H[id] = 1; PV_H[b] = 1; }
    else { delete PV_H[id]; delete PV_H[b]; PV_S[id] = 1; PV_S[b] = 1; }
    try {
      localStorage.setItem('mb_pvh', JSON.stringify(Object.keys(PV_H)));
      localStorage.setItem('mb_pvs', JSON.stringify(Object.keys(PV_S)));
    } catch (e) {}
  }
  function pvList() { return Object.keys(PV_H).filter(function (k) { return pvBase(k) === k; }); }
  function allTracks() {
    return Object.keys(D.tracks).map(function (k) { return D.tracks[k]; })
      .filter(function (t) { return !isPv(t); });      // private shelf: never in browse or search
  }
  function privateTracks() {
    return Object.keys(D.tracks).map(function (k) { return D.tracks[k]; })
      .filter(function (t) { return isPv(t); });
  }
  function recentTracks(n) {
    var seen = {}, out = [];
    for (var i = D.history.length - 1; i >= 0 && out.length < (n || 12); i--) {
      var id = D.history[i].t, t = D.tracks[id];
      if (!t || isPv(t)) continue;
      var k = norm(t.artist) + '|' + norm(t.title);
      if (seen[k]) continue;
      seen[k] = 1; out.push(t);
    }
    return out;
  }
  /* Marwan (2026-12-26 9:25 PM): a big boost now that fades with time.
     weight = real plays + boost0 * scale * 0.5^(days / half-life). A real play adds to
     the plays side, so a track he keeps playing stays up and one he drops sinks. */
  var BOOST0 = { 'Roma': 120, 'Nefsy Ahbek': 110, 'Wahdy': 100 };
  var BOOST_START = Date.parse('2026-12-26T00:00:00+02:00');
  var BOOST_HALFLIFE_DAYS = 14;
  function boostBase(title) {
    var want = norm(title), base = 0;
    Object.keys(BOOST0).forEach(function (k) { if (norm(k) === want) base = BOOST0[k]; });
    return base;
  }
  function boostFor(title, scale) {
    var base = boostBase(title);
    if (!base) return 0;
    var days = Math.max(0, (Date.now() - BOOST_START) / 86400000);
    return base * (scale || 1) * Math.pow(0.5, days / BOOST_HALFLIFE_DAYS);
  }
  function topTracks(n) {
    var c = {};
    D.history.forEach(function (h) { c[h.t] = (c[h.t] || 0) + 1; });
    var list = Object.keys(c).filter(function (id) { return D.tracks[id] && !isPv(D.tracks[id]); })
      .map(function (id) { return { t: D.tracks[id], n: c[id] }; });
    /* a boosted track with no plays yet still belongs in the ranking */
    Object.keys(BOOST0).forEach(function (name) {
      var want = norm(name);
      if (list.some(function (r) { return norm(r.t.title) === want; })) return;
      Object.keys(D.tracks).some(function (id) {
        var t = D.tracks[id];
        if (!t || isPv(t)) return false;
        if (norm(t.title) === want) { list.push({ t: t, n: 0 }); return true; }
        return false;
      });
    });
    list.forEach(function (r) { r.n += boostFor(r.t.title, 1); });
    list.sort(function (a, b) { return b.n - a.n; });
    return list.slice(0, n || 10).map(function (r) { return r.t; });
  }
  function likedTracks() { return likeList().map(function (id) { return D.tracks[id]; }).filter(function (t) { return t && !isPv(t); }); }
  /* the ride playlist is pinned first everywhere playlists are listed */
  var PINNED = { 'p:wheel': 1, 'p:boost': 2 };
  function playlists() {
    var DEAD_NOW = plDead();
    var all = Object.keys(D.playlists).map(function (k) { return D.playlists[k]; })
      .filter(function (p) { return p.id !== 'p:boost' && !p.private && !DEAD_NOW[p.id]; });   // boost + private live in the Private shelf
    var pin = all.filter(function (p) { return PINNED[p.id]; })
      .sort(function (a, b) { return PINNED[a.id] - PINNED[b.id]; });
    var rest = all.filter(function (p) { return !PINNED[p.id]; });
    return pin.concat(rest);
  }
  function privatePlaylists() {
    return Object.keys(D.playlists).map(function (k) { return D.playlists[k]; })
      .filter(function (p) { return !!p.private; });
  }
  function albums() { return Object.keys(D.albums).map(function (k) { return D.albums[k]; }); }
  function artists() { return Object.keys(D.artists).map(function (k) { return D.artists[k]; }); }
  function playlistTracks(id) {
    var p = D.playlists[id]; if (!p) return [];
    return p.trackIds.map(function (t) { return D.tracks[t]; }).filter(Boolean);
  }
  /* Partial, order-independent search.
     - every word that matters (3+ letters) must land, or at least 70% of them
     - Arabic is folded hard: harakat, tatweel, alef/ya/ta-marbuta/hamza seats,
       and a word-final ه/ة is treated as ا (كده = كدا, حلوه = حلوا) because that
       is how people actually type Egyptian.
     - if nothing lands, retry with one word dropped, then with each word
       dropped in turn, then with trailing letters trimmed. */
  function wordKey(w) {
    return w.replace(/[هة]$/, 'ا');
  }
  function tokens(s) {
    var n = norm(s);
    return n ? n.split(' ').map(wordKey) : [];
  }
  function hits(textN, qTokens) {
    if (!qTokens.length) return 0;
    var tt = textN ? textN.split(' ').map(wordKey) : [];
    var need = 0, got = 0, short = 0, score = 0;
    for (var i = 0; i < qTokens.length; i++) {
      var q = qTokens[i];
      var counts = q.length > 2;
      if (counts) need++;
      var best = 0;
      for (var j = 0; j < tt.length; j++) {
        if (tt[j] === q) { best = 3; break; }
        if (tt[j].indexOf(q) === 0) { if (best < 2) best = 2; }
        else if (tt[j].indexOf(q) > -1) { if (best < 1) best = 1; }
        else if (q.length >= 4 && tt[j].length >= 4 && lev1(tt[j], q)) { if (best < 1) best = 1; }
      }
      if (best) { score += best; if (counts) got++; else short++; }
    }
    if (!need) return short ? score : -1;            // only tiny words: any hit is enough
    return got >= Math.ceil(need * 0.7) ? score : -1;
  }
  function trackScore(t, qt) {
    var ti = norm(t.title), ar = norm(t.artist || ''), al = norm(t.album || '');
    var st = hits(ti, qt), sa = hits(ar, qt), sl = al ? hits(al, qt) : -1;
    if (st < 0 && sa < 0 && sl < 0) {
      // words may be split across title and artist ("weeknd wake")
      if (hits(ti + ' ' + ar, qt) < 0) return -1;
      st = Math.max(st, 0); sa = Math.max(sa, 0);
    }
    var full = qt.join(' ');
    if (ti === full) return 1000;
    if (ti.indexOf(full) === 0) return 900;
    if (st > 0) return 600 + st * 10;
    if (sa > 0) return 400 + sa * 5;
    if (sl > 0) return 300 + sl * 5;
    return 200;
  }
  function find(q) {
    var qt0 = tokens(q), out = { tracks: [], artists: [], albums: [], playlists: [] };
    if (!qt0.length) return out;
    var sets = [qt0], i;
    if (qt0.length > 1) {
      sets.push(qt0.slice(0, qt0.length - 1));
      for (i = 0; i < qt0.length && sets.length < 6; i++) {
        var s2 = qt0.slice(0, i).concat(qt0.slice(i + 1));
        if (s2.length) sets.push(s2);
      }
    }
    var qt = qt0, scored = [], si;
    for (si = 0; si < sets.length; si++) {
      scored = [];
      (function (toks, pen) {
        allTracks().forEach(function (t) {
          var r = trackScore(t, toks);
          if (r >= 0) scored.push([r - pen, t]);
        });
      })(sets[si], si * 5);
      if (scored.length) { qt = sets[si]; break; }
    }
    scored.sort(function (a, b) { return b[0] - a[0] || a[1].title.length - b[1].title.length; });
    out.tracks = scored.map(function (x) { return x[1]; });

    /* still nothing? trim trailing letters off each word and look for it inside */
    if (!out.tracks.length) {
      var loose = [];
      allTracks().forEach(function (t) {
        var hay = norm(t.title) + ' ' + norm(t.artist || '');
        var okAll = qt.every(function (w) {
          var s = w;
          while (s.length > 3) { if (hay.indexOf(s) > -1) return true; s = s.slice(0, -1); }
          return hay.indexOf(s) > -1;
        });
        if (okAll) loose.push(t);
      });
      loose.sort(function (a, b) { return a.title.length - b.title.length; });
      out.tracks = loose;
    }

    var full = qt.join(' ');
    var rankList = function (list, nameOf) {
      var arr = [];
      list.forEach(function (x) {
        var n = norm(nameOf(x));
        var s = hits(n, qt);
        if (s < 0) return;
        arr.push([n.indexOf(full) === 0 ? 900 + s : 500 + s, x]);
      });
      arr.sort(function (a, b) { return b[0] - a[0]; });
      return arr.map(function (y) { return y[1]; });
    };
    out.artists = rankList(artists(), function (a) { return a.name; });
    out.albums = rankList(albums(), function (a) { return a.name + ' ' + (a.artist || ''); });
    out.playlists = rankList(playlists(), function (p) { return p.name; });
    return out;
  }

  /* ---------- import (Spotify export) ---------- */
  function mergeImport(payload) {
    var added = { tracks: 0, playlists: 0, history: 0, likes: 0, artists: 0, albums: 0, plays: 0 };
    (payload.artists || []).forEach(function (a) { if (addArtist(a)) added.artists++; });
    (payload.albums || []).forEach(function (a) { if (addAlbum(a)) added.albums++; });
    (payload.tracks || []).forEach(function (t) {
      var before = D.tracks[t.id || ('t:' + key(t.artist, t.title))];
      var r = addTrack(t);
      if (r && !before) added.tracks++;
    });
    (payload.likes || []).forEach(function (id) {
      if (!isLiked(id)) { like(id, true); added.likes++; }
    });
    (payload.playlists || []).forEach(function (p) {
      var keepAll = !!p.private;
      var ids = (p.trackIds || []).map(function (t) {
        if (typeof t === 'string') return (D.tracks[t] || keepAll) ? t : null;
        var r = addTrack(t); return r ? r.id : null;
      }).filter(Boolean);
      var pid = p.id || ('p:' + norm(p.name));
      SERVER_PLS[pid] = 1;
      var before = D.playlists[pid];
      var pl = addPlaylist({ id: p.id, name: p.name, desc: p.desc, cover: p.cover, trackIds: ids,
        source: p.source, externalId: p.externalId, spotifyMade: p.spotifyMade, private: p.private });
      if (pl && !before) added.playlists++;
    });
    /* a playlist that came from the server and is no longer in the payload was
       merged away or removed: drop the stale local copy so it stops showing up */
    try {
      var keepIds = {};
      (payload.playlists || []).forEach(function (p) { keepIds[p.id || ('p:' + norm(p.name))] = 1; });
      Object.keys(D.playlists).forEach(function (id) {
        var p = D.playlists[id];
        if (!p) return;
        var fromServer = !!(p.externalId || p.source === 'spotify' || p.source === 'spotify-made' || p.spotifyMade);
        if (!fromServer) return;
        if (keepIds[id]) return;
        delete D.playlists[id];
        added.removed = (added.removed || 0) + 1;
      });
    } catch (e) {}
    if (payload.plays && payload.plays.length) {
      payload.plays.forEach(function (p) {
        if (addPlay(p)) added.plays++;
        if (p.ts) D.history.push({ t: p.t, ts: p.ts });
      });
      D.history.sort(function (a, b) { return a.ts - b.ts; });
      if (D.history.length > MAX_HISTORY) D.history = D.history.slice(-MAX_HISTORY);
    }
    (payload.history || []).forEach(function (h) { D.history.push(h); added.history++; });
    if (D.history.length > MAX_HISTORY) D.history = D.history.slice(-MAX_HISTORY);
    D.history.sort(function (a, b) { return a.ts - b.ts; });
    save(true);
    return added;
  }
  /* ---------- playlist operations ---------- */
  /* a playlist the user deleted stays deleted: the id is remembered here for good and the
     sync layer mirrors it to the server as a tombstone, so no device and no library.json
     refresh can bring it back */
  var DEAD_KEY = 'mb_pl_dead';
  function plDead() { try { return JSON.parse(localStorage.getItem(DEAD_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function plKill(id) {
    if (!id) return;
    var d = plDead(); d[id] = Date.now();
    try { localStorage.setItem(DEAD_KEY, JSON.stringify(d)); } catch (e) {}
  }
  /* two playlists were deleted by mistake during a live test. Their tombstones are cleared
     once so library.json can rebuild Midnight Drive and any device that still holds My favv
     can sync it back. */
  var RESURRECT = { 'p:wheel': 1, 'p:uncs47r9fs10': 1 };
  function plResurrect() {
    var d = plDead(), ch = false;
    Object.keys(RESURRECT).forEach(function (id) { if (d[id]) { delete d[id]; ch = true; } });
    if (ch) { try { localStorage.setItem(DEAD_KEY, JSON.stringify(d)); } catch (e) {} }
    return ch;
  }
  try { plResurrect(); } catch (e) {}
  function createPlaylist(name) {
    var id = 'p:u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    D.playlists[id] = {
      id: id, name: String(name || '').trim() || 'بلاي ليست جديدة', desc: '', cover: '',
      trackIds: [], created: Date.now(), owner: 'أنت', mine: true
    };
    save(true);
    return D.playlists[id];
  }
  /* renames are kept on this device and re-applied over the server names on every load */
  var PL_NAMES_KEY = 'mb_plnames';
  /* playlists that come from library.json: their names are authoritative, so a
     local rename from an older build must never override them again */
  var SERVER_PLS = {};
  function plNameOverrides() {
    try { return JSON.parse(localStorage.getItem(PL_NAMES_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function applyPlNames() {
    var ov = plNameOverrides(), any = false, dropped = false;
    Object.keys(ov).forEach(function (id) {
      var v = ov[id], p = D.playlists[id];
      if (!p) return;
      var nm = (v && typeof v === 'object') ? v.n : v;
      var base = (v && typeof v === 'object') ? v.base : null;
      /* an old string rename (or one saved before the server name changed) is stale:
         library.json is the source of truth for the names it ships */
      if (!base || (SERVER_PLS[id] && p.name !== base)) { delete ov[id]; dropped = true; return; }
      if (nm) { p.name = nm; any = true; }
    });
    if (dropped) { try { localStorage.setItem(PL_NAMES_KEY, JSON.stringify(ov)); } catch (e) {} }
    return any;
  }
  function renamePlaylist(id, name) {
    var p = D.playlists[id];
    if (!p) return null;
    var n = String(name || '').trim();
    if (!n) return p;
    var base = p.name;
    p.name = n;
    var ov = plNameOverrides();
    ov[id] = { n: n, base: base };
    try { localStorage.setItem(PL_NAMES_KEY, JSON.stringify(ov)); } catch (e) {}
    save(true);
    return p;
  }
  function deletePlaylist(id) {
    if (!D.playlists[id]) return false;
    delete D.playlists[id];
    plKill(id);
    save(true);
    return true;
  }
  function addToPlaylist(id, trackId) {
    var p = D.playlists[id];
    if (!p || !D.tracks[trackId]) return false;
    if (p.trackIds.indexOf(trackId) > -1) return false;
    p.trackIds.push(trackId);
    save(true);
    return true;
  }
  function removeFromPlaylist(id, trackId) {
    var p = D.playlists[id];
    if (!p) return false;
    var i = p.trackIds.indexOf(trackId);
    if (i < 0) return false;
    p.trackIds.splice(i, 1);
    save(true);
    return true;
  }
  function moveInPlaylist(id, from, to) {
    var p = D.playlists[id];
    if (!p) return false;
    var a = p.trackIds;
    if (from < 0 || from >= a.length) return false;
    to = Math.max(0, Math.min(a.length - 1, to));
    var x = a.splice(from, 1)[0];
    a.splice(to, 0, x);
    save(true);
    return true;
  }

  function clearAll() { D = { v: SCHEMA, tracks: {}, artists: {}, albums: {}, playlists: {}, likes: [], history: [], searches: [], plays: [] }; save(true); }
  function stats() {
    return {
      tracks: Object.keys(D.tracks).length, artists: Object.keys(D.artists).length,
      albums: Object.keys(D.albums).length, playlists: Object.keys(D.playlists).length,
      likes: D.likes.length, history: D.history.length, plays: D.plays.length
    };
  }

  window.DB = {
    load: load, save: save, norm: norm, key: key,
    addTrack: addTrack, addArtist: addArtist, addAlbum: addAlbum, addPlaylist: addPlaylist,
    like: like, isLiked: isLiked, play: play, addPlay: addPlay, search: search,
    allTracks: allTracks, privateTracks: privateTracks, isPv: isPv, setPv: setPv, pvBase: pvBase, pvList: pvList, pvReload: pvLoad, recentTracks: recentTracks, topTracks: topTracks, likedTracks: likedTracks,
    playlists: playlists, privatePlaylists: privatePlaylists, albums: albums, artists: artists, playlistTracks: playlistTracks,
    find: find, mergeImport: mergeImport, boostFor: boostFor, boostBase: boostBase, clearAll: clearAll, stats: stats,
    createPlaylist: createPlaylist, renamePlaylist: renamePlaylist, deletePlaylist: deletePlaylist,
    plDead: plDead, plKill: plKill, plResurrect: plResurrect,
    applyPlNames: applyPlNames, plNameOverrides: plNameOverrides,
    addToPlaylist: addToPlaylist, removeFromPlaylist: removeFromPlaylist, moveInPlaylist: moveInPlaylist
  };
  Object.defineProperty(window.DB, 'D', { get: function () { return D; } });
})();
