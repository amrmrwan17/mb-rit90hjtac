/* MRWAN.AI — taste engine.
   A local event log (IndexedDB) plus scoring and an auto-queue.
   Nothing here touches the network: no API, no upload, no analytics.
   Event shape is a superset of Spotify's StreamingHistory fields so an
   export can be imported without a migration. */
(function () {
  'use strict';
  var NAME = 'mb_taste', VER = 1, STORE = 'events', STAT_KEY = 'mb_taste_stat';
  var dbp = null, cache = null, cacheAt = 0;
  var HALF_LIFE_DAYS = 14;

  /* ---------------- storage ---------------- */
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('no-idb')); return; }
      var r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          s.createIndex('ts', 'ts');
          s.createIndex('t', 't');
        }
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('idb-open')); };
    });
    return dbp;
  }
  function tx(mode) { return open().then(function (d) { return d.transaction(STORE, mode).objectStore(STORE); }); }
  function req(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function putAll(list) {
    if (!list.length) return Promise.resolve(0);
    return tx('readwrite').then(function (s) {
      list.forEach(function (e) { s.put(e); });
      return new Promise(function (res, rej) {
        s.transaction.oncomplete = function () { res(list.length); };
        s.transaction.onerror = function () { rej(s.transaction.error); };
      });
    });
  }

  /* ---------------- stat counters (cheap, synchronous) ---------------- */
  function stat() {
    var s = { plays: 0, skips: 0, completes: 0, likes: 0, searches: 0, distinct: 0, firstTs: 0, lastTs: 0 };
    try {
      var raw = localStorage.getItem(STAT_KEY);
      if (raw) { var p = JSON.parse(raw); for (var k in s) if (p[k] != null) s[k] = p[k]; }
    } catch (e) {}
    return s;
  }
  function bump(delta, trackId) {
    var s = stat();
    for (var k in delta) if (delta[k]) s[k] = (s[k] || 0) + delta[k];
    if (trackId) {
      s.lastTs = Date.now();
      if (!s.firstTs) s.firstTs = s.lastTs;
      var seen = {};
      try { seen = JSON.parse(localStorage.getItem('mb_taste_seen') || '{}'); } catch (e) {}
      if (!seen[trackId]) { seen[trackId] = 1; s.distinct = Object.keys(seen).length; localStorage.setItem('mb_taste_seen', JSON.stringify(seen)); }
    }
    try { localStorage.setItem(STAT_KEY, JSON.stringify(s)); } catch (e) {}
    cache = null;
    return s;
  }
  /* how much the engine knows: cold -> warming -> ok */
  function confidence() {
    var s = stat();
    if (s.plays >= 40 && s.distinct >= 3) return 'ok';
    if (s.plays >= 12 && s.distinct >= 2) return 'warming';
    return 'cold';
  }

  /* ---------------- logging ---------------- */
  function sid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  var session = null, lastTouch = 0;
  function sessionId() {
    var t = Date.now();
    if (!session || t - lastTouch > 30 * 60 * 1000) session = sid();
    lastTouch = t;
    return session;
  }

  function log(e) {
    var t = Date.now();
    var d = new Date(t);
    var ev = {
      ts: e.ts || t,
      type: e.type || 'play',
      t: e.t || null,                       // track id
      ms: Math.round(e.ms || 0),
      pct: e.pct == null ? null : Math.round(e.pct * 1000) / 1000,
      dur: Math.round(e.dur || 0),
      hour: e.hour == null ? d.getHours() : e.hour,
      dow: e.dow == null ? d.getDay() : e.dow,
      session: e.session || sessionId(),
      source: e.source || 'app',            // app | spotify
      platform: e.platform || 'web',
      offline: e.offline == null ? !navigator.onLine : !!e.offline,
      view: e.view || null,
      skipped: !!e.skipped,
      reasonStart: e.reasonStart || 'unknown',
      reasonEnd: e.reasonEnd || 'unknown',
      replay: !!e.replay,
      q: e.q || null                        // search query, for type=search
    };
    var out = putAll([ev]);
    if (ev.type === 'search') bump({ searches: 1 }, null);
    else if (ev.type === 'like') bump({ likes: 1 }, ev.t);
    else if (ev.type === 'unlike') bump({ likes: -1 }, null);
    else if (ev.type === 'skip') bump({ plays: 1, skips: 1 }, ev.t);
    else if (ev.type === 'complete') bump({ plays: 1, completes: 1 }, ev.t);
    else if (ev.type === 'play') bump({ plays: 1 }, ev.t);
    return out;
  }

  /* bulk import (Spotify export): same shape, no per-event counter bumps */
  function importAll(list) {
    if (!list || !list.length) return Promise.resolve(0);
    var mapped = list.map(function (e) {
      var d = new Date(e.ts || Date.now());
      return {
        ts: e.ts || Date.now(), type: e.type || (e.skipped ? 'skip' : 'play'), t: e.t || null,
        ms: Math.round(e.ms || 0), pct: e.pct == null ? (e.dur ? Math.min(1, (e.ms || 0) / (e.dur * 1000)) : null) : e.pct,
        dur: Math.round(e.dur || 0), hour: e.hour == null ? d.getHours() : e.hour, dow: e.dow == null ? d.getDay() : e.dow,
        session: e.session || '', source: e.source || 'spotify', platform: e.platform || '',
        offline: !!e.offline, view: null, skipped: !!e.skipped,
        reasonStart: e.reasonStart || 'unknown', reasonEnd: e.reasonEnd || 'unknown',
        replay: !!e.replay, q: null
      };
    });
    var batches = [];
    for (var i = 0; i < mapped.length; i += 400) batches.push(mapped.slice(i, i + 400));
    return batches.reduce(function (p, b) { return p.then(function () { return putAll(b); }); }, Promise.resolve())
      .then(function () {
        var s = stat(), seen = {};
        try { seen = JSON.parse(localStorage.getItem('mb_taste_seen') || '{}'); } catch (e) {}
        mapped.forEach(function (e) {
          s.plays++;
          if (e.skipped) s.skips++;
          if (e.t) seen[e.t] = 1;
        });
        s.distinct = Object.keys(seen).length;
        s.lastTs = Date.now();
        if (!s.firstTs) s.firstTs = Date.now();
        try { localStorage.setItem(STAT_KEY, JSON.stringify(s)); localStorage.setItem('mb_taste_seen', JSON.stringify(seen)); } catch (e) {}
        cache = null;
        return mapped.length;
      });
  }

  /* ---------------- playback tracking ---------------- */
  var cur = null, lastPlayedEnd = 0, lastPlayedId = null;

  function begin(t, opts) {
    opts = opts || {};
    if (!t || !t.id) return;
    if (cur && cur.id !== t.id) end('trackchange');
    if (cur && cur.id === t.id) return;
    cur = {
      id: t.id, dur: Number(t.duration) || 0, started: Date.now(),
      pos: Number(opts.pos) || 0, played: 0, reasonStart: opts.reasonStart || 'clickrow'
    };
  }
  function tick(pos) {
    if (!cur) return;
    pos = Number(pos) || 0;
    var d = pos - cur.pos;
    if (d > 0 && d < 4) cur.played += d * 1000;   // ignores seeks and gaps
    cur.pos = pos;
  }
  function end(reasonEnd, pos) {
    if (!cur) return;
    var c = cur; cur = null;
    if (pos != null) tick(pos);
    var ms = Math.round(c.played);
    var dur = c.dur || 0;
    var pct = dur ? Math.min(1, ms / (dur * 1000)) : 0;
    var done = reasonEnd === 'trackdone' || pct >= 0.9;
    var skipped = !done && (pct < 0.15 || ms < 12000);
    var replay = !!(lastPlayedId === c.id && Date.now() - lastPlayedEnd < 120000);
    var type = done ? 'complete' : (skipped ? 'skip' : 'play');
    lastPlayedId = c.id; lastPlayedEnd = Date.now();
    log({
      type: type, t: c.id, ms: ms, pct: pct, dur: dur, replay: replay, skipped: skipped,
      reasonStart: c.reasonStart, reasonEnd: reasonEnd || (done ? 'trackdone' : 'unknown')
    });
  }

  /* ---------------- profile ---------------- */
  function weight(e) {
    if (e.type === 'like') return 2.5;
    if (e.type === 'unlike') return -1.5;
    if (e.type === 'search') return 0;
    if (e.type === 'playlist') return e.w == null ? 0.5 : e.w;   // membership, pre-weighted
    var p = e.pct;
    if (p == null) {
      // imported history has ms_played but no track duration: score on time heard
      var ms = e.ms || 0;
      p = ms >= 120000 ? 0.95 : ms >= 30000 ? 0.7 : ms >= 10000 ? 0.35 : 0.05;
    }
    if (e.skipped || e.type === 'skip') return -0.7;
    var w = p >= 0.9 ? 1.2 : (p >= 0.5 ? p : p * 1.2);
    if (e.replay) w += 0.6;
    return w;
  }
  function decay(ts) {
    var days = Math.max(0, (Date.now() - ts) / 86400000);
    return Math.pow(0.5, days / HALF_LIFE_DAYS);
  }
  function compute(force) {
    if (!force && cache && Date.now() - cacheAt < 20000) return Promise.resolve(cache);
    var since = Date.now() - 400 * 86400000;
    return open().then(function (d) {
      var s = d.transaction(STORE, 'readonly').objectStore(STORE);
      var r = s.index('ts').openCursor(IDBKeyRange.lowerBound(since));
      var events = [];
      return new Promise(function (res, rej) {
        r.onsuccess = function () {
          var c = r.result;
          if (c) { events.push(c.value); c.continue(); } else res(events);
        };
        r.onerror = function () { rej(r.error); };
      });
    }).then(function (events) {
      var p = { tracks: {}, artists: {}, hours: new Array(24).fill(0), dows: new Array(7).fill(0), n: events.length, lastTs: 0 };
      events.forEach(function (e) {
        // playlist membership is a standing signal, not something that fades with age
        var w = weight(e) * (e.type === 'playlist' ? 1 : decay(e.ts));
        p.hours[e.hour] = (p.hours[e.hour] || 0) + w;
        p.dows[e.dow] = (p.dows[e.dow] || 0) + w;
        if (e.ts > p.lastTs) p.lastTs = e.ts;
        if (!e.t || e.type === 'search') return;
        var tr = p.tracks[e.t] || (p.tracks[e.t] = { w: 0, n: 0, ms: 0, last: 0, skip: 0 });
        tr.w += w; tr.n++;
        tr.ms += e.ms || 0;
        if (e.ts > tr.last) tr.last = e.ts;
        if (e.skipped) tr.skip++;
        var meta = (window.DB && DB.D.tracks[e.t]) || null;
        var akey = meta && meta.artist ? DB.norm(meta.artist) : null;
        if (akey) {
          var a = p.artists[akey] || (p.artists[akey] = { w: 0, n: 0 });
          a.w += w; a.n++;
        }
      });
      cache = p; cacheAt = Date.now();
      return p;
    }).catch(function () { return { tracks: {}, artists: {}, hours: new Array(24).fill(0), dows: new Array(7).fill(0), n: 0, lastTs: 0 }; });
  }

  /* a playlist he owns or follows: order is a signal, and a playlist Spotify
     generated for him says more about his taste than one he curated by hand */
  function seedPlaylist(pl) {
    if (!pl || !pl.items || !pl.items.length) return Promise.resolve(0);
    var made = pl.spotifyMade || /^37i9dQZF1E/.test(pl.externalId || '');
    var evs = pl.items.map(function (t, i) {
      var base = i < 5 ? 1.0 : (i < 15 ? 0.75 : 0.5);
      return { type: 'playlist', t: t, ts: pl.ts || Date.now(), w: base * (made ? 1.5 : 1), source: 'spotify-playlist' };
    });
    return importAll(evs);
  }

  /* ---------------- picking ---------------- */
  function pickNext(exclude, count) {
    return compute().then(function (p) {
      var all = Object.keys((window.DB && DB.D.tracks) || {});
      if (!all.length) return [];
      var used = {}, out = [], recentCut = Date.now() - 45 * 60000, hour = new Date().getHours();
      (exclude || []).forEach(function (x) { used[x] = 1; });
      var hMax = Math.max.apply(null, p.hours.concat([0.001]));
      for (var k = 0; k < (count || 1); k++) {
        var best = null, bestS = -1e9;
        all.forEach(function (id) {
          if (used[id]) return;
          var meta = DB.D.tracks[id];
          if (!meta || !(meta.file || meta.stream)) return;      // can't play it, don't queue it
          var tr = p.tracks[id] || { w: 0, n: 0, last: 0, skip: 0 };
          var a = p.artists[DB.norm(meta.artist || '')] || { w: 0 };
          var s = tr.w * 1.0 + a.w * 0.35;
          if (tr.last && tr.last > recentCut) s -= 2.2;           // heard just now
          s += ((p.hours[hour] || 0) / hMax) * (tr.w > 0 ? 0.8 : 0);
          if (!tr.n) s += 0.6;                                    // explore something unheard
          if (tr.skip && tr.n && tr.skip / tr.n > 0.6) s -= 1.2;   // he keeps skipping it
          s += Math.random() * 0.9;
          if (s > bestS) { bestS = s; best = id; }
        });
        if (!best) break;
        used[best] = 1; out.push(best);
      }
      return out;
    });
  }
  function forYou(count) {
    return compute().then(function (p) {
      var ids = Object.keys(p.tracks).filter(function (id) { return DB.D.tracks[id] && p.tracks[id].n; });
      var playable = ids.filter(function (id) { var t = DB.D.tracks[id]; return t && (t.file || t.stream); });
      // never lead with rows he cannot play; fall back only if nothing is playable
      var pool = playable.length ? playable : ids;
      return pool.sort(function (a, b) { return p.tracks[b].w - p.tracks[a].w; }).slice(0, count || 6);
    });
  }

  /* ---------------- history reads ---------------- */
  function recent(limit, type) {
    return open().then(function (d) {
      var s = d.transaction(STORE, 'readonly').objectStore(STORE);
      var r = s.index('ts').openCursor(null, 'prev');
      var out = [];
      return new Promise(function (res, rej) {
        r.onsuccess = function () {
          var c = r.result;
          if (!c || out.length >= (limit || 200)) { res(out); return; }
          var v = c.value;
          if (!type || v.type === type) out.push(v);
          c.continue();
        };
        r.onerror = function () { rej(r.error); };
      });
    }).catch(function () { return []; });
  }
  function clear() {
    cache = null;
    try { localStorage.removeItem(STAT_KEY); localStorage.removeItem('mb_taste_seen'); } catch (e) {}
    return tx('readwrite').then(function (s) { return req(s.clear()); }).catch(function () {});
  }

  window.Taste = {
    log: log, importAll: importAll, begin: begin, tick: tick, end: end,
    stat: stat, confidence: confidence, compute: compute,
    pickNext: pickNext, forYou: forYou, recent: recent, clear: clear, seedPlaylist: seedPlaylist,
    supported: !!window.indexedDB
  };
})();
