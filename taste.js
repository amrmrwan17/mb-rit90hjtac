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
  var MODEL = null, MODEL_REQ = null;
  function loadModel() {
    if (MODEL) return Promise.resolve(MODEL);
    if (MODEL_REQ) return MODEL_REQ;
    MODEL_REQ = fetch('model.json?v=' + encodeURIComponent(window.BUILD || '1'))
      .then(function (r) { return r.json(); })
      .then(function (j) { MODEL = j || null; return MODEL; })
      .catch(function () { MODEL = null; return null; });
    return MODEL_REQ;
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
  function playableId(id) {
    var m = metaOf(id);
    if (!m || !(m.file || m.stream)) return false;
    if (window.DB && DB.isPv) return !DB.isPv(m);
    return !(m.pv || (window.LIBPV && window.LIBPV[id]));
  }

  /* ---- ranking weights: the one place to change how much an artist or a style shows up ----
     keys are normalised artist names (lowercase, no punctuation). 1 = no change. */
  var ARTIST_BOOST = { 'cairokee': 1.30 };   // Cairokee up (Marwan, 2026-12-26)
  var FUNK_W = 0.25;                          // funk at a quarter of its weight (Marwan, 2026-12-26)
  var PHONK_W = 0.25;                         // phonk too (Marwan, 2026-12-26)
  var FUNK_PAT = /(^|\W)funk|\bmtg\b|\bmc\s|brazilian/;
  var PHONK_PAT = /phonk|havoc!|murder in my mind|\bslay!|kordhell|eternxlkz|mvsterious|andromeda|sayfalse|ogryzek|xxephyrr|noiprocses|healer|zemvx|\bdxrk\b|\bgxf\b/;
  function isFunk(id) {
    var m = metaOf(id);
    if (!m) return false;
    var hay = DB.norm((m.artist || '') + ' ' + (m.title || '') + ' ' + (m.album || ''));
    return FUNK_PAT.test(hay);
  }
  function isPhonk(id) {
    var m = metaOf(id);
    if (!m) return false;
    var hay = DB.norm((m.artist || '') + ' ' + (m.title || '') + ' ' + (m.album || ''));
    return PHONK_PAT.test(hay);
  }
  function boostOf(id) {
    var a = artistOf(id);
    var w = (a && ARTIST_BOOST[a]) || 1;
    if (isFunk(id)) w *= FUNK_W;
    if (isPhonk(id)) w *= PHONK_W;
    return w;
  }
  function setBoost(name, w) {
    name = DB.norm(String(name || ''));
    if (!name) return ARTIST_BOOST;
    if (w == null) delete ARTIST_BOOST[name]; else ARTIST_BOOST[name] = Number(w) || 1;
    return ARTIST_BOOST;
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
      var p = { tracks: {}, artists: {}, hours: new Array(24).fill(0), dows: new Array(7).fill(0), n: events.length, lastTs: 0, events: [], hourVibe: new Array(24).fill(null), artistVibe: {} };
      var now = Date.now();
      p.hb = {};   // per track, per hour bucket: [plays, completions]
      var hvAcc = [], avAcc = {};
      events.forEach(function (e) {
        // playlist membership is a standing signal, not something that fades with age
        var w = weight(e) * (e.type === 'playlist' ? 1 : decay(e.ts));
        p.hours[e.hour] = (p.hours[e.hour] || 0) + w;
        p.dows[e.dow] = (p.dows[e.dow] || 0) + w;
        if (e.ts > p.lastTs) p.lastTs = e.ts;
        if (!e.t || e.type === 'search') return;
        var tr = p.tracks[e.t] || (p.tracks[e.t] = { w: 0, n: 0, ms: 0, last: 0, skip: 0, done: 0 });
        tr.w += w; tr.n++;
        if (e.type === 'complete' || (e.pct != null && e.pct >= 0.5)) tr.done++;
        tr.ms += e.ms || 0;
        if (e.ts > tr.last) tr.last = e.ts;
        if (e.skipped) tr.skip++;
        var bk = (e.hour < 6 ? 0 : e.hour < 12 ? 1 : e.hour < 18 ? 2 : 3);
        var hb = p.hb[e.t] || (p.hb[e.t] = [0, 0, 0, 0, 0, 0, 0, 0]);
        hb[bk * 2] += 1;
        if (!e.skipped && (e.type === 'complete' || (e.pct != null && e.pct >= 0.5))) hb[bk * 2 + 1] += 1;
        var meta = (window.DB && DB.D.tracks[e.t]) || null;
        var akey = meta && meta.artist ? DB.norm(meta.artist) : null;
        if (akey) {
          var a = p.artists[akey] || (p.artists[akey] = { w: 0, n: 0, done: 0 });
          a.w += w; a.n++;
          if (e.type === 'complete' || (e.pct != null && e.pct >= 0.5)) a.done++;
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
    // the current listening session: events with less than 30 minutes between them
    var sess = [];
    for (var j = evs.length - 1; j >= 0; j--) {
      if (j < evs.length - 1 && evs[j + 1].ts - evs[j].ts > 30 * 60000) break;
      sess.unshift(evs[j]);
    }
    var recentOk = evs.slice(-3).filter(function (e) { return e.type === 'complete' || (e.pct != null && e.pct >= 0.5); });
    var hour = new Date().getHours();
    var target = vmean(recentOk.map(function (e) { return fv(e.t); })) || p.hourVibe[hour] || null;
    var skippedVibes = sess.filter(function (e) { return e.type === 'skip'; }).map(function (e) { return fv(e.t); }).filter(Boolean).slice(-3);
    var sessE = 0, sessN = 0;
    sess.forEach(function (e) { var v = fv(e.t); if (v) { sessE += v.e; sessN++; } });
    return { mode: (run >= 2 || sameShare >= 0.5) ? 'artist' : ((skipRate >= 0.4 || last6.length >= 5) ? 'explore' : 'flow'),
             artist: lastArtist, artistRun: run, skipRate: skipRate, sameShare: sameShare,
             target: target, skippedVibes: skippedVibes, recentArtists: (function () {
               var o = {}; last6.forEach(function (e) { var a = artistOf(e.t); if (a) o[a] = (o[a] || 0) + 1; }); return o;
             })(), recent: last6.map(function (e) { return artistOf(e.t); }),
             sessionLen: sess.length, sessionEnergy: sessN ? sessE / sessN : 0.5,
             playing: last ? last.t : null, hour: hour };
  }

  function bucketOf(h) { return h < 6 ? 0 : h < 12 ? 1 : h < 18 ? 2 : 3; }

  /* one feature vector per candidate, in the order the model was trained on */
  function featVec(id, p, ctx) {
    var v = fv(id), tr = p.tracks[id] || { n: 0, w: 0 }, a = artistOf(id);
    var days = tr.last ? Math.min(60, Math.max(0, (Date.now() - tr.last) / 86400000)) : 60;
    var hb = p.hb[id] || null, bk = bucketOf(ctx.hour);
    var hbn = hb ? hb[bk * 2] : 0, hbd = hb ? hb[bk * 2 + 1] : 0;
    var av = p.artists[a] || { n: 0, done: 0 };
    var skipDist = 0.55;
    if (v && ctx.skippedVibes.length) {
      skipDist = 1e9;
      for (var i = 0; i < ctx.skippedVibes.length; i++) skipDist = Math.min(skipDist, vdist(v, ctx.skippedVibes[i]));
    }
    var recentCount = ctx.recent.filter(function (x) { return x && x === a; }).length;
    return [
      1,
      Math.log(1 + (tr.n || 0)),
      (tr.n ? (tr.done || 0) / tr.n : 0),
      metaOf(id) && metaOf(id).liked ? 1 : 0,
      Math.log(1 + days),
      v && ctx.target ? vdist(v, ctx.target) : 0.55,
      (ctx.artist && a === ctx.artist) ? 1 : 0,
      ctx.recent.length ? recentCount / ctx.recent.length : 0,
      av.n ? (av.done || 0) / av.n : 0,
      hbn ? hbd / hbn : 0,
      Math.log(1 + ctx.sessionLen),
      v ? (v.e - ctx.sessionEnergy) : 0,
      (tr.n ? 0 : 1),
      recentCount,
      skipDist
    ];
  }

  function prob(feats, M) {
    var s = 0;
    for (var i = 0; i < feats.length; i++) s += ((feats[i] - M.mu[i]) / M.sd[i]) * M.w[i];
    return 1 / (1 + Math.exp(-s));
  }

  function rank(p, ctx, exclude) {
    var all = Object.keys((window.DB && DB.D.tracks) || {});
    var M = MODEL;
    var out = [];
    var ex = {};
    (exclude || []).forEach(function (x) { ex[x] = 1; });
    for (var i = 0; i < all.length; i++) {
      var id = all[i];
      if (ex[id] || id === ctx.playing) continue;
      if (!playableId(id)) continue;
      if (!M) { out.push({ id: id, s: ((p.tracks[id] || { w: 0 }).w || 0) * boostOf(id) }); continue; }
      out.push({ id: id, s: prob(featVec(id, p, ctx), M) * boostOf(id) });
    }
    out.sort(function (a, b) { return b.s - a.s; });
    return out;
  }

  function pickNext(exclude, count, opts) {
    opts = opts || {};
    return loadFeatures().then(function () { return loadModel(); }).then(function () { return compute(); }).then(function (p) {
      var ctx = context(p);
      var ranked = rank(p, ctx, exclude);
      if (!ranked.length) return [];
      var ex = {}, perArtist = {}, out = [];
      (exclude || []).forEach(function (x) { ex[x] = 1; });
      function take(startAt) {
        for (var i = startAt; i < ranked.length; i++) {
          var c = ranked[i];
          if (ex[c.id]) continue;
          var a = artistOf(c.id);
          if (opts.artist && a !== opts.artist) continue;
          if (opts.notArtist && a === opts.notArtist) continue;
          var cap = ARTIST_BOOST[a] ? 2 : 3;   // a boosted artist shows up, but never takes the row over
          if ((perArtist[a] || 0) >= cap) continue;
          ex[c.id] = 1; out.push(c.id); perArtist[a] = (perArtist[a] || 0) + 1;
          return true;
        }
        return false;
      }
      for (var k = 0; k < (count || 1); k++) {
        // a small slice of exploration keeps the model from closing in on itself
        var startAt = (Math.random() < 0.07 && ranked.length > 30) ? (5 + Math.floor(Math.random() * 35)) : 0;
        if (!take(startAt)) take(0);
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
  /* plays that happened in this player (source 'app'), kept apart from the Spotify import */
  function sitePlays(limit) {
    return recent(limit || 5000).then(function (ev) {
      var byId = {}, plays = 0, ms = 0, skips = 0, arts = {}, first = 0, last = 0;
      (ev || []).forEach(function (e) {
        if (e.source === 'spotify' || !e.t) return;
        if (e.type === 'skip' || e.skipped) skips++;
        var done = e.type === 'complete' || (e.pct != null && e.pct >= 0.5) || (e.ms || 0) >= 30000;
        if (!done) return;
        plays++; ms += e.ms || 0;
        if (!first || e.ts < first) first = e.ts;
        if (e.ts > last) last = e.ts;
        var r = byId[e.t] || (byId[e.t] = { n: 0, ms: 0, last: 0 });
        r.n++; r.ms += e.ms || 0;
        if (e.ts > r.last) r.last = e.ts;
      });
      var keys = Object.keys(byId);
      keys.forEach(function (id) { var a = artistOf(id); if (a) arts[a] = 1; });
      return { byId: byId, plays: plays, ms: ms, skips: skips, tracks: keys.length,
        artists: Object.keys(arts).length, first: first, last: last };
    }).catch(function () {
      return { byId: {}, plays: 0, ms: 0, skips: 0, tracks: 0, artists: 0, first: 0, last: 0 };
    });
  }

  function clear() {
    cache = null;
    try { localStorage.removeItem(STAT_KEY); localStorage.removeItem('mb_taste_seen'); } catch (e) {}
    return tx('readwrite').then(function (s) { return req(s.clear()); }).catch(function () {});
  }

  window.Taste = {
    log: log, importAll: importAll, begin: begin, tick: tick, end: end,
    stat: stat, confidence: confidence, compute: compute,
    pickNext: pickNext, forYou: forYou, sections: sections, context: context, loadFeatures: loadFeatures, loadModel: loadModel, model: function () { return MODEL; },
    features: function () { return FEAT; }, recent: recent, clear: clear, seedPlaylist: seedPlaylist,
    sitePlays: sitePlays, artistBoost: function () { return ARTIST_BOOST; }, setBoost: setBoost,
    setFunk: function (w) { FUNK_W = Number(w) || 1; return FUNK_W; }, funkW: function () { return FUNK_W; },
    setPhonk: function (w) { PHONK_W = Number(w) || 1; return PHONK_W; }, phonkW: function () { return PHONK_W; },
    supported: !!window.indexedDB
  };
})();
