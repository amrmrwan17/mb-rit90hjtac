/* ORBIT — cloud sync for playlists, likes and the private-shelf flags.
   The worker keeps whatever JSON the client posts at /pl/set, so everything lives in
   that one document: {playlists, likes, dl, dlt, dll, updated}.
   Merge, never replace: the newest edit of a playlist wins, track lists are unioned,
   and a removal only sticks when it carries a tombstone, so an older device can never
   resurrect what was deleted nor wipe what it never saw. */
(function () {
  'use strict';
  var API = 'https://mb-audio.amrmrwan17.workers.dev/pl';
  /* the worker only answers /pl/* for a client that carries this key */
  var KEY = 'pl_rlgksfrxinbypu3mgey96v';
  function withKey(u) {
    u = String(u && u.url ? u.url : u);
    if (u.indexOf('/pl/') < 0) return u;
    if (u.indexOf('k=') > -1) return u;
    return u + (u.indexOf('?') > -1 ? '&' : '?') + 'k=' + KEY;
  }
  var PREV_KEY = 'mb_sync_prev_v1';
  var SIG_KEY = 'mb_sync_sig_v1';
  var DEL_KEY = 'mb_sync_del_v1';
  var DEL = { pl: {}, tr: {}, lk: {} };
  var busy = false, lastSig = '', ready = false, pullTimer = null, justMerged = false;

  function now() { return Date.now(); }
  function jget(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function loadDel() {
    var d = jget(DEL_KEY, null);
    if (d && d.pl) DEL = { pl: d.pl || {}, tr: d.tr || {}, lk: d.lk || {} };
    adoptDead();
  }
  /* every playlist the user deleted is remembered by the data layer for good; mirror that
     list into the tombstones so it is pushed, merged and applied on every device */
  function adoptDead() {
    try {
      var dead = (window.DB && DB.plDead) ? DB.plDead() : jget('mb_pl_dead', {});
      Object.keys(dead || {}).forEach(function (id) {
        var ts = dead[id] || now();
        if (!DEL.pl[id] || ts > DEL.pl[id]) DEL.pl[id] = ts;
      });
      saveDel();
    } catch (e) {}
  }
  /* a tombstone is authoritative everywhere: the data layer keeps its own copy in
     mb_pl_dead, which is what stops the library payload from rebuilding a deleted
     playlist. A tombstone that only arrived from the server has to land there too,
     otherwise the next update rebuilds the playlist locally and pushes it back up. */
  function mirrorDead() {
    try {
      var dead = jget('mb_pl_dead', {}) || {}, ch = false;
      Object.keys(DEL.pl).forEach(function (id) {
        var ts = DEL.pl[id] || now();
        if (!dead[id] || ts > dead[id]) { dead[id] = ts; ch = true; }
      });
      if (ch) localStorage.setItem('mb_pl_dead', JSON.stringify(dead));
    } catch (e) {}
  }
  /* the library rebuilds some playlists on every load; a tombstoned id is removed again here */
  function reap() {
    var dead = DEL.pl, changed = false;
    Object.keys(D().playlists || {}).forEach(function (id) {
      if (dead[id]) { delete D().playlists[id]; changed = true; }
    });
    if (changed) { try { DB.save(true); } catch (e) {} try { if (window.renderAll) window.renderAll(); } catch (e) {} }
    return changed;
  }
  function saveDel() { jset(DEL_KEY, DEL); }

  function D() { return (window.DB && window.DB.D) || { playlists: {}, likes: [] }; }

  function plUpd(p) { return (p && (p.upd || p.created)) || 0; }

  function localSnapshot() {
    var pls = {}, likes = (D().likes || []).slice();
    Object.keys(D().playlists || {}).forEach(function (k) {
      var p = D().playlists[k];
      if (!p || p.private) return;
      pls[k] = { id: k, name: p.name || '', upd: plUpd(p), mine: !!p.mine, trackIds: (p.trackIds || []).slice() };
    });
    return { pls: pls, likes: likes };
  }

  /* anything that disappeared since the last look gets a tombstone with its time */
  function diffTombstones() {
    var prev = jget(PREV_KEY, null);
    var cur = localSnapshot();
    /* a difference that came from adopting the server's copy is not a deletion:
       tombstoning it would delete the same track on every other device */
    if (!ready || justMerged) { justMerged = false; jset(PREV_KEY, cur); saveDel(); return cur; }
    if (prev) {
      var t = now();
      Object.keys(prev.pls || {}).forEach(function (id) {
        /* only a playlist the user made can be tombstoned: the ones that come from
           library.json are rebuilt on every load and their track lists move on their own */
        var pv = (prev.pls || {})[id];
        if (!pv || !pv.mine) return;                 /* deletions of any playlist come from plKill */
        if (!cur.pls[id]) return;
        var before = prev.pls[id].trackIds || [], after = cur.pls[id].trackIds || [];
        var keep = {};
        after.forEach(function (x) { keep[x] = 1; });
        before.forEach(function (x) { if (!keep[x]) DEL.tr[id + '|' + x] = t; });
      });
      (prev.likes || []).forEach(function (id) {
        if (cur.likes.indexOf(id) < 0) DEL.lk[id] = t;
      });
    }
    jset(PREV_KEY, cur);
    saveDel();
    return cur;
  }

  function sigOf(s) { return JSON.stringify(s); }

  function dirty() {
    try { return sigOf(localSnapshot()) !== (localStorage.getItem(SIG_KEY) || ''); } catch (e) { return false; }
  }

  function toast(msg) {
    var el = document.getElementById('syncToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'syncToast';
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:14px;z-index:9999;' +
        'background:#13202b;color:#eaf3ff;border:1px solid #2b3f52;border-radius:14px;' +
        'padding:10px 16px;font:600 14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;' +
        'box-shadow:0 8px 30px rgba(0,0,0,.45);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.opacity = '0'; }, 2200);
  }


  function serverPayload() {
    var pls = {};
    Object.keys(D().playlists || {}).forEach(function (k) {
      var p = D().playlists[k];
      if (!p || p.private || !p.id || DEL.pl[k]) return;
      pls[k] = { id: p.id, name: p.name || '', desc: p.desc || '', cover: p.cover || '',
                 owner: p.owner || '', source: p.source || '', externalId: p.externalId || '',
                 spotifyMade: !!p.spotifyMade, mine: !!p.mine, created: p.created || 0,
                 trackIds: (p.trackIds || []).slice(0, 5000), upd: plUpd(p) };
    });
    var likes = (D().likes || []).filter(function (id) { return !DEL.lk[id]; });
    return { playlists: pls, likes: likes, dl: DEL.pl, dlt: DEL.tr, dll: DEL.lk, updated: now() };
  }

  function push(manual) {
    if (busy) return;
    busy = true;
    adoptDead();                    // a deletion made a moment ago rides up with this push
    var body = serverPayload();
    var sig = sigOf(localSnapshot());
    fetch(API + '/set', { method: 'POST', body: JSON.stringify(body), cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('push failed');
        try { localStorage.setItem(SIG_KEY, sig); } catch (e) {}
        lastSig = sig;
      })
      .catch(function () { if (manual) toast('Upload failed \u2014 try again'); })
      .then(function () { busy = false; });
  }

  function mergeInto(srv) {
    if (!srv || typeof srv !== 'object') return false;
    var changed = false;
    /* tombstones travel with the document: adopt the newest from the server */
    ['dl', 'dlt', 'dll'].forEach(function (k) {
      var src = srv[k === 'dl' ? 'dl' : k] || {};
      var dst = k === 'dl' ? DEL.pl : (k === 'dlt' ? DEL.tr : DEL.lk);
      Object.keys(src).forEach(function (id) { if (!dst[id] || src[id] > dst[id]) dst[id] = src[id]; });
    });
    saveDel();
    mirrorDead();

    var sp = srv.playlists || {};
    Object.keys(sp).forEach(function (id) {
      var s = sp[id];
      if (!s || !s.id || s.private) return;
      var lp = D().playlists[id];
      /* a deleted playlist stays deleted: the tombstone wins over any timestamp the
         server copy carries, however new or wrong that stamp is */
      if (DEL.pl[id]) {
        if (lp) { delete D().playlists[id]; changed = true; }
        return;
      }
      if (!lp) {
        D().playlists[id] = { id: id, name: s.name || '', desc: s.desc || '', cover: s.cover || '',
          owner: s.owner || '', source: s.source || '', externalId: s.externalId || '',
          spotifyMade: !!s.spotifyMade, mine: s.mine !== false, created: s.created || now(),
          trackIds: (s.trackIds || []).filter(function (t) { return !DEL.tr[id + '|' + t]; }),
          upd: s.upd || 0 };
        changed = true;
        return;
      }
      if (id === FAV_ID) {
        if (plUpd(s) > plUpd(lp)) { lp.trackIds = (s.trackIds || []).slice(); lp.upd = s.upd; changed = true; }
        return;
      }
      /* union the tracks, then drop only what was removed on both sides */
      var seen = {}, tracks = [];
      (lp.trackIds || []).concat(s.trackIds || []).forEach(function (t) {
        if (!t || seen[t]) return;
        seen[t] = 1;
        var ts = DEL.tr[id + '|' + t] || 0;
        if (ts && ts > plUpd(lp) && ts > plUpd(s)) return;
        tracks.push(t);
      });
      if (tracks.length !== (lp.trackIds || []).length) { lp.trackIds = tracks; changed = true; }
      if (plUpd(s) > plUpd(lp)) {
        lp.name = s.name || lp.name;
        if (s.desc) lp.desc = s.desc;
        if (s.cover) lp.cover = s.cover;
        lp.upd = s.upd;
        changed = true;
      }
    });

    /* a deletion that happened on another device must land here too: the server map
       can still carry the playlist because a stale device pushed it back */
    Object.keys(D().playlists || {}).forEach(function (id) {
      var lp = D().playlists[id];
      var ts = DEL.pl[id] || 0;
      if (ts && lp) { delete D().playlists[id]; changed = true; }
    });

    var likes = D().likes || [];
    (srv.likes || []).forEach(function (id) {
      if (!id || DEL.lk[id] || likes.indexOf(id) > -1) return;
      likes.push(id); changed = true;
    });
    D().likes = likes;
    return changed;
  }

  function pull(first) {
    return fetch(API + '/get?cb=' + now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (srv) {
        var changed = mergeInto(srv);
        justMerged = true;
        ready = true;
        if (changed) {
          try { DB.save(true); } catch (e) {}
          try { if (window.renderAll) window.renderAll(); } catch (e) {}
        }
        diffTombstones();
        return changed;
      })
      .catch(function () { ready = true; });
  }

  /* app.js pushes its own playlist body on every change; carry the rest of the
     document along so a plain playlist push cannot wipe the likes and tombstones */
  var _fetch = window.fetch;
  window.fetch = function (url, opt) {
    try {
      var u = String(url && url.url ? url.url : url);
      var ku = withKey(u);
      if (ku !== u) { url = ku; u = ku; }
      if (opt && opt.method && String(opt.method).toUpperCase() === 'POST' && u.indexOf('/pl/set') > -1 && typeof opt.body === 'string') {
        var b = JSON.parse(opt.body);
        adoptDead();                  // app.js pushes its own body: give it the current tombstones
        var full = serverPayload();
        b.playlists = b.playlists || full.playlists;
        b.likes = full.likes; b.dl = full.dl; b.dlt = full.dlt; b.dll = full.dll;
        b.updated = now();
        opt = Object.assign({}, opt, { body: JSON.stringify(b) });
      }
    } catch (e) {}
    return _fetch.call(window, url, opt);
  };

  /* every DB.save() runs the playlist hook, so this is the single change signal */
  /* the heart feeds one dedicated playlist of its own («المفضلة»), separate from the
     "Liked songs" playlist that came in with the Spotify import */
  var FAV_ID = 'p:fav';
  function syncFav() {
    var likes = (D().likes || []).slice();
    var p = (D().playlists || {})[FAV_ID];
    if (!p) {
      p = { id: FAV_ID, name: 'Favorites', desc: '', cover: '', trackIds: likes.slice(),
            created: now(), owner: 'You', mine: true, upd: now() };
      D().playlists[FAV_ID] = p;
      return true;
    }
    if (p.name !== 'Favorites' && (p.name === 'المفضلة' || !p.name)) { p.name = 'Favorites'; p.upd = now(); }
    var cur = p.trackIds || [];
    if (cur.length === likes.length && likes.every(function (x, i) { return cur[i] === x; })) return false;
    p.trackIds = likes.slice();
    p.upd = now();
    return true;
  }
  var autoT = null;
  function autoPush() {
    /* after the first pull a change goes up on its own; before that the button waits */
    if (!ready) return;
    clearTimeout(autoT);
    autoT = setTimeout(function () { if (dirty()) push(false); }, 1500);
  }
  function hookTouch() {
    var prev = window.__plTouch;
    window.__plTouch = function () {
      try { if (prev) prev.apply(window, arguments); } catch (e) {}
      try { if (syncFav()) { try { DB.save(true); } catch (e2) {} } } catch (e) {}
      try { diffTombstones(); autoPush(); } catch (e) {}
    };
  }

  function boot() {
    loadDel();
    try { if (syncFav()) { try { DB.save(true); } catch (e) {} } } catch (e) {}
    hookTouch();
    jset(PREV_KEY, localSnapshot());   // the first look is a baseline, never a deletion
    setTimeout(function () { pull(true); }, 1800);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) pull(false);
    });
    setInterval(function () { if (!document.hidden) pull(false); }, 45000);
    /* the library payload lands a moment after boot and rebuilds its own playlists */
    var n = 0, t = setInterval(function () { adoptDead(); mirrorDead(); reap(); if (++n > 12) clearInterval(t); }, 2000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { adoptDead(); mirrorDead(); reap(); } });
  }

  window.ORBITSync = { push: function () { push(true); }, pull: pull, dirty: dirty, del: DEL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
