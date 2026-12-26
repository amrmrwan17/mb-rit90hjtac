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


  /* ---------------- audio vibe features ---------------- */
  var FEAT = null, FEAT_REQ = null;
  function loadFeatures() {
    if (FEAT) return Promise.resolve(FEAT);
    if (FEAT_REQ) return FEAT_REQ;
    FEAT_REQ = fetch('features.json?v=' + encodeURIComponent(window.BUILD || '1'))
      .then(function (r) { return r.json(); })
      .then(function (j) { FEAT = j || {}; return FEAT; })
      .catch(function () { FEAT = {}; return FEAT; });
    return FEAT_REQ;
  }
  var VK = ['t', 'e', 'b', 'o', 'm'];
  function fv(id) {
    var f = FEAT && FEAT[id];
    if (!f) return null;
    return { cl: f[0], t: f[1] / 100, e: f[2] / 100, b: f[3] / 100, o: f[4] / 100, m: f[5] / 100 };
  }
  function vdist(a, b) {
    if (!a || !b) return 0.55;
    var d = 0;
    for (var i = 0; i < VK.length; i++) { var x = (a[VK[i]] || 0) - (b[VK[i]] || 0); d += x * x; }
    return Math.sqrt(d / VK.length);
  }
  function vmean(list) {
    var out = { t: 0, e: 0, b: 0, o: 0, m: 0 }, n = 0;
    (list || []).forEach(function (v) {
      if (!v) return;
      for (var i = 0; i < VK.length; i++) out[VK[i]] += v[VK[i]] || 0;
      n++;
    });
    if (!n) return null;
    for (var i2 = 0; i2 < VK.length; i2++) out[VK[i2]] = out[VK[i2]] / n;
    return out;
  }
  function metaOf(id) { return (window.DB && DB.D.tracks[id]) || null; }
  function artistOf(id) {
    var m = metaOf(id);
    return m && m.artist ? DB.norm(String(m.artist).split(',')[0]) : '';
  }
  function playableId(id) { var m = metaOf(id); return !!(m && (m.file || m.stream)); }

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
      var p = { tracks: {}, artists: {}, hours: new Array(24).fill(0), dows: new Array(7).fill(0), n: events.length, lastTs: 0, events: [], hourVibe: new Array(24).fill(null), artistVibe: {} };
      var SKIP_WINDOW = 60 * 60 * 1000, now = Date.now();   // a skip hides a track for one hour only
      var hvAcc = [], avAcc = {};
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
        if (e.skipped) { tr.skip++; if (now - e.ts < SKIP_WINDOW) tr.skippedAt = Math.max(tr.skippedAt || 0, e.ts); }
        var meta = (window.DB && DB.D.tracks[e.t]) || null;
        var akey = meta && meta.artist ? DB.norm(meta.artist) : null;
        if (akey) {
          var a = p.artists[akey] || (p.artists[akey] = { w: 0, n: 0 });
          a.w += w; a.n++;
        }
      });
      p.events = events.slice().sort(function (a, b) { return a.ts - b.ts; }).slice(-120);
      p.events.forEach(function (e) {
        if (!e.t || e.type === 'search' || e.type === 'like' || e.type === 'unlike' || e.type === 'playlist') return;
        var v = fv(e.t);
        if (!v) return;
        var w = e.type === 'skip' ? -0.6 : (e.pct == null ? 1 : Math.min(1.2, 0.2 + e.pct));
        if (!hvAcc[e.hour]) hvAcc[e.hour] = [];
        hvAcc[e.hour].push({ v: v, w: w });
        var ak = artistOf(e.t);
        if (ak) {
          var a2 = avAcc[ak] || (avAcc[ak] = { list: [], n: 0 });
          if (w > 0) { a2.list.push(v); a2.n++; }
        }
      });
      for (var h = 0; h < 24; h++) {
        if (!hvAcc[h] || !hvAcc[h].length) continue;
        var tot = 0, acc = { t: 0, e: 0, b: 0, o: 0, m: 0 };
        hvAcc[h].forEach(function (x) { var ww = Math.max(0.05, x.w); tot += ww; for (var i = 0; i < VK.length; i++) acc[VK[i]] += (x.v[VK[i]] || 0) * ww; });
        if (tot > 0) { for (var i3 = 0; i3 < VK.length; i3++) acc[VK[i3]] = acc[VK[i3]] / tot; p.hourVibe[h] = acc; }
      }
      for (var ak2 in avAcc) { var m2 = vmean(avAcc[ak2].list); if (m2) p.artistVibe[ak2] = m2; }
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

  /* ---------------- what is he doing right now ---------------- */
  function context(p) {
    var evs = (p.events || []).filter(function (e) {
      return e.t && (e.type === 'play' || e.type === 'complete' || e.type === 'skip');
    });
    var last = evs[evs.length - 1] || null;
    var lastArtist = last ? artistOf(last.t) : '';
    var run = 0;
    if (lastArtist) { for (var i = evs.length - 1; i >= 0; i--) { if (artistOf(evs[i].t) === lastArtist) run++; else break; } }
    var last6 = evs.slice(-6), last8 = evs.slice(-8);
    var sameShare = lastArtist ? last6.filter(function (e) { return artistOf(e.t) === lastArtist; }).length / Math.max(1, last6.length) : 0;
    var skipRate = last8.filter(function (e) { return e.type === 'skip'; }).length / Math.max(1, last8.length);
    var seenA = {}, distinctA = 0;
    last6.forEach(function (e) { var a = artistOf(e.t); if (a && !seenA[a]) { seenA[a] = 1; distinctA++; } });
    var mode = (run >= 2 || sameShare >= 0.5) ? 'artist' : ((skipRate >= 0.4 || distinctA >= 5) ? 'explore' : 'flow');
    var recentOk = evs.slice(-5).filter(function (e) { return e.type === 'complete' || (e.pct != null && e.pct >= 0.5); });
    var hour = new Date().getHours();
    var target = vmean(recentOk.map(function (e) { return fv(e.t); }))
      || p.hourVibe[hour]
      || (lastArtist && p.artistVibe[lastArtist]) || null;
    var skippedVibes = last8.filter(function (e) { return e.type === 'skip'; }).map(function (e) { return fv(e.t); }).filter(Boolean);
    var recentArtists = {}, lastIds = {};
    last6.forEach(function (e) { var a = artistOf(e.t); if (a) recentArtists[a] = 1; });
    evs.slice(-6).forEach(function (e) { lastIds[e.t] = 1; });
    return { mode: mode, artist: lastArtist, artistRun: run, skipRate: skipRate, sameShare: sameShare,
             target: target, skippedVibes: skippedVibes, recentArtists: recentArtists, lastIds: lastIds,
             last: last, hour: hour };
  }

  function score(id, p, ctx, opts) {
    opts = opts || {};
    var v = fv(id), a = artistOf(id), tr = p.tracks[id] || { w: 0, n: 0 };
    var s = (ctx.target && v) ? (1 - vdist(v, ctx.target)) * 2.4 : 0.5;
    var sameArtist = !!(ctx.artist && a && a === ctx.artist);
    if (opts.wantArtist && sameArtist) {
      s += 0.9 * (1 - Math.min(1, (tr.n || 0) / 20));
      if (!tr.n) s += 0.3;                                   // a cut he has never played
    }
    if (ctx.mode === 'artist' && ctx.artist) {
      var av = p.artistVibe[ctx.artist];
      if (a && !sameArtist && av && v && vdist(av, v) < 0.3) s += 0.6;   // same vibe, different artist
      if (ctx.recentArtists[a] && !sameArtist) s -= 0.4;
    }
    if (ctx.mode === 'explore') {
      if (ctx.recentArtists[a]) s -= 1.0;
      s += 0.35 * (1 - Math.min(1, (tr.n || 0) / 15));
    }
    if (ctx.mode === 'flow' && ctx.recentArtists[a]) s -= 0.35;
    if (opts.notArtist && a === opts.notArtist) s -= 2.5;
    if (ctx.lastIds[id]) s -= 3.0;
    if (tr.skippedAt && Date.now() - tr.skippedAt < 3600000) return -1e9;   // skipped in the last hour: out of suggestions
    if (tr.skippedAt && Date.now() - tr.skippedAt < 3 * 3600000) s -= 0.6;   // just past the hour: ease back in
    if (ctx.skippedVibes.length && v) {
      for (var i = 0; i < ctx.skippedVibes.length; i++) {
        if (vdist(ctx.skippedVibes[i], v) < 0.1) { s -= 0.85; break; }
      }
    }
    if (tr.last && Date.now() - tr.last < 12 * 3600000) s -= 0.5;
    var hv = p.hourVibe[ctx.hour];
    if (hv && v) s += (1 - vdist(v, hv)) * 0.5;
    s += (tr.w || 0) * 0.05;
    return s;
  }

  function pickNext(exclude, count, opts) {
    opts = opts || {};
    return loadFeatures().then(function () { return compute(); }).then(function (p) {
      var all = Object.keys((window.DB && DB.D.tracks) || {});
      if (!all.length) return [];
      var ctx = context(p);
      var used = {}, out = [], perArtist = {};
      (exclude || []).forEach(function (x) { used[x] = 1; });
      var pool = all.filter(function (id) { return playableId(id) && !used[id]; });
      var cap = opts.wantArtist ? 3 : 2;
      for (var k = 0; k < (count || 1); k++) {
        var best = null, bestS = -1e9;
        for (var i = 0; i < pool.length; i++) {
          var id = pool[i];
          if (used[id]) continue;
          var a = artistOf(id);
          if (opts.artist && a !== opts.artist) continue;
          if ((perArtist[a] || 0) >= cap) continue;
          var s = score(id, p, ctx, opts) + Math.random() * 0.3;
          if (s > bestS) { bestS = s; best = id; }
        }
        if (!best) break;
        used[best] = 1; out.push(best);
        var ba = artistOf(best); perArtist[ba] = (perArtist[ba] || 0) + 1;
      }
      return out;
    }).catch(function () { return []; });
  }

  /* rows for For you / home: main picks, deeper cuts of the artist he is on, same vibe from other artists */
  function sections() {
    return loadFeatures().then(function () { return compute(); }).then(function (p) {
      var ctx = context(p);
      return pickNext([], 8, {}).then(function (main) {
        var out = [{ k: 'main', title: 'Made for you', ids: main, mode: ctx.mode }];
        var used = main.slice();
        return pickNext(used, 6, ctx.artist ? { artist: ctx.artist, wantArtist: true } : {})
          .then(function (deep) {
            if (deep.length && ctx.artist) { out.push({ k: 'deep', title: 'Deeper cuts', ids: deep }); used = used.concat(deep); }
            return pickNext(used, 8, ctx.artist ? { notArtist: ctx.artist } : {});
          })
          .then(function (vibe) {
            if (vibe.length) out.push({ k: 'vibe', title: 'Same vibe, other artists', ids: vibe });
            return out;
          });
      });
    }).catch(function () { return []; });
  }

  function forYou(count) {
    return sections().then(function (rows) {
      return rows.length ? rows[0].ids.slice(0, count || 6) : [];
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
    pickNext: pickNext, forYou: forYou, sections: sections, context: context, loadFeatures: loadFeatures,
    features: function () { return FEAT; }, recent: recent, clear: clear, seedPlaylist: seedPlaylist,
    supported: !!window.indexedDB
  };
})();
