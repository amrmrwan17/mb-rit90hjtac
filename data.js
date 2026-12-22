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

  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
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
    var cur = D.playlists[id] || { trackIds: [] };
    D.playlists[id] = {
      id: id, name: p.name, desc: p.desc || cur.desc || '', owner: p.owner || cur.owner || 'أنت',
      cover: p.cover || cur.cover || '',
      source: p.source || cur.source || '',              // '' | spotify | spotify-made | scrape
      externalId: p.externalId || cur.externalId || '',  // the Spotify playlist id
      spotifyMade: p.spotifyMade != null ? !!p.spotifyMade : !!cur.spotifyMade,
      trackIds: (p.trackIds && p.trackIds.length) ? p.trackIds : (cur.trackIds || []),
      created: cur.created || Date.now()
    };
    return D.playlists[id];
  }
  function like(trackId, on) {
    var i = D.likes.indexOf(trackId);
    if (on === false) { if (i > -1) D.likes.splice(i, 1); }
    else if (i === -1) D.likes.push(trackId);
  }
  function isLiked(trackId) { return D.likes.indexOf(trackId) > -1; }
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
  function allTracks() {
    return Object.keys(D.tracks).map(function (k) { return D.tracks[k]; });
  }
  function recentTracks(n) {
    var seen = {}, out = [];
    for (var i = D.history.length - 1; i >= 0 && out.length < (n || 12); i--) {
      var id = D.history[i].t, t = D.tracks[id];
      if (!t) continue;
      var k = norm(t.artist) + '|' + norm(t.title);
      if (seen[k]) continue;
      seen[k] = 1; out.push(t);
    }
    return out;
  }
  function topTracks(n) {
    var c = {};
    D.history.forEach(function (h) { c[h.t] = (c[h.t] || 0) + 1; });
    return Object.keys(c).filter(function (id) { return D.tracks[id]; })
      .sort(function (a, b) { return c[b] - c[a]; }).slice(0, n || 10)
      .map(function (id) { return D.tracks[id]; });
  }
  function likedTracks() { return D.likes.map(function (id) { return D.tracks[id]; }).filter(Boolean); }
  function playlists() { return Object.keys(D.playlists).map(function (k) { return D.playlists[k]; }); }
  function albums() { return Object.keys(D.albums).map(function (k) { return D.albums[k]; }); }
  function artists() { return Object.keys(D.artists).map(function (k) { return D.artists[k]; }); }
  function playlistTracks(id) {
    var p = D.playlists[id]; if (!p) return [];
    return p.trackIds.map(function (t) { return D.tracks[t]; }).filter(Boolean);
  }
  function find(q) {
    var n = norm(q), out = { tracks: [], artists: [], albums: [], playlists: [] };
    if (!n) return out;
    allTracks().forEach(function (t) {
      if (norm(t.title).indexOf(n) > -1 || norm(t.artist).indexOf(n) > -1) out.tracks.push(t);
    });
    artists().forEach(function (a) { if (norm(a.name).indexOf(n) > -1) out.artists.push(a); });
    albums().forEach(function (a) { if (norm(a.name).indexOf(n) > -1) out.albums.push(a); });
    playlists().forEach(function (p) { if (norm(p.name).indexOf(n) > -1) out.playlists.push(p); });
    out.tracks.sort(function (a, b) { return (a.title.length - b.title.length); });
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
      var ids = (p.trackIds || []).map(function (t) {
        if (typeof t === 'string') return D.tracks[t] ? t : null;
        var r = addTrack(t); return r ? r.id : null;
      }).filter(Boolean);
      var before = D.playlists[p.id || ('p:' + norm(p.name))];
      var pl = addPlaylist({ id: p.id, name: p.name, desc: p.desc, cover: p.cover, trackIds: ids,
        source: p.source, externalId: p.externalId, spotifyMade: p.spotifyMade });
      if (pl && !before) added.playlists++;
    });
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
  function createPlaylist(name) {
    var id = 'p:u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    D.playlists[id] = {
      id: id, name: String(name || '').trim() || 'بلاي ليست جديدة', desc: '', cover: '',
      trackIds: [], created: Date.now(), owner: 'أنت', mine: true
    };
    save(true);
    return D.playlists[id];
  }
  function renamePlaylist(id, name) {
    var p = D.playlists[id];
    if (!p) return null;
    var n = String(name || '').trim();
    if (!n) return p;
    p.name = n;
    save(true);
    return p;
  }
  function deletePlaylist(id) {
    if (!D.playlists[id]) return false;
    delete D.playlists[id];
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
    allTracks: allTracks, recentTracks: recentTracks, topTracks: topTracks, likedTracks: likedTracks,
    playlists: playlists, albums: albums, artists: artists, playlistTracks: playlistTracks,
    find: find, mergeImport: mergeImport, clearAll: clearAll, stats: stats,
    createPlaylist: createPlaylist, renamePlaylist: renamePlaylist, deletePlaylist: deletePlaylist,
    addToPlaylist: addToPlaylist, removeFromPlaylist: removeFromPlaylist, moveInPlaylist: moveInPlaylist
  };
  Object.defineProperty(window.DB, 'D', { get: function () { return D; } });
})();
