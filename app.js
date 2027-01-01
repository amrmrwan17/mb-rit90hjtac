/* MRWAN.AI player — data-driven UI (home / search / library / playlist / now playing).
   Reads everything from window.DB. Audio never leaves this page. */
(function () {
  'use strict';
  var DB = window.DB;
  var T = (window.I18N && window.I18N.t) ? window.I18N.t : function (x) { return x; };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var RTL = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

  var S = {
    view: 'home', tab: 'liked', query: '', results: null,
    playlistId: null, artistId: null, albumId: null, allKind: 'recent',
    queue: [], qi: -1, current: null, playing: false, ctx: 'free', ctxIds: [],
    shuffle: false, repeat: 'off', theme: 'night', extras: false, autoq: true, vol: 1, muted: false,
    recents: []
  };

  /* ---------------- utils ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(t) {
    t = Number(t) || 0; if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function initials(title) {
    var w = String(title || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '♪';
    var s = w[0].slice(0, 1); if (w.length > 1) s += w[1].slice(0, 1);
    return s.toUpperCase();
  }
  function artStyle(seed) {
    var h = 0, str = String(seed || 'x');
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    var a = Math.abs(h) % 360, b = (a + 48) % 360;
    return 'background:linear-gradient(140deg,hsl(' + a + ',55%,34%),hsl(' + b + ',60%,13%))';
  }
  function cover(t, cls) {
    var c = cls || 'cv';
    var label = (t && (t.title || t.name)) || '';
    var ini = esc(initials(label));
    var st = artStyle(label || 'x');
    if (t && t.cover) {
      var c64 = t.cover64 || (String(t.cover).indexOf('-300') > -1 ? String(t.cover).replace('-300', '-64') : '');
      var set = c64 ? ' srcset="' + esc(c64) + ' 64w, ' + esc(t.cover) + ' 300w" sizes="' + (c === 'cv' ? '56px' : '300px') + '"' : '';
      return '<span class="' + c + '" style="' + st + '">' + ini +
        '<img src="' + esc(t.cover) + '"' + set + ' alt="" loading="lazy" decoding="async" data-ini="' + ini + '" data-st="' + esc(st) + '"></span>';
    }
    return '<span class="' + c + '" style="' + st + '">' + ini + '</span>';
  }
  // broken artwork falls back to the initials tile instead of a broken-image icon
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset || !img.dataset.ini) return;
    var p = img.parentNode;
    var ini = img.dataset.ini, st = img.dataset.st || '';
    img.remove();
    p.textContent = ini;
    p.setAttribute('style', st);
  }, true);
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg; el.classList.add('on');
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('on'); }, 2200);
  }

  /* ---------------- theme + extras ---------------- */
  var THEMES = ['orbit', 'neon2', 'paper', 'aurora', 'vapor', 'glass2', 'minimal', 'grid', 'sunset', 'film', 'after-hours', 'zine', 'tape', 'neon', 'pixel', 'manga', 'glass'];
  function applyTheme(name, save) {
    if (THEMES.indexOf(name) < 0) name = 'orbit';   /* a theme he removed falls back to Orbit */
    S.theme = name;
    document.documentElement.dataset.theme = name;
    var root = document.documentElement;
    if (name === 'night') { if (window.__acc) root.style.setProperty('--g', window.__acc); }
    else root.style.removeProperty('--g');
    $$('#set .th').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.th === name ? 'true' : 'false'); });
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#06070a');
    if (save) { try { localStorage.setItem('mb_theme', name); } catch (e) {} }
  }
  function setExtras(on, save) {
    S.extras = !!on;
    $('#exTg').setAttribute('aria-pressed', S.extras ? 'true' : 'false');
    if (save) { try { localStorage.setItem('mb_extras', S.extras ? '1' : '0'); } catch (e) {} }
    if (!S.extras) { hideLyrics(); vizHide(); if (vizTimer) { clearTimeout(vizTimer); vizTimer = 0; } }
    else { if (S.current) loadLyrics(S.current); if (!audio.paused) vizStart(); }
    renderPlayerExtras();
  }

  /* ---------------- audio ---------------- */
  var audio = new Audio();
  audio.preload = 'auto';
  try { audio.setAttribute('playsinline', ''); audio.setAttribute('webkit-playsinline', ''); } catch (e) {}
  window.__audio = audio;
  var seeking = false, pendingSeek = null;

  /* a replaced audio file keeps the same /a/<id> path, and that path is served
     with an immutable cache header, so a phone would keep playing the old
     bytes. Bumping the rev for that id makes the browser fetch it fresh. */
  var AUDIO_REV = {
    'sp:3aR3hSjA1Vw0GXYmngsJS6': 2, 'sp:0VjIjW4GlUZAMYd2vXMi3b': 2, 'sp:04948IGlqY1vSh7AHbueiQ': 2,
    'sp:0BxE4FqsDD1Ot4YuBXwAPp': 2, 'sp:AL1796590499_1': 2, 'sp:AL1793826116_1': 2,
    'sp:3at4D3FZnJnYR0Mfcn6JSN': 2, 'sp:4zy1s9GnxWsNzZp1688euA': 2, 'sp:1Wo8N2ba7ognatAXnoIvnY': 2
  };
  function trackUrl(t) {
    if (!t) return '';
    var u = t.file || t.stream || '';
    if (!u) return '';
    if (localUrl(u)) return u;
    var r = AUDIO_REV[t.id];
    if (r && u.indexOf('?') < 0) return u + '?r=' + r;
    return u;
  }
  function localUrl(u) { return u.indexOf('idb:') === 0 || u.indexOf('blob:') === 0; }
  function corsClass(t) {
    var u = trackUrl(t);
    return !!(u && (localUrl(u) || u.charAt(0) === '/' || u.indexOf(location.origin) === 0));
  }
  function resolveUrl(t) {
    var u = trackUrl(t);
    if (u.indexOf('idb:') === 0) {
      if (!window.Files) return Promise.resolve('');
      return window.Files.url(u.slice(4)).catch(function () { return ''; });
    }
    return Promise.resolve(u);
  }
  /* ---------- problem flags ("فيها مشكلة") ----------
     Kept in its own localStorage key so a library.json refresh can never wipe
     them. Shape: { trackId: { note, ts } } */
  var FLAG_KEY = 'mb_flags_v1';
  /* mirrored to the private worker store so the list survives a device change.
     Shape: { trackId: { note, ts, d? } } — d:1 is a tombstone, so an old
     device cannot bring a removed flag back. */
  var FLAG_API = 'https://mb-audio.amrmrwan17.workers.dev/f/haxc86pz5ptip3q4cefp462chg5jcbyn';
  var FLAG_SYNC = 'idle';
  function flagsAll() { try { return JSON.parse(localStorage.getItem(FLAG_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function flagsSave(f) { try { localStorage.setItem(FLAG_KEY, JSON.stringify(f)); } catch (e) {} }
  function flagsMerge(a, b) {
    var out = {}, k;
    a = a || {}; b = b || {};
    for (k in a) if (Object.prototype.hasOwnProperty.call(a, k)) out[k] = a[k];
    for (k in b) if (Object.prototype.hasOwnProperty.call(b, k)) {
      var x = out[k], y = b[k] || {};
      if (!x || (Number(y.ts) || 0) > (Number(x.ts) || 0)) out[k] = y;
    }
    return out;
  }
  function flagGet(id) { var v = flagsAll()[id]; return (v && !v.d) ? v : null; }
  function syncLabel() {
    return FLAG_SYNC === 'ok' ? T('\u0645\u062a\u0632\u0627\u0645\u0646 \u2713')
      : FLAG_SYNC === 'syncing' ? T('\u0628\u064a\u062a\u0632\u0627\u0645\u0646\u2026')
      : FLAG_SYNC === 'off' ? T('\u0645\u0634 \u0645\u062a\u0632\u0627\u0645\u0646 \u2014 \u0645\u062d\u0641\u0648\u0638 \u0639\u0644\u0649 \u0627\u0644\u062c\u0647\u0627\u0632')
      : T('\u0645\u062d\u0641\u0648\u0638 \u0639\u0644\u0649 \u0627\u0644\u062c\u0647\u0627\u0632');
  }
  function setSyncState(st) {
    FLAG_SYNC = st;
    var el = $('#flagSync');
    if (el) { el.textContent = syncLabel(); el.className = 'syncst ' + st; }
  }
  var flagTimer = null, flagBusy = false;
  function flagSyncSoon() {
    if (flagTimer) clearTimeout(flagTimer);
    flagTimer = setTimeout(function () { flagTimer = null; flagSyncUp(); }, 1400);
  }
  function flagAdopt(remote) {
    var local = flagsAll(), merged = flagsMerge(local, remote || {});
    if (JSON.stringify(merged) !== JSON.stringify(local)) {
      flagsSave(merged);
      if (S.current) paintFlag(S.current.id);
      if (S.view === 'library' && S.tab === 'issues') renderLibrary();
    }
  }
  function flagSyncUp() {
    if (flagBusy) { flagSyncSoon(); return; }
    flagBusy = true;
    setSyncState('syncing');
    fetch(FLAG_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ flags: flagsAll() }) })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { if (!j || !j.ok) throw new Error('bad'); flagBusy = false; flagAdopt(j.flags); setSyncState('ok'); })
      .catch(function () { flagBusy = false; setSyncState('off'); });
  }
  function flagSyncDown() {
    if (flagBusy) return;
    setSyncState(FLAG_SYNC === 'ok' ? 'ok' : 'syncing');
    fetch(FLAG_API, { method: 'GET', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { if (!j || !j.ok) throw new Error('bad'); flagAdopt(j.flags); setSyncState('ok'); })
      .catch(function () { setSyncState('off'); });
  }
  function flaggedTracks() {
    var f = flagsAll(), out = [];
    Object.keys(f).forEach(function (id) {
      var v = f[id] || {}, t = DB.D.tracks[id];
      if (t && !v.d) out.push({ t: t, note: v.note || '', ts: v.ts || 0 });
    });
    out.sort(function (a, b) { return b.ts - a.ts; });
    return out;
  }
  function flagSet(id, note) {
    var f = flagsAll();
    if (note === null) f[id] = { d: 1, ts: Date.now() };
    else f[id] = { note: String(note || '').slice(0, 300), ts: Date.now() };
    flagsSave(f);
    paintFlag(id);
    if (S.view === 'library' && S.tab === 'issues') renderLibrary();
    flagSyncSoon();
  }
  function paintFlag(id) {
    var on = !!flagGet(id);
    $$('[data-flag]').forEach(function (b) {
      if (b.dataset.flag !== id) return;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var row = b.closest('.trow');
      if (row) row.classList.toggle('flagged', on);
    });
    if (S.current && S.current.id === id) {
      var pf = $('#pFlag');
      if (pf) { pf.classList.toggle('on', on); pf.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      $('#pTitle').textContent = (on ? '\u2691 ' : '') + S.current.title;
    }
  }
  /* one like path for the player heart and the row hearts, so a failure in any
     extra (taste log, lyrics fetch) can never make the control look dead */
  function toggleLike(id) {
    if (!id) return;
    var nowLiked = true;
    try { nowLiked = !DB.isLiked(id); } catch (e) { nowLiked = true; }
    try { DB.like(id, nowLiked); } catch (e) {
      try { DB.D.likes = []; DB.like(id, nowLiked); } catch (e2) { toast(T('مش قادر أعدّل الإعجاب — جرّب تاني')); return; }
    }
    var saved = true;
    try { DB.save(); } catch (e) { saved = false; }
    $$('[data-like]').forEach(function (b) {
      if (b.dataset.like !== id) return;
      b.classList.toggle('on', DB.isLiked(id));
      b.setAttribute('aria-pressed', DB.isLiked(id) ? 'true' : 'false');
    });
    var pf = $('#pLike');
    if (pf && S.current && S.current.id === id) pf.classList.toggle('on', DB.isLiked(id));
    if (!saved) toast(T('مساحة التخزين مليانة — الأغنية مش هتتحفظ'));
    try { if (window.Taste) Taste.log({ type: DB.isLiked(id) ? 'like' : 'unlike', t: id, view: S.view }); } catch (e) {}
    if (DB.isLiked(id)) { try { serverLyrics(DB.D.tracks[id], lyToken); } catch (e) {} }
    return DB.isLiked(id);
  }
  function likeCurrent() {
    var t = S.current;
    if (!t) return;
    var nowLiked = true;
    try { nowLiked = !DB.isLiked(t.id); } catch (e) { nowLiked = true; }
    try { DB.like(t.id, nowLiked); } catch (e) {
      try { DB.D.likes = []; DB.like(t.id, nowLiked); } catch (e2) { toast(T('مش قادر أعدّل الإعجاب — جرّب تاني')); return; }
    }
    var saved = true;
    try { DB.save(); } catch (e) { saved = false; }
    paintLike(t.id);
    if (!saved) toast(T('مساحة التخزين مليانة — الأغنية مش هتتحفظ'));
    try { if (window.Taste) Taste.log({ type: DB.isLiked(t.id) ? 'like' : 'unlike', t: t.id, view: 'player' }); } catch (e) {}
    try { if (DB.isLiked(t.id)) serverLyrics(t, lyToken, function () { if (lyrSheetT && lyrSheetT.id === t.id) renderLyrSheet(); }); } catch (e) {}
  }
  function paintLike(id) {
    var on = false;
    try { on = DB.isLiked(id); } catch (e) { on = false; }
    $$('[data-like]').forEach(function (b) {
      if (b.dataset.like !== id) return;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var pf = $('#pLike');
    if (pf && S.current && S.current.id === id) {
      pf.classList.toggle('on', on);
      pf.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  /* the player controls and the row hearts are delegated on document and bound
     before anything else, so a throw anywhere later in the init chain can never
     leave the heart (or play/next/prev/close) dead. */
  function bindCritical() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var b = t.closest('#pLike, #pPlay, #pNext, #pPrev, #pClose, #pFlag, #pLyr, [data-like]');
      if (!b) return;
      if (b.id === 'pLike') { likeCurrent(); return; }
      if (b.id === 'pFlag') { if (S.current) openFlag(S.current.id); return; }
      if (b.id === 'pLyr') { openLyrSheet(); return; }
      if (b.id === 'pPlay') { togglePlay(); return; }
      if (b.id === 'pNext') { step(1); return; }
      if (b.id === 'pPrev') { prevTrack(); return; }
      if (b.id === 'pClose') { closePlayer(); return; }
      if (b.dataset && b.dataset.like) { toggleLike(b.dataset.like); }
    }, true);
  }
  function safe(label, fn) {
    try { fn(); } catch (e) { logErr('init:' + label, e); }
  }
  function logErr(label, e) {
    var msg = label + ': ' + String((e && e.message) || e);
    try {
      var log = JSON.parse(localStorage.getItem('mb_errlog') || '[]');
      log.unshift({ t: Date.now(), m: msg.slice(0, 220), b: window.BUILD || 0 });
      localStorage.setItem('mb_errlog', JSON.stringify(log.slice(0, 5)));
    } catch (e2) {}
    try { if (window.__showErr) window.__showErr(msg); } catch (e3) {}
  }
  var flagTarget = null;
  function openFlag(id) {
    var t = DB.D.tracks[id];
    if (!t) return;
    flagTarget = id;
    var cur = flagGet(id);
    $('#flagSub').textContent = t.title + ' — ' + (t.artist || '');
    $('#flagNote').value = cur ? cur.note : '';
    $('#flagClear').hidden = !cur;
    $('#flagSheet').hidden = false;
    setTimeout(function () { try { $('#flagNote').focus(); } catch (e) {} }, 60);
  }
  function closeFlag() { $('#flagSheet').hidden = true; flagTarget = null; }
  function copyText(txt, ok) {
    var done = function () { try { ok(); } catch (e) {} };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { legacyCopy(txt); done(); });
    } else { legacyCopy(txt); done(); }
  }
  function legacyCopy(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e) {}
  }

  function applyVolume() {
    try { audio.volume = S.vol; audio.muted = !!S.muted; } catch (e) {}
    var el = $('#pVol');
    if (el) el.value = String(Math.round(S.vol * 100));
    var n = $('#pVolN');
    if (n) n.textContent = S.muted ? '0' : String(Math.round(S.vol * 100));
    var m = $('#pMute');
    if (m) {
      m.classList.toggle('on', !!S.muted);
      m.innerHTML = '<svg class="ic"><use href="#i-' + (S.muted ? 'volx' : 'vol') + '"/></svg>';
      m.setAttribute('aria-pressed', S.muted ? 'true' : 'false');
    }
  }

  /* ---------- offline: what is saved here, the banner, and auto-switching ---------- */
  var offlineSet = {};
  function isOffline() { return !navigator.onLine; }
  function refreshOfflineSet() {
    var s = {};
    try { DB.allTracks().forEach(function (t) { if (t.file && localUrl(t.file)) s[t.id] = 1; }); } catch (e) {}
    offlineSet = s;
    if (window.caches && caches.open) {
      caches.open('mb-media-v1').then(function (c) { return c.keys(); }).then(function (keys) {
        var urls = {};
        keys.forEach(function (r) { urls[r.url] = 1; });
        try { DB.allTracks().forEach(function (t) { if (t.file && urls[t.file]) s[t.id] = 1; }); } catch (e) {}
        offlineSet = s; paintOffline();
      }).catch(function () { paintOffline(); });
    }
    return s;
  }
  function offlineCount() { return Object.keys(offlineSet).length; }
  function paintOffline() {
    var bar = document.getElementById('offlineBar');
    if (!isOffline()) { if (bar) bar.remove(); return; }
    var n = offlineCount();
    var msg = n
      ? ('Offline - playing saved songs (' + n + ') / أوفلاين: بتسمع من اللي متخزن')
      : 'Offline / أوفلاين: مفيش أغاني متخزنة على الجهاز';
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'offlineBar';
      bar.setAttribute('role', 'status');
      bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 8px);' +
        'z-index:9999;background:#b3261e;color:#fff;font:600 12px/1.4 system-ui,sans-serif;padding:7px 14px;' +
        'border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none;max-width:92vw;text-align:center;direction:ltr';
      document.body.appendChild(bar);
    }
    bar.textContent = msg;
  }
  /* the network is gone: if what is playing is not saved here, start something that is */
  function goOffline() {
    var s = refreshOfflineSet();
    setTimeout(function () {
      paintOffline();
      var cur = S.current;
      if (cur && s[cur.id]) return;
      var list = [];
      try { list = DB.allTracks().filter(function (t) { return s[t.id]; }); } catch (e) {}
      if (!list.length) return;
      var pick = list[Math.floor(Math.random() * list.length)];
      S.ctx = 'free'; S.ctxIds = [];
      setQueue(list.map(miniTrack), list.indexOf(pick));
      loadTrack(pick, true);
      toast('Offline - switching to saved songs');
    }, 300);
  }
  window.addEventListener('online', function () { refreshOfflineSet(); paintOffline(); });
  window.addEventListener('offline', goOffline);
  refreshOfflineSet();
  paintOffline();

  /* a track that can't play (no file, 404, zero length) never parks the player:
     it is skipped at once, and five failures in a row stop the attempt. */
  var skipFails = 0;
  var errRecover = 0;
  var retryTimer = 0, resumeAt = 0, restoreRows = 0;
  var MOBILE = window.matchMedia('(max-width:640px)');
  try { history.scrollRestoration = 'manual'; } catch (e) {}

  function retryNow() {
    if (!retryTimer) return;
    clearTimeout(retryTimer); retryTimer = 0;
    var wanted = !audio.paused;
    pendingSeek = resumeAt || null;
    audio.load();
    if (wanted) { var p = audio.play(); if (p && p.catch) p.catch(function () {}); }
  }
  window.addEventListener('online', retryNow);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) retryNow(); });

  function lazyRows(box, list) {
    var n = 0, mark = document.createElement('div');
    mark.style.height = '1px';
    box._all = list;
    box.after(mark);
    function add(count) {
      var from = n;
      box.insertAdjacentHTML('beforeend', list.slice(from, from + count).map(function (t, i) { return rowHTML(t, from + i); }).join(''));
      n = Math.min(list.length, from + count);
    }
    if (!window.IntersectionObserver) { add(list.length); return; }
    add(Math.max(60, restoreRows));
    var io = new IntersectionObserver(function (es) {
      if (!box.isConnected) { io.disconnect(); return; }
      if (!es[es.length - 1].isIntersecting) return;
      add(60);
      io.unobserve(mark);
      if (n < list.length) io.observe(mark);
    }, { root: MOBILE.matches ? null : $('#view'), rootMargin: '800px' });
    io.observe(mark);
  }
  var failedIds = {};
  function advanceAfterFail() {
    if (S.current && S.current.id) failedIds[S.current.id] = 1;
    skipFails++;
    if (skipFails >= 5) {
      skipFails = 0;
      try { audio.pause(); } catch (e) {}
      toast(T('٥ تراكات ورا بعض مش موجودة — وقفت المحاولة'));
      return;
    }
    var n = S.queue.length, i = S.qi;
    for (var k = 1; k <= n; k++) {
      var j = (i + k) % n;
      if (j === i) break;
      var nx = S.queue[j];
      if (nx && playable(nx)) { S.qi = j; loadTrack(nx, true); return; }
    }
    try { audio.pause(); } catch (e) {}
    toast(T('مفيش تراك متاح بعده'));
  }

  /* ---- load speed on a weak connection ---- */
  var pre = null, warmed = {};
  function preloadNext() {
    var nx = S.queue[S.qi + 1];
    if (!nx) return;
    var u = trackUrl(nx);
    if (!u || localUrl(u)) return;
    try {
      if (!pre) { pre = new Audio(); pre.preload = 'auto'; pre.muted = true; }
      if (pre.getAttribute('data-u') === u) return;
      pre.setAttribute('data-u', u);
      pre.src = u;
      pre.load();
    } catch (e) {}
  }
  /* offline cache: desktop only, and every entry expires 7 days after it was stored */
  var MEDIA_TTL = 7 * 86400000, MEDIA_CACHE = 'mb-media-v1', MEDIA_TS_KEY = 'mb_media_ts';
  function isDesktop() {
    if (/Android|iPhone|iPad|iPod|Mobile|Opera Mini/i.test(navigator.userAgent)) return false;
    try { if (matchMedia('(pointer:coarse)').matches && innerWidth < 900) return false; } catch (e) {}
    return true;
  }
  function mediaTs() {
    try { return JSON.parse(localStorage.getItem(MEDIA_TS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function mediaTsSave(m) {
    try { localStorage.setItem(MEDIA_TS_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function cacheClean() {
    if (!window.caches) return Promise.resolve(0);
    var m = mediaTs(), now = Date.now(), dead = [], n = 0;
    Object.keys(m).forEach(function (u) { if (now - m[u] > MEDIA_TTL) dead.push(u); });
    if (!dead.length) return Promise.resolve(0);
    return caches.open(MEDIA_CACHE).then(function (c) {
      return Promise.all(dead.map(function (u) {
        delete m[u];
        return c.delete(u, { ignoreVary: true }).then(function (ok) { if (ok) n++; }).catch(function () {});
      }));
    }).then(function () { mediaTsSave(m); return n; }).catch(function () { return 0; });
  }
  function warmTrack(t) {
    if (!t || !t.file || localUrl(t.file) || warmed[t.id]) return;
    if (!isDesktop()) return;                     // phones keep nothing on disk
    if (!window.caches || !navigator.serviceWorker || !navigator.serviceWorker.controller) return;
    if ((t.duration || 0) > 600) return;          // skip very long files: not worth the data
    warmed[t.id] = 1;
    var url = trackUrl(t);
    fetch(url).then(function (r) {
      if (!r || !r.ok) { delete warmed[t.id]; return; }
      return r.blob().then(function () {
        var m = mediaTs();
        m[url] = Date.now();
        mediaTsSave(m);
      });
    }).catch(function () { delete warmed[t.id]; });
  }

  /* ---- previous follows what actually played, not the queue index ---- */
  var HIST_KEY = 'mb_hist', histMark = null;
  /* history is a list plus a pointer, like a browser's back/forward stack */
  function histState() {
    try {
      var h = JSON.parse(localStorage.getItem(HIST_KEY) || 'null');
      if (h && h.list && typeof h.ptr === 'number') {
        if (h.list.length > 15) { var cut = h.list.length - 15; h.list = h.list.slice(-15); h.ptr = Math.max(0, h.ptr - cut); }
        return h;
      }
      if (Array.isArray(h)) return { list: h, ptr: h.length - 1 };   // older format
    } catch (e) {}
    return { list: [], ptr: -1 };
  }
  function histSave(st) { try { localStorage.setItem(HIST_KEY, JSON.stringify(st)); } catch (e) {} }
  function histPush(id) {
    if (!id) return;
    var st = histState();
    if (st.list[st.ptr] === id) return;            // already sitting on this entry
    st.list = st.list.slice(0, st.ptr + 1);        // going back then playing something new drops the forward part
    st.list.push(id);
    st.ptr = st.list.length - 1;
    if (st.list.length > 15) { st.list = st.list.slice(-15); st.ptr = st.list.length - 1; }   // 15 steps back is enough
    histSave(st);
  }
  function histBack() {
    var st = histState();
    while (st.ptr > 0) {
      st.ptr--;
      var id = st.list[st.ptr], t = DB.D.tracks[id];
      if (t && playable(t) && !failedIds[id]) { histSave(st); return t; }
    }
    histSave(st);
    return null;
  }
  function histForward() {
    var st = histState();
    while (st.ptr < st.list.length - 1) {
      st.ptr++;
      var id = st.list[st.ptr], t = DB.D.tracks[id];
      if (t && playable(t) && !failedIds[id]) { histSave(st); return t; }
    }
    histSave(st);
    return null;
  }
  function histJumpTo(id) {
    var st = histState();
    for (var i = st.list.length - 1; i >= 0; i--) if (st.list[i] === id) { st.ptr = i; histSave(st); return true; }
    return false;
  }
  function syncQueueIndex(id) {
    for (var k = 0; k < S.queue.length; k++) if (S.queue[k] && S.queue[k].id === id) { S.qi = k; return; }
  }
  function prevTrack() {
    if (window.Taste) Taste.end('backbtn', audio.currentTime || 0);
    var t = histBack();
    if (t) { syncQueueIndex(t.id); histMark = t.id; loadTrack(t, true); return; }
    stepBack();                                    // nothing usable in history: walk the queue back
  }
  /* walk the queue backwards, skipping anything unavailable or already failed */
  function stepBack() {
    if (!S.queue.length) return;
    var st = histState();
    var ahead = {};                                  // what prev already walked back over: never bounce into it
    st.list.slice(st.ptr + 1).forEach(function (id) { ahead[id] = 1; });
    if (S.current) ahead[S.current.id] = 1;
    var n = S.queue.length, i = S.qi;
    for (var k = 1; k <= n; k++) {
      var j = (i - k + n) % n;
      if (j === i) break;
      var t = S.queue[j];
      if (t && playable(t) && !failedIds[t.id] && !ahead[t.id]) { S.qi = j; loadTrack(t, true); return; }
    }
    toast(T('مفيش تراك متاح قبله'));
  }

  /* a heartbeat the admin page can trust: the audio itself is served from the service
     worker's media cache, so those requests never reach the worker and the session log
     would look frozen. This pings on every track start and once a minute while playing. */
  var SESS_PING = 'https://mb-audio.amrmrwan17.workers.dev/s/ping';
  /* a stable id for THIS device: two phones on the same wifi (or two tabs with the same
     user agent) used to collide on one session key and overwrite each other */
  function sessCid() {
    var k = 'mb_cid', v = '';
    try { v = localStorage.getItem(k) || ''; } catch (e) {}
    if (!v) {
      v = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem(k, v); } catch (e) {}
    }
    return v;
  }
  /* ---- the event log -------------------------------------------------------------
     every meaningful move on the site (a page, a play, a stop with the real listening
     time, next/prev, a search, a playlist) is buffered here and sent in one small batch
     every ~15 seconds, never a request per click. The worker stamps the IP and the
     device; the page itself sends nothing about the person. */
  var EV_URL = 'https://mb-audio.amrmrwan17.workers.dev/ev';
  var evQ = [], evTimer = null, evAcc = 0, evT0 = 0, evSlug = '', evLast = {};
  function evBody(list) { return JSON.stringify({ cid: sessCid(), v: 1, ev: list }); }
  function evFlush(sync) {
    try {
      if (evTimer) { clearTimeout(evTimer); evTimer = null; }
      if (!evQ.length) return;
      var batch = evQ.splice(0, 30);
      if (sync) {
        try {
          if (navigator.sendBeacon && navigator.sendBeacon(EV_URL, new Blob([evBody(batch)], { type: 'text/plain' }))) return;
        } catch (e) {}
      }
      fetch(EV_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: evBody(batch), keepalive: true, cache: 'no-store' })
        .catch(function () { try { if (evQ.length < 120) evQ = batch.concat(evQ); } catch (e) {} });
    } catch (e) {}
  }
  function evAdd(t, d) {
    try {
      var e = { t: String(t || '').slice(0, 12), ts: Date.now() };
      if (!e.t) return;
      if (d) for (var k in d) {
        var v = d[k];
        if (v === undefined || v === null || v === '') continue;
        e[k] = String(v).slice(0, 90);
      }
      evQ.push(e);
      if (evQ.length >= 30) evFlush(false);
      else if (!evTimer) evTimer = setTimeout(function () { evFlush(false); }, 15000);
    } catch (e) {}
  }
  /* real listening time: counted a second at a time, only while the element advances */
  function evPlay(t) {
    /* one line per real listen: the player fires 'play' again for every source it tries,
       and those repeats used to fill the log with the same track three times */
    var slug = sessSlug(t);
    if (!slug) return;
    if (evSlug === slug) return;                       // already counting this one
    if (Date.now() - (evLast[slug] || 0) < 15000) return;   // a retry, not a new listen
    try { evStop(); } catch (e) {}
    evLast[slug] = Date.now();
    evSlug = slug; evAcc = 0; evT0 = 0;
    evAdd('play', { s: slug, n: (t && t.title) || '', a: (t && t.artist) || '' });
  }
  function evStop() {
    if (!evSlug) return;
    var slug = evSlug, ms = Math.round(evAcc);
    evSlug = ''; evAcc = 0; evT0 = 0;
    /* under a second is a switch, not listening: it is logged, but never counted */
    evAdd(ms >= 1200 ? 'stop' : 'skip', { s: slug, ms: ms });
  }
  setInterval(function () {
    try {
      var a = sessAudio();
      if (!a) return;
      if (!a.paused && !a.ended) { if (evT0) evAcc += Math.min(2000, Date.now() - evT0); evT0 = Date.now(); }
      else evT0 = 0;
    } catch (e) {}
  }, 1000);
  window.addEventListener('pagehide', function () { try { evStop(); } catch (e) {} evFlush(true); }, true);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') evFlush(true);
  });

  /* ---- playback state reporting -------------------------------------------------
     one sender, one request in flight, always a fresh snapshot of the real element.
     (listeners on a single <audio> survive src changes; what loses state is a failed
     or out-of-order request, so nothing is marked sent until the server answers) */
  var sessBusy = false, sessDirty = false, sessQ = null, sessSeq = 0;
  var sessSentSt = '', sessSentSlug = '', sessFail = 0;
  function sessAudio() { return window.__audio || $('#audio') || document.querySelector('audio'); }
  function sessSlug(t) { return String((t && t.id) || '').split(':').pop(); }
  function sessSnapshot() {
    var a = sessAudio(), cur = S.current;
    if (!a || !cur) return null;
    if (!a.src && a.paused) return null;
    return { st: (a.paused || a.ended) ? 'paused' : 'playing', slug: sessSlug(cur), pos: Math.floor(a.currentTime || 0) };
  }
  /* a tiny diagnostic dot: green = the last ping reached the server, red = it failed.
     tap it for the last response (version, state, track, HTTP result). */
  function sessDot(ok, line) {
    try {
      var d = document.getElementById('sessdot');
      if (!d) {
        d = document.createElement('div'); d.id = 'sessdot';
        d.style.cssText = 'position:fixed;left:5px;bottom:5px;width:7px;height:7px;border-radius:50%;' +
          'z-index:9998;opacity:.5;background:#666';
        d.addEventListener('click', function () {
          var p = document.getElementById('sesspanel');
          if (!p) {
            p = document.createElement('div'); p.id = 'sesspanel';
            p.style.cssText = 'position:fixed;left:5px;bottom:18px;max-width:86vw;background:#0b0b0d;color:#ddd;' +
              'font:11px/1.5 monospace;padding:7px 9px;border-radius:8px;z-index:9999;white-space:pre-wrap;' +
              'direction:ltr;text-align:left;border:1px solid #333';
            document.body.appendChild(p);
          }
          p.style.display = (p.style.display === 'none' || !p.style.display) ? 'block' : 'none';
          p.textContent = window.__sessInfo || '(no ping yet)';
        });
        document.body.appendChild(d);
      }
      d.style.background = (ok === null || ok === undefined) ? '#666' : (ok ? '#22c55e' : '#ef4444');
      d.title = line || '';
    } catch (e) {}
  }
  /* a beacon that cannot be blocked: a plain GET on an <img>, no CORS, no preflight */
  function sessBeacon(q) {
    try { var im = new Image(); im.src = q + '&b=' + Date.now(); } catch (e) {}
  }
  function sessQueue(delay) {
    if (sessQ) clearTimeout(sessQ);
    sessQ = setTimeout(sessFlush, delay == null ? 300 : delay);
  }
  function sessFlush() {
    var snap = sessSnapshot();
    if (!snap) return;
    sessSeq = Math.max(Date.now(), sessSeq + 1);
    var q = SESS_PING + '?cid=' + encodeURIComponent(sessCid()) + '&seq=' + sessSeq +
      '&st=' + encodeURIComponent(snap.st) + '&pos=' + snap.pos +
      (snap.slug ? '&slug=' + encodeURIComponent(snap.slug) : '') +
      (ownCode() ? '&own=' + encodeURIComponent(ownCode()) : '');
    /* the beacon goes out on every flush, even while a fetch is still hanging: one stuck
       request used to freeze every ping after it and the session disappeared from the bar */
    sessBeacon(q);
    if (sessBusy) { sessDirty = true; return; }
    sessBusy = true; sessDirty = false;
    var ok = false, settled = false;
    var ctl = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    var finish = function (good) {
      if (settled) return;
      settled = true;
      sessBusy = false;
      if (good) { sessSentSt = snap.st; sessSentSlug = snap.slug; sessFail = 0; }
      else { sessFail++; }
      var ver = '';
      try { var sc = document.querySelector('script[src*=app]'); ver = ((sc && sc.src) || '').split('v=')[1] || ''; } catch (e) {}
      window.__sessInfo = 'v' + ver + '  cid=' + sessCid() + '\n' +
        new Date().toLocaleTimeString('en-GB') + '  st=' + snap.st + '  pos=' + snap.pos + '\n' +
        'track=' + snap.slug + '\nHTTP ' + (good ? 'ok' : 'FAILED') + '  fails=' + sessFail;
      sessDot(good, 'v' + ver + ' · ' + (good ? 'ping ok' : 'ping failed') + ' · ' + snap.st);
      if (sessDirty || !good) sessQueue(good ? 200 : 2500);
    };
    /* a request that never answers must not hold the sender hostage */
    setTimeout(function () { if (!settled) { try { if (ctl) ctl.abort(); } catch (e) {} finish(false); } }, 9000);
    try {
      var opts = { method: 'POST', cache: 'no-store', keepalive: true };
      if (ctl) opts.signal = ctl.signal;
      fetch(q, opts)
        .then(function (r) { ok = !!r.ok; })
        .catch(function () { ok = false; })
        .then(function () { finish(ok); });
    } catch (e) { finish(false); }
  }
  /* the reconciler: compare the real element with what the server confirmed, and
     re-send when they differ or when the last attempt failed */
  setInterval(function () {
    try {
      var snap = sessSnapshot();
      if (!snap) return;
      if (sessFail > 0 || snap.st !== sessSentSt || snap.slug !== sessSentSlug) sessQueue(0);
    } catch (e) {}
  }, 5000);
  window.__sessNow = function () { try { sessQueue(150); } catch (e) {} };
  setTimeout(function () { try { sessDot(null, 'no ping yet'); } catch (e) {} }, 1200);
  function sessNow() { sessQueue(150); }
  /* the live bar is for the owner's own devices only: opening the site once with the
     owner link (?own=...) marks this device, and every session ping carries that code */
  function ownCode() {
    try {
      var u = new URL(location.href), c = u.searchParams.get('own');
      if (c) {
        localStorage.setItem('mb_own', c);
        u.searchParams.delete('own');
        history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + (u.hash || ''));
      }
      return localStorage.getItem('mb_own') || '';
    } catch (e) { return ''; }
  }
  function pingSession(t) {
    if (!t) return;
    sessQueue(400);
    setTimeout(liveFetch, 900);
    if (sessTimer) { clearInterval(sessTimer); sessTimer = null; }
    sessTimer = setInterval(function () { if (S.current) sessQueue(0); }, 60000);
  }
  var sessTimer = null;

  /* ---- live session bar ---------------------------------------------------------
     what is playing right now, which session it is, and whether it is live. The
     worker sends a track slug and a session number only: no IP, no device, nothing
     about the network ever reaches this page. */
  var LIVE_API = 'https://mb-audio.amrmrwan17.workers.dev/s/live';
  var liveTimer = null, liveIdx = null;
  function liveIndex() {
    if (liveIdx) return liveIdx;
    var m = {};
    try {
      Object.keys(DB.D.tracks || {}).forEach(function (k) {
        var t = DB.D.tracks[k];
        if (!t || !t.id) return;
        var bare = String(t.id).split(':').pop();
        if (bare && !m[bare]) m[bare] = t;
      });
    } catch (e) {}
    liveIdx = m;
    return m;
  }
  /* one row per live session: cover, title/artist, PLAYING/PAUSED and its session number.
     all copy is English - the bar is public and reads the same for every visitor */
  function lbRow(s) {
    var t = (s && s.slug) ? (liveIndex()[s.slug] || liveIndex()[String(s.slug).split(':').pop()]) : null;
    var title = t ? (t.title || t.name || '') : '';
    var artist = t ? (t.artist || '') : '';
    var stateCls = s.playing ? 'on' : 'off';
    var cov = (t && t.cover)
      ? '<img src="' + esc(t.cover) + '" alt="" loading="lazy" decoding="async">'
      : esc(title ? initials(title) : '\u266b');
    return '<div class="lb-row">'
      + '<span class="lb-dot ' + stateCls + '"></span>'
      + '<span class="lb-cover">' + cov + '</span>'
      + '<span class="lb-text"><b>' + esc(title || 'Untitled') + '</b><i>' + esc(artist) + '</i></span>'
      + '<span class="lb-right"><em class="' + stateCls + '">' + (s.playing ? 'PLAYING' : 'PAUSED') + '</em>'
      + (s.no ? '<span class="lb-sess">SESSION ' + s.no + '</span>' : '')
      + '</span></div>';
  }
  function livePaint(d) {
    var bar = document.getElementById('liveBar');
    if (!bar) return;
    var list = document.getElementById('lbList'), cnt = document.getElementById('lbCount');
    /* the worker sends every session that is playing or paused; an older worker sends one */
    var arr = [];
    if (d && d.sessions && d.sessions.length) arr = d.sessions.slice(0);
    else if (d && d.online && d.slug) arr = [{ no: d.no, slug: d.slug, playing: !!d.playing, paused: !!d.paused }];
    var on = arr.length > 0;
    bar.hidden = !on;
    document.body.classList.toggle('live-on', on);
    if (!on) { document.body.style.setProperty('--lbex', '0px'); return; }
    if (cnt) cnt.textContent = arr.length === 1 ? '1 SESSION' : arr.length + ' SESSIONS';
    if (list) list.innerHTML = arr.map(lbRow).join('');
    /* the bar grows with the number of rows, so the page below it moves down by the extra height */
    document.body.style.setProperty('--lbex', Math.max(0, bar.offsetHeight - 54) + 'px');
  }
  function liveFetch() {
    fetch(LIVE_API, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) livePaint(d); })
      .catch(function () {});
  }
  function liveStart() {
    try { livePaint(null); } catch (e) {}
    liveFetch();
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = setInterval(liveFetch, 20000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) liveFetch(); });
  }
  /* ---- playlists across devices ------------------------------------------------
     user playlists were localStorage-only, so a playlist made on one device never
     existed on another. They are now mirrored to the worker (one small blob) and
     merged back on every load; private playlists never leave the device. */
  var PL_API = 'https://mb-audio.amrmrwan17.workers.dev/pl';
  var plPushTimer = null, plLastSent = '', plBusy = false, plReady = false, plSnap = {};
  function plPublic(p) {
    if (!p || !p.id || p.private) return null;
    return { id: p.id, name: p.name || '', desc: p.desc || '', cover: p.cover || '',
             owner: p.owner || '', source: p.source || '', externalId: p.externalId || '',
             spotifyMade: !!p.spotifyMade, mine: !!p.mine, created: p.created || 0,
             trackIds: (p.trackIds || []).slice(0, 5000), upd: p.upd || p.created || 0 };
  }
  function plPayload() {
    var out = {};
    Object.keys(DB.D.playlists || {}).forEach(function (k) {
      var p = plPublic(DB.D.playlists[k]);
      if (p) out[k] = p;
    });
    return out;
  }
  function plPush(delay) {
    if (!plReady) return;                       // never push before the first pull: an empty
                                                // local map must not wipe what is on the server
    if (plPushTimer) clearTimeout(plPushTimer);
    plPushTimer = setTimeout(function () {
      var body = JSON.stringify({ playlists: plPayload(), updated: Date.now() });
      if (body === plLastSent || plBusy) return;
      plBusy = true;
      fetch(PL_API + '/set', { method: 'POST', body: body, cache: 'no-store' })
        .then(function (r) { if (r.ok) plLastSent = body; })
        .catch(function () {})
        .then(function () { plBusy = false; });
    }, delay == null ? 1500 : delay);
  }
  function plPull() {
    return fetch(PL_API + '/get', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (d) {
        var srv = (d && d.playlists) || {}, changed = false;
        Object.keys(srv).forEach(function (k) {
          var sp = srv[k];
          if (!sp || !sp.id || sp.private) return;
          var lp = DB.D.playlists[sp.id];
          if (lp && lp.private) return;                      // never overwrite a private one
          try { if (DB.plDead && DB.plDead()[sp.id]) return; } catch (e) {}   // a deleted playlist never comes back
          if (!lp || (sp.upd || 0) > (lp.upd || lp.created || 0)) {
            DB.D.playlists[sp.id] = { id: sp.id, name: sp.name, desc: sp.desc || '', cover: sp.cover || '',
              owner: sp.owner || 'أنت', source: sp.source || '', externalId: sp.externalId || '',
              spotifyMade: !!sp.spotifyMade, mine: sp.mine !== false, created: sp.created || Date.now(),
              trackIds: sp.trackIds || [], upd: sp.upd || 0 };
            changed = true;
          }
        });
        plReady = true;
        if (changed) { try { DB.save(true); } catch (e) {} try { if (window.renderAll) window.renderAll(); } catch (e) {} }
        return changed;
      });
  }
  function plKey(p) {
    var c = {};
    Object.keys(p).forEach(function (k) { if (k !== 'upd') c[k] = p[k]; });
    return JSON.stringify(c);
  }
  window.__plTouch = function () {
    try {
      var touched = false;
      Object.keys(DB.D.playlists || {}).forEach(function (k) {
        var p = DB.D.playlists[k];
        if (!p) return;
        var j = plKey(p);
        if (plSnap[k] !== j) { plSnap[k] = j; p.upd = Date.now(); touched = true; }
      });
      if (touched) plPush();
    } catch (e) {}
  };
  window.__plPull = plPull;
  setTimeout(function () { try { plPull(); } catch (e) {} }, 1200);

  function loadTrack(t, autoplay, startAt) {
    if (!t) return;
    S.current = t;
    window.__audio = audio;                 // always the element in use
    pingSession(t);                         // forced ping for the new track
    pendingSeek = (typeof startAt === 'number' && startAt > 0) ? startAt : null;
    clearTimeout(retryTimer); retryTimer = 0;
    resumeAt = pendingSeek || 0; errRecover = 0;
    var raw = trackUrl(t);
    if (!raw) {
      setMeta(t); renderBar(); renderPlayer();
      toast(T('«') + t.title + T('» لسه من غير صوت — بعدّي للي بعده'));
      advanceAfterFail();
      return;
    }
    setMeta(t);
    ensureAhead(4);
    DB.play(t.id);
    accentFromArt(t.cover);
    if (S.extras) loadLyrics(t);
    renderBar(); renderPlayer(); saveState();
    resolveUrl(t).then(function (u) {
      if (!u) { toast(T('«') + t.title + T('» مش موجود على الجهاز — بعدّي')); advanceAfterFail(); return; }
      if (S.current !== t) return;
      try { audio.crossOrigin = (corsClass(t) && !localUrl(u)) ? 'anonymous' : null; } catch (e) {}
      audio.src = u;
      preloadNext();
      if (autoplay) { var p = audio.play(); if (p && p.catch) p.catch(function () {}); kickPlay(t); }
    });
  }
  function togglePlay() {
    try { evAdd('press', { a: audio.paused ? 'play' : 'pause' }); } catch (e) {}
    if (!S.current) { if (S.queue.length) { S.qi = 0; loadTrack(S.queue[0], true); } return; }
    if (audio.paused) { if (!audio.src) loadTrack(S.current, true); else audio.play().catch(function () {}); }
    else audio.pause();
  }
  function setQueue(list, index) {
    var target = list[index || 0];
    var keep = list.filter(function (t) { return t && playable(t); });
    var at = target ? keep.indexOf(target) : 0;
    if (at < 0) at = 0;                       // clicked a track with no audio: start at the next playable one
    S.queue = keep;
    S.qi = at;
    if (S.shuffle) shuffleQueue();
  }
  function shuffleQueue() {
    if (!S.queue.length) return;
    var cur = S.queue[S.qi];
    for (var i = S.queue.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = S.queue[i]; S.queue[i] = S.queue[j]; S.queue[j] = t;
    }
    S.qi = Math.max(0, S.queue.indexOf(cur));
  }
  function step(d, auto) {
    if (!auto) evAdd(d > 0 ? 'next' : 'prev');
    if (d > 0) {
      var fwd = histForward();
      if (fwd) { syncQueueIndex(fwd.id); histMark = fwd.id; loadTrack(fwd, true); return; }
    }
    if (!S.queue.length) return;
    if (window.Taste) Taste.end(d > 0 ? 'fwdbtn' : 'backbtn', audio.currentTime || 0);
    var i = S.qi + d;
    if (i >= S.queue.length && d > 0 && S.repeat !== 'one') extendSync(8);
    if (i < 0) i = S.repeat === 'off' ? 0 : S.queue.length - 1;
    if (i >= S.queue.length) i = S.repeat === 'off' ? S.queue.length - 1 : 0;
    S.qi = i;
    loadTrack(S.queue[i], true);
  }
  /* the track that just ended has to be followed by one that really starts. The pick is
     synchronous (no promise between the ended event and the play call), and the queue
     refill happens afterwards in the background. */
  function kickPlay(t) {
    setTimeout(function () {
      if (S.current !== t) return;
      if (!audio.paused || !audio.src) return;
      try { var p = audio.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }, 450);
  }
  function autoAdvance() {
    if (!S.queue.length) return;
    var n = S.queue.length, i = S.qi, nx = null, j;
    for (var k = 1; k <= n; k++) {
      j = (i + k) % n;
      if (j === i) break;
      var c = S.queue[j];
      if (c && playable(c) && !failedIds[c.id]) { nx = c; S.qi = j; break; }
    }
    if (!nx) { autoExtend(); return; }
    loadTrack(nx, true);
    kickPlay(nx);
    if (S.qi >= S.queue.length - 3) { try { extendSync(8); } catch (e) {} }
  }
  function removeFromQueue(id) {
    var i = -1;
    for (var k = 0; k < S.queue.length; k++) if (S.queue[k] && S.queue[k].id === id) { i = k; break; }
    if (i < 0) return false;
    var wasCurrent = (i === S.qi);
    S.queue.splice(i, 1);
    if (i < S.qi) S.qi--;
    if (wasCurrent) {
      if (S.queue.length) { S.qi = Math.min(S.qi, S.queue.length - 1); loadTrack(S.queue[S.qi], true); }
      else { S.qi = -1; try { audio.pause(); } catch (e) {} }
    }
    renderPlayer();
    return true;
  }
  function clearQueue() {
    var cur = S.current;
    S.queue = cur ? [cur] : [];
    S.qi = cur ? 0 : -1;
    renderPlayer();
    toast(T('الطابور اتمسح'));
  }
  function sameCurrent(t) {
    return !!(t && S.current && t.id === S.current.id && audio.src);
  }
  /* ---------- keeping the queue alive ---------- */
  function shuffleArr(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  /* Pick tracks to keep the queue going after a search / album / playlist runs
     out. Order of preference: same artists -> same albums -> other tracks of
     the playlists these came from -> anything playable. Works with zero
     listening history, which is what a cold engine needs. */
  function fillerPool(seeds, excl, n) {
    var seen = {}, out = [];
    (excl || []).forEach(function (id) { seen[id] = 1; });
    var push = function (t) {
      if (!t || seen[t.id] || out.length >= n) return;
      if (!(t.file || t.stream)) return;
      if (isOffline() && !offlineSet[t.id]) return;
      seen[t.id] = 1; out.push(t);
    };
    var all = DB.allTracks();
    var arts = {}, albs = {};
    seeds.forEach(function (t) { if (t && t.artist) arts[DB.norm(t.artist)] = 1; if (t && t.album) albs[DB.norm(t.album)] = 1; });
    var seedIds = {};
    seeds.forEach(function (t) { if (t) seedIds[t.id] = 1; });
    shuffleArr(all.filter(function (t) { return t.artist && arts[DB.norm(t.artist)]; })).forEach(push);
    if (out.length < n) shuffleArr(all.filter(function (t) { return t.album && albs[DB.norm(t.album)]; })).forEach(push);
    if (out.length < n) {
      var fromPls = [];
      DB.playlists().forEach(function (p) {
        var hit = (p.trackIds || []).some(function (id) { return seedIds[id]; });
        if (!hit) return;
        (p.trackIds || []).forEach(function (id) { var t = DB.D.tracks[id]; if (t) fromPls.push(t); });
      });
      shuffleArr(fromPls).forEach(push);
    }
    if (out.length < n) shuffleArr(all.filter(function (t) { return t.file || t.stream; })).forEach(push);
    return out.slice(0, n);
  }
  /* build the queue as: 2 from what he picked, 1 suggestion, repeat, then all
     suggestions. So the queue never dead-ends on a short list. */
  function mixQueue(list) {
    if (!list.length) return list.slice();
    /* playing a playlist/album/artist: keep its own order, no outside suggestions yet */
    if (S.ctx === 'playlist') return list.slice();
    /* the toggle only decides whether suggestions are interleaved (on) or
       appended after the list (off). It can never stop the queue growing. */
    var ids = list.map(function (t) { return t.id; });
    var want = Math.max(4, Math.ceil(list.length / 2) + 4);
    var pool = fillerPool(list.slice(0, 12), ids, want);
    if (!pool.length) return list.slice();
    if (!S.autoq) return list.concat(pool);
    var out = [], pi = 0;
    for (var i = 0; i < list.length; i++) {
      out.push(list[i]);
      if ((i + 1) % 2 === 0 && pi < pool.length && i < list.length - 1) out.push(pool[pi++]);
    }
    while (pi < pool.length) out.push(pool[pi++]);
    return out;
  }
  /* append n suggestions right now (no async, no engine needed) */
  function extendSync(n) {
    var excl = S.queue.map(function (x) { return x.id; });
    var seeds = S.queue.slice(-5).map(function (x) { return DB.D.tracks[x.id]; }).filter(Boolean);
    var pool = fillerPool(seeds, excl, n);
    pool.forEach(function (t) { S.queue.push(miniTrack(t)); });
    saveState();
    if (!$('#player').hidden) renderPlayer();
    return pool.length;
  }
  /* whatever is playing, keep suggestions ready behind it: if fewer than
     `min` tracks are left, top the queue up right away. */
  function ensureAhead(min) {
    if (!S.queue.length) return 0;
    min = min || 4;
    var left = S.queue.length - 1 - S.qi;
    if (left >= min) return 0;
    var excl = S.queue.map(function (x) { return x.id; });
    if (S.ctx === 'playlist' && S.ctxIds.length) {
      var have = {};
      S.queue.forEach(function (x) { have[x.id] = 1; });
      var rest = S.ctxIds.filter(function (id) { return !have[id]; });
      var addedCtx = 0;
      rest.slice(0, Math.max(5, min - left + 2)).forEach(function (id) {
        var ct = DB.D.tracks[id];
        if (ct && (ct.file || ct.stream)) { S.queue.push(miniTrack(ct)); addedCtx++; }
      });
      if (addedCtx) { saveState(); return addedCtx; }
      S.ctx = 'free'; S.ctxIds = [];      // the playlist is finished: suggest freely from here
    }
    var seeds = S.queue.slice(Math.max(0, S.qi - 1), S.qi + 1).map(function (x) { return DB.D.tracks[x.id]; }).filter(Boolean);
    if (seeds.length < 2) seeds = seeds.concat(S.queue.slice(-3).map(function (x) { return DB.D.tracks[x.id]; }).filter(Boolean));
    var pool = fillerPool(seeds, excl, Math.max(5, min - left + 2));
    pool.forEach(function (t) { S.queue.push(miniTrack(t)); });
    if (pool.length) saveState();
    return pool.length;
  }
  function autoExtend() {
    var excl = S.queue.map(function (x) { return x.id; });
    var done = function (added) { saveState(); if (!$('#player').hidden) renderPlayer(); if (added) step(1); };
    var warm = window.Taste && Taste.confidence() !== 'cold';
    if (!warm) { done(extendSync(8)); return; }
    Taste.pickNext(excl, 6).then(function (ids) {
      var added = 0;
      ids.forEach(function (id) {
        var t = DB.D.tracks[id];
        if (!t || excl.indexOf(id) > -1 || !(t.file || t.stream)) return;
        S.queue.push(miniTrack(t)); excl.push(id); added++;
      });
      if (added < 3) added += extendSync(6 - added);
      done(added);
    }).catch(function () { done(extendSync(8)); });
  }

  function playList(list, startIndex, ctxType) {
    if (!list.length) return;
    var t = list[startIndex || 0];
    if (sameCurrent(t)) { openPlayer(); renderBar(); return; }   // already playing: never reload
    S.ctx = ctxType || 'free';
    S.ctxIds = S.ctx === 'playlist' ? list.map(function (x) { return x.id; }) : [];
    var mixed = mixQueue(list);
    var at = mixed.indexOf(t);
    setQueue(mixed, at > -1 ? at : 0);
    loadTrack(S.queue[S.qi], true);
    openPlayer();
  }
  function miniTrack(t) {
    if (!t) return null;
    return {
      id: t.id, title: t.title, artist: t.artist || '', album: t.album || '', cover: t.cover || '',
      duration: t.duration || 0, file: t.file || '', stream: t.stream || '', src: t.src || ''
    };
  }
  function saveState() {
    try {
      var prev = null;
      try { prev = JSON.parse(localStorage.getItem('mb_now') || 'null'); } catch (e) {}
      // never wipe a saved track/queue just because nothing is loaded yet in this session
      var keep = !S.current && prev && prev.id;
      localStorage.setItem('mb_now', JSON.stringify({
        id: keep ? prev.id : (S.current && S.current.id) || null,
        t: keep ? (prev.t || 0) : (audio.currentTime || 0),
        qi: keep ? prev.qi : S.qi,
        q: keep ? (prev.q || []) : S.queue.slice(0, 200).map(function (x) { return x.id; }),
        cur: keep ? (prev.cur || null) : miniTrack(S.current),
        qlist: keep ? (prev.qlist || []) : S.queue.slice(0, 120).map(miniTrack),
        view: S.view === 'search' ? 'search' : (S.view === 'library' || INNER[S.view]) ? 'library' : 'home',
        ltab: S.tab
      }));
    } catch (e) {}
  }

  /* ---------------- media session ---------------- */
  function setMeta(t) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title || '', artist: t.artist || '', album: t.album || 'ORBIT',
        artwork: t.cover ? [{ src: t.cover, sizes: '512x512', type: 'image/jpeg' }] : []
      });
    } catch (e) {}
  }
  var msPosAt = 0;
  function msPosition(force) {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    var now = Date.now();
    if (!force && now - msPosAt < 1200) return;
    msPosAt = now;
    try {
      var d = audio.duration;
      if (!d || !isFinite(d) || d <= 0) return;
      navigator.mediaSession.setPositionState({
        duration: d, playbackRate: audio.playbackRate || 1,
        position: Math.min(d, Math.max(0, audio.currentTime || 0))
      });
    } catch (e) {}
  }
  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var h = {
      play: function () { audio.play().catch(function () {}); },
      pause: function () { audio.pause(); },
      previoustrack: function () { prevTrack(); },
      nexttrack: function () { step(1); },
      seekbackward: function (d) { try { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); } catch (e) {} },
      seekforward: function (d) { try { audio.currentTime = audio.currentTime + (d.seekOffset || 10); } catch (e) {} },
      seekto: function (d) { try { audio.currentTime = d.seekTime; } catch (e) {} },
      stop: function () { try { audio.pause(); audio.currentTime = 0; } catch (e) {} }
    };
    Object.keys(h).forEach(function (k) { try { navigator.mediaSession.setActionHandler(k, h[k]); } catch (e) {} });
  }

  /* ---------------- accent from artwork ---------------- */
  var accToken = 0;
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2, d = mx - mn;
    if (d) {
      s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function accentFromArt(src) {
    if (!src) return;
    var token = ++accToken, img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      if (token !== accToken) return;
      try {
        var c = document.createElement('canvas'); c.width = c.height = 24;
        var x = c.getContext('2d'); x.drawImage(img, 0, 0, 24, 24);
        var d = x.getImageData(0, 0, 24, 24).data, buckets = {}, best = null, bestScore = -1;
        for (var i = 0; i < d.length; i += 4) {
          var hsl = rgb2hsl(d[i], d[i + 1], d[i + 2]);
          if (hsl[1] < .22 || hsl[2] < .18 || hsl[2] > .93) continue;
          var k = Math.round(hsl[0] / 12);
          var e = buckets[k] || (buckets[k] = { n: 0, r: 0, g: 0, b: 0, s: 0 });
          e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2]; e.s += hsl[1];
        }
        for (var kk in buckets) { var q = buckets[kk], sc = q.n * (0.5 + q.s / q.n); if (sc > bestScore) { bestScore = sc; best = q; } }
        if (!best) return;
        var h2 = rgb2hsl(best.r / best.n, best.g / best.n, best.b / best.n);
        var col = 'hsl(' + Math.round(h2[0]) + ' ' + Math.round(Math.min(.95, Math.max(.55, h2[1])) * 100) + '% ' +
          Math.round(Math.min(.72, Math.max(.56, h2[2])) * 100) + '%)';
        window.__acc = col;
        if (S.theme === 'night') document.documentElement.style.setProperty('--g', col);
      } catch (err) {}
    };
    img.src = src;
  }

  /* ---------------- lyrics ---------------- */
  var lyToken = 0, lyLines = [], lyPlain = '', lyIdx = -2;
  function cleanTitle(s) {
    return String(s || '').replace(/\((?:official|lyrics?|audio|video|hd|hq|remaster(?:ed)?)[^)]*\)/gi, '')
      .replace(/\[[^\]]*\]/g, '').replace(/\s*[-–]\s*(?:official|lyrics?|audio|video).*$/i, '').trim();
  }
  function parseLrc(txt) {
    var out = [], lines = String(txt).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/);
      if (m) {
        var t = (+m[1]) * 60 + (+m[2]) + (m[3] ? +('0.' + m[3]) : 0);
        var s = m[4].replace(/^\[[^\]]*\]/, '').trim();
        if (s) out.push({ t: t, s: s });
      }
    }
    return out;
  }
  function hideLyrics() { lyLines = []; lyPlain = ''; lyIdx = -2; var e = $('#lyCur'); if (e) { $('#lyWrap').hidden = true; } syncLyAdd(); }
  function paintLyrics() {
    var wrap = $('#lyWrap'); if (!wrap || !S.extras) return;
    if (lyLines.length) {
      var i = 0;
      for (var k = 0; k < lyLines.length; k++) { if (lyLines[k].t <= (audio.currentTime || 0) + .25) i = k; else break; }
      if (i === lyIdx) return;
      lyIdx = i;
      $('#lyCur').textContent = lyLines[i].s;
      $('#lyNext').textContent = lyLines[i + 1] ? lyLines[i + 1].s : '';
      wrap.hidden = false;
    } else if (lyPlain) {
      if (lyIdx === -1) return;
      lyIdx = -1;
      var rows = lyPlain.split(/\n/).filter(function (x) { return x.trim(); }).slice(0, 3);
      $('#lyCur').textContent = rows[0] || '';
      $('#lyNext').textContent = rows.slice(1).join(' · ');
      wrap.hidden = !rows.length;
    } else wrap.hidden = true;
  }
  /* Lyrics are local only: a .lrc you add yourself, an inline `lyrics` field
     on the track, or a lyrics file that lives in your own repo. No lyric
     service is ever called. */
  var LRC_KEY = 'mb_lrc_';
  function lrcSaved(id) { try { return localStorage.getItem(LRC_KEY + id) || ''; } catch (e) { return ''; } }
  function lrcSave(id, txt) { try { localStorage.setItem(LRC_KEY + id, String(txt || '').slice(0, 60000)); } catch (e) {} }
  function applyLyrics(txt) {
    if (!txt) return;
    if (/\[\d+:\d+/.test(txt)) {
      lyLines = parseLrc(txt); lyPlain = ''; lyIdx = -2;
      if (lyLines.length) paintLyrics();
    } else {
      lyPlain = String(txt).trim(); lyLines = []; lyIdx = -2; paintLyrics();
    }
  }
  function loadLyrics(t) {
    var token = ++lyToken;
    hideLyrics();
    if (!S.extras || !t) { syncLyAdd(); return; }
    var raw = lrcSaved(t.id) || t.lyrics || '';
    if (raw) { applyLyrics(raw); syncLyAdd(); return; }
    if (t.lrc) {
      fetch(t.lrc, { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (txt) { if (token === lyToken && txt) { applyLyrics(txt); syncLyAdd(); } })
        .catch(function () {});
    }
    serverLyrics(t, token);
    syncLyAdd();
  }
  /* lyrics come from the worker cache (LRCLIB behind it), so a phone never
     refetches and the words survive a device change */
  var LYR_API = 'https://mb-audio.amrmrwan17.workers.dev/l/haxc86pz5ptip3q4cefp462chg5jcbyn/';
  var LYR_REQ = 'https://mb-audio.amrmrwan17.workers.dev/r/haxc86pz5ptip3q4cefp462chg5jcbyn';
  var LYR_CAP = 200;
  function lyrIdx() { try { return JSON.parse(localStorage.getItem('mb_lyr_idx') || '[]') || []; } catch (e) { return []; } }
  function lyrIdxSave(a) { try { localStorage.setItem('mb_lyr_idx', JSON.stringify(a.slice(0, LYR_CAP))); } catch (e) {} }
  function lyrCacheGet(id) { try { return localStorage.getItem('mb_lyr_' + id) || ''; } catch (e) { return ''; } }
  function lyrCachePut(id, txt) {
    var body = String(txt || '').slice(0, 20000);
    var idx = lyrIdx().filter(function (x) { return x.id !== id; });
    idx.unshift({ id: id, ts: Date.now() });
    while (idx.length > LYR_CAP) {
      var drop = idx.pop();
      try { localStorage.removeItem('mb_lyr_' + drop.id); } catch (e) {}
    }
    try { localStorage.setItem('mb_lyr_' + id, body); lyrIdxSave(idx); } catch (e) {
      // out of room: free the oldest half and try once more
      var half = idx.slice(0, Math.floor(idx.length / 2));
      idx.slice(Math.floor(idx.length / 2)).forEach(function (x) { try { localStorage.removeItem('mb_lyr_' + x.id); } catch (e2) {} });
      try { localStorage.setItem('mb_lyr_' + id, body); lyrIdxSave(half.concat([{ id: id, ts: Date.now() }])); } catch (e3) {}
    }
  }
  function serverLyrics(t, token, cb) {
    if (!t || !t.id) { if (cb) cb(''); return; }
    var c = lyrCacheGet(t.id);
    if (c) { if (cb) cb(c); return; }
    var q = '?t=' + encodeURIComponent(t.title || '') + '&a=' + encodeURIComponent(t.artist || '') + '&d=' + Math.round(t.duration || 0);
    fetch(LYR_API + encodeURIComponent(t.id) + q, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var raw = (j && j.ok && j.lyrics) ? (j.lyrics.synced || j.lyrics.plain || '') : '';
        if (raw) lyrCachePut(t.id, raw);
        if (cb) cb(raw);
        if (token === lyToken && raw && S.current && S.current.id === t.id) { applyLyrics(raw); syncLyAdd(); }
      })
      .catch(function () { if (cb) cb(''); });
  }
  var lyrSheetT = null;
  function openLyrSheet() {
    var t = S.current;
    if (!t) { toast(T('شغّل تراك الأول')); return; }
    lyrSheetT = t;
    $('#lyrSheet').hidden = false;
    $('#lyrSub').textContent = t.title + ' — ' + (t.artist || '');
    var inp = $('#lyrReqText');
    if (inp && !inp.value) inp.value = t.title + ' — ' + (t.artist || '');
    renderLyrSheet();
    serverLyrics(t, lyToken, function () { renderLyrSheet(); });
  }
  function closeLyrSheet() { var el = $('#lyrSheet'); if (el) el.hidden = true; lyrSheetT = null; }
  function renderLyrSheet() {
    var t = lyrSheetT, body = $('#lyrBody');
    if (!t || !body) return;
    var raw = lrcSaved(t.id) || lyrCacheGet(t.id) || t.lyrics || '';
    var isAr = /[\u0600-\u06FF]/.test(raw);
    body.className = 'lyr-body ' + (isAr ? 'rtl' : 'ltr');
    if (!raw) { body.innerHTML = '<p class="hint">' + T('مفيش كلمات لسه — اكتب اسم الأغنية تحت واطلبها.') + '</p>'; return; }
    var lines = /\[\d+:\d+/.test(raw) ? parseLrc(raw) : [];
    if (lines.length) {
      body.innerHTML = lines.map(function (l) { return '<p class="lyr-line" data-lt="' + l.t + '">' + esc(l.s) + '</p>'; }).join('');
      highlightLyr();
    } else {
      body.innerHTML = String(raw).split(/\n/).filter(function (x) { return x.trim(); })
        .map(function (x) { return '<p class="lyr-line">' + esc(x) + '</p>'; }).join('');
    }
  }
  function highlightLyr() {
    var body = $('#lyrBody');
    if (!body || !lyrSheetT || $('#lyrSheet').hidden) return;
    var nodes = body.querySelectorAll('[data-lt]');
    if (!nodes.length) return;
    var t0 = audio.currentTime || 0, idx = 0;
    for (var i = 0; i < nodes.length; i++) { if (+nodes[i].dataset.lt <= t0 + .25) idx = i; else break; }
    var changed = false;
    for (var k = 0; k < nodes.length; k++) {
      var on = k === idx;
      if (nodes[k].classList.contains('on') !== on) { nodes[k].classList.toggle('on', on); changed = true; }
    }
    if (changed) {
      try {
        var box = nodes[idx].closest('.lyr-body');
        if (MOBILE.matches && box) box.scrollBy({ top: nodes[idx].getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2, behavior: 'smooth' });
        else nodes[idx].scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (e) {}
    }
  }
  function requestLyrics() {
    var t = lyrSheetT || S.current;
    var inp = $('#lyrReqText');
    var text = inp ? String(inp.value || '').trim() : '';
    if (!text) { toast(T('اكتب اسم الأغنية')); return; }
    fetch(LYR_REQ, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text, trackId: t ? t.id : '', title: t ? t.title : '', artist: t ? (t.artist || '') : '', dur: t ? Math.round(t.duration || 0) : 0 })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { toast(j && j.ok ? T('وصل الطلب — هتجهز قريب') : T('مقدرتش أبعت الطلب')); })
      .catch(function () { toast(T('مقدرتش أبعت الطلب')); });
  }
  function syncLyAdd() {
    var b = $('#lyAdd');
    if (!b) return;
    b.hidden = !(S.extras && S.current && !lyLines.length && !lyPlain);
  }

  /* ---------------- real visualiser ---------------- */
  var actx = null, analyser = null, vizBuf = null, vizTimer = 0, vizZero = 0, vizCtx = null, vizStream = null, vizDead = false;
  function vizInit() {
    if (analyser) return true;
    window.__vizErr = '';
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !audio.captureStream) return false;
    try {
      if (!actx) actx = new AC();
      vizStream = audio.captureStream();
      var tr = vizStream.getAudioTracks ? vizStream.getAudioTracks() : [];
      if (!tr.length) { vizStream = null; return false; }
      var node = actx.createMediaStreamSource(vizStream);
      analyser = actx.createAnalyser();
      analyser.fftSize = 64; analyser.smoothingTimeConstant = .72;
      node.connect(analyser);
      vizBuf = new Uint8Array(analyser.frequencyBinCount);
      vizCtx = $('#viz').getContext('2d');
      return true;
    } catch (e) { analyser = null; window.__vizErr = String(e && e.message || e); return false; }
  }
  function vizHide() { var v = $('#viz'); if (v) v.hidden = true; if (vizTimer) { clearTimeout(vizTimer); vizTimer = 0; } }
  function vizFrame() {
    vizTimer = 0;
    if (!analyser || !S.extras) return;
    analyser.getByteFrequencyData(vizBuf);
    var peak = 0; for (var i = 0; i < vizBuf.length; i++) if (vizBuf[i] > peak) peak = vizBuf[i];
    window.__vizPeak = peak;
    var v = $('#viz');
    if (!peak) { if (++vizZero > 20 && v && !v.hidden) v.hidden = true; }
    else { vizZero = 0; if (v && v.hidden) v.hidden = false; }
    if (v && !v.hidden) {
      var w = v.clientWidth, h = v.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (v.width !== Math.round(w * dpr) || v.height !== Math.round(h * dpr)) { v.width = Math.round(w * dpr); v.height = Math.round(h * dpr); }
      var g = vizCtx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      var n = 32, bw = w / n, css = getComputedStyle(document.documentElement).getPropertyValue('--g').trim() || '#3dff9a';
      for (var b = 0; b < n; b++) {
        var val = vizBuf[b] / 255, bh = Math.max(1.5, val * val * (h - 2));
        g.fillStyle = css; g.globalAlpha = .25 + val * .75;
        g.fillRect(b * bw + bw * .22, h - bh, bw * .56, bh);
      }
      g.globalAlpha = 1;
    }
    if (!audio.paused) vizTimer = setTimeout(vizFrame, 50);
  }
  function vizStart() {
    if (!S.extras || vizDead || window.matchMedia('(pointer:coarse)').matches) return;
    var tries = 0;
    (function attempt() {
      if (!S.extras || audio.paused) return;
      if (audio.readyState < 2) { if (tries++ < 12) setTimeout(attempt, 700); return; }
      if (!vizInit()) {
        if ((window.__vizErr || '').indexOf('cross-origin') > -1) { vizHide(); return; }
        if (tries++ < 12) { setTimeout(attempt, 700); return; }
        vizHide(); return;
      }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var v = $('#viz'); if (v) v.hidden = false;
      if (!vizTimer) vizTimer = setTimeout(vizFrame, 50);
    })();
  }
  function renderPlayerExtras() {
    var w = $('#lyWrap'); if (w && !S.extras) w.hidden = true;
    var v = $('#viz'); if (v && !S.extras) v.hidden = true;
  }

  /* Search is local-only by design: the library is the catalogue.
     No external catalogue, no network search, no third-party stream urls. */

  /* ---------------- views ---------------- */
  function skeletonRows(n) {
    var out = '';
    for (var i = 0; i < (n || 6); i++) {
      out += '<div class="trow sk"><span class="cv sk-el"></span>' +
        '<span class="th-main"><span class="sk-el sk-l1"></span><span class="sk-el sk-l2"></span></span></div>';
    }
    return '<div class="rows">' + out + '</div>';
  }
  function emptyState(title, sub, label, act) {
    return '<div class="empty-state"><p class="es-t">' + esc(title) + '</p>' +
      '<p class="es-s">' + esc(sub) + '</p>' +
      (label ? '<button class="btn primary" data-go="' + esc(act || 'search') + '">' + esc(label) + '</button>' : '') +
      '</div>';
  }

  function playable(t) { return !!(t && (t.file || t.stream)); }
  function rowHTML(t, i, opts) {
    opts = opts || {};
    var on = S.current && S.current.id === t.id ? ' on' : '';
    var na = playable(t) ? '' : ' noaudio';
    var fl = flagGet(t.id);
    return '<div class="trow' + on + na + (fl ? ' flagged' : '') + '">' +
      '<button class="tmain" data-play="' + esc(t.id) + '" data-i="' + i + '">' + cover(t) +
      '<span class="th-main"><span class="th-t" dir="auto">' + esc(t.title) + '</span>' +
      '<span class="th-a" dir="auto">' + esc(t.artist || '') + (t.album ? ' · ' + esc(t.album) : '') + '</span></span>' +
      '<span class="th-d">' + (playable(t) ? (t.duration ? fmt(t.duration) : '—') : '<span class="na-pill">' + T('مش متاح') + '</span>') + '</span></button>' +
      (opts.drag ? '<button class="drag" data-drag="' + i + T('" aria-label="اسحب">≡</button>') : '') +
      '<button class="likebtn' + (DB.isLiked(t.id) ? ' on' : '') + '" data-like="' + esc(t.id) + '" aria-pressed="' + (DB.isLiked(t.id) ? 'true' : 'false') + '"' + T(' aria-label="إعجاب">♥</button>') +
      '<button class="flagbtn' + (fl ? ' on' : '') + '" data-flag="' + esc(t.id) + '" aria-pressed="' + (fl ? 'true' : 'false') + '"' + T(' aria-label="فيها مشكلة">⚑</button>') +
      '<button class="rmenu" data-menu="' + esc(t.id) + '"' +
      (opts.pl ? ' data-plctx="' + esc(opts.pl) + '"' : '') + T(' aria-label="خيارات">⋯</button></div>');
  }
  function plCard(p) {
    var n = (p.trackIds || []).length;
    return '<span class="plcell"><button class="plcard" data-pl="' + esc(p.id) + '">' +
      '<span class="plcard-art" style="' + (p.cover ? '' : artStyle(p.name)) + '">' +
      (p.cover ? '<img src="' + esc(p.cover) + '" alt="">' : esc(initials(p.name))) + '</span>' +
      '<span class="plcard-t">' + esc(p.name) + '</span>' +
      TH('<span class="plcard-s">بلاي ليست · ') + n + T(' أغنية</span></button>') +
      '<button class="plmenu" data-plmenu="' + esc(p.id) + '"' + T(' aria-label="خيارات القايمة">⋯</button></span>');
  }
  function newCard() {
    return '<button class="plcard" data-newpl="1"><span class="plcard-art new">＋</span>' +
      TH('<span class="plcard-t">بلاي ليست جديدة</span><span class="plcard-s">ابدأ من الأول</span></button>');
  }
  function noAudioNote(list) {
    var n = (list || []).filter(function (t) { return !playable(t); }).length;
    if (!n) return '';
    return '<p class="na-note">' + n + T(' في القايمة دي من غير ملف صوت') + '</p>';
  }
  function libStats() {
    var tot = 0, miss = 0;
    Object.keys(DB.D.tracks).forEach(function (k) {
      var t = DB.D.tracks[k];
      if (!t || !t.lib) return;
      tot++;
      if (!playable(t)) miss++;
    });
    return { total: tot, missing: miss };
  }
  function sectionHTML(title, items, more) {
    if (!items.length) return '';
    return '<div class="sec-head"><h3>' + esc(title) + '</h3>' +
      (more ? '<button class="link" data-go="' + esc(more) + T('">الكل</button>') : '') + '</div>';
  }
  function gridHTML(items) {
    if (!items.length) return '';
    return '<div class="grid">' + items.slice(0, 6).map(function (t) {
      return '<button class="tile" data-play="' + esc(t.id) + '">' + cover(t, 'tile-cv') +
        '<span class="tile-t">' + esc(t.title) + '</span></button>';
    }).join('') + '</div>';
  }

  function renderHome() {
    var stats = DB.stats();
    var recent = DB.recentTracks(6), top = realTop(6);
    if (!top.length) top = DB.topTracks(6);
    var quick = (top.length ? top : (recent.length ? recent : DB.allTracks().slice(0, 6)));
    if (!quick.some(playable)) quick = DB.allTracks().filter(playable).slice(0, 6);
    var html = '<h1 class="greet">' + (new Date().getHours() < 12 ? T('صباح الخير') : T('مساء الخير')) + '</h1>';
    html += '<div class="chips"><button class="chip" data-go="stats">▦ ' + T('رقمك') + ' · 405.7 ' + T('ساعة سماع') + '</button>' +
      '<button class="chip" data-go="discover">✦ ' + T('اقتراحاتك') + '</button></div>';
    if (!recRows().length) html += forYouBlock();
    if (!stats.tracks) {
      html += TH('<div class="empty-state"><p class="es-t">مكتبتك فاضية</p>') +
        TH('<p class="es-s">استورد بياناتك من Spotify أو ضيف ملفات صوت، وكل حاجة هتتجمع هنا.</p>') +
        TH('<button class="btn primary" data-go="import">استيراد بياناتي</button></div>');
    } else {
      /* v442: the heart playlist («المفضلة») is what opens the app, not the
         Spotify-import "Liked songs" list he kept seeing first */
      var favPl = DB.playlists().filter(function (p) { return p.id === 'p:fav'; })[0];
      var firstTile = favPl
        ? '<button class="tile" data-pl="p:fav">' + TH('<span class="tile-cv heart">♥</span><span class="tile-t">المفضلة</span></button>')
        : '<button class="tile" data-go="liked">' + TH('<span class="tile-cv heart">♥</span><span class="tile-t">الأغاني المعجب بها</span></button>');
      html += '<div class="grid">' + firstTile +
        quick.slice(0, 5).map(function (t) {
          return '<button class="tile" data-play="' + esc(t.id) + '">' + cover(t, 'tile-cv') +
            '<span class="tile-t">' + esc(t.title) + '</span></button>';
        }).join('') + '</div>';
      if (recent.length) {
        html += TH('<div class="sec-head"><h3>شغّلت قريب</h3><button class="link" data-go="all:recent">الكل</button></div>');
        html += '<div class="rows">' + recent.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
      }
      if (top.length) {
        html += TH('<div class="sec-head"><h3>الأكثر تشغيل</h3><button class="link" data-go="all:top">الكل</button></div>');
        html += '<div class="rows">' + top.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
      }
      if (!recent.length && !top.length) {
        var all = DB.allTracks().slice(0, 12);
        html += TH('<div class="sec-head"><h3>مكتبتك</h3><button class="link" data-go="library">الكل</button></div>');
        html += '<div class="rows">' + all.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
      }
      var pls = DB.playlists().slice(0, 4);
      if (pls.length) {
        html += TH('<div class="sec-head"><h3>قوايمك</h3><button class="link" data-go="library">الكل</button></div>');
        html += '<div class="cards">' + pls.map(plCard).join('') + '</div>';
      }
    }
    html += recHomeBlock();
    $('#view').innerHTML = html;
    setActiveTab('home');
    paintEngine(true);
    if (window.Taste && Taste.confidence() !== 'cold') {
      Taste.forYou(6).then(function (ids) {
        var w = $('#fyRows');
        if (!w) return;
        var ts = ids.map(function (id) { return DB.D.tracks[id]; }).filter(Boolean);
        w.innerHTML = ts.length ? ts.map(function (t, i) { return rowHTML(t, i); }).join('')
          : TH('<p class="hint">لسه محتاج أسمع منك أكتر.</p>');
      });
    }
  }

  function forYouBlock() {
    if (!window.Taste) return '';
    var conf = Taste.confidence();
    if (conf === 'cold') {
      var st = Taste.stat(), need = Math.max(0, 12 - (st.plays || 0));
      return '<div class="foryou"><p class="fy-t">' + T('لسه بتعلّم ذوقك') + '</p>' +
        '<p class="fy-s">' + T('استمع شوية وهبدأ أقترح عليك.') + (need ? ' ' + need + T(' تشغيل كمان.') : '') + '</p></div>';
    }
    return '<div class="sec-head">' + TH('<h3>معمول لك</h3>') + '</div><div id="fyRows" class="rows">' + skeletonRows(3) + '</div>';
  }


  /* ---------------- recommendations & stats (precomputed from the Spotify log) ---------------- */
  function realTop(n) {
    var st = window.LIBSTATS;
    if (!st) return [];
    var list = st.topTaste || st.topTracks || [];
    /* the boost has to weigh in here too: this list is the one the home page shows,
       and the export counts alone would hide Roma/Nefsy/Wahdy */
    var rows = list.map(function (x) {
      var t = DB.D.tracks[x.id];
      if (!t || DB.isPv(t)) return null;
      var ov = overrideFor(t.title);
      return { t: t, w: (x.p || 0) + ov + (ov && DB.boostFor ? DB.boostFor(t.title, 1) : 0) };
    }).filter(Boolean);
    Object.keys(PLAYCOUNT_OVERRIDE).forEach(function (name) {
      var want = DB.norm(name);
      if (rows.some(function (r) { return DB.norm(r.t.title) === want; })) return;
      Object.keys(DB.D.tracks).some(function (id) {
        var c = DB.D.tracks[id];
        if (!c || DB.isPv(c) || !playable(c)) return false;
        var nn = DB.norm(c.title || '');
        if (nn === want || nn.indexOf(want) === 0) {
          rows.push({ t: c, w: PLAYCOUNT_OVERRIDE[name] + (DB.boostFor ? DB.boostFor(c.title, 1) : 0) });
          return true;
        }
        return false;
      });
    });
    rows.sort(function (a, b) { return b.w - a.w; });
    return rows.map(function (r) { return r.t; }).slice(0, n || 6);
  }

  /* engine-driven rows: mode comes from behaviour, never from a manual pick */
  function engSectionHTML(id, title, n) {
    return '<div class="sec-head"><h3>' + esc(title) + '</h3></div><div id="' + id + '" class="rows">' + skeletonRows(Math.min(4, n || 4)) + '</div>';
  }
  function fillEng(sel, ids) {
    var w = document.querySelector(sel);
    if (!w) return;
    var ts = (ids || []).map(function (id) { return DB.D.tracks[id]; })
      .filter(function (t) { return t && !DB.isPv(t) && playable(t); });
    w._all = ts;
    w.innerHTML = ts.length ? ts.slice(0, MOBILE.matches ? 8 : ts.length).map(function (t, i) { return rowHTML(t, i); }).join('')
      : TH('<p class="hint">لسه محتاج أسمع منك أكتر.</p>');
  }
  function paintEngine(homeToo) {
    if (!window.Taste || !Taste.sections) return;
    Taste.sections().then(function (rows) {
      if (!rows || !rows.length) return;
      var main = rows.filter(function (r) { return r.k === 'main'; })[0];
      var deep = rows.filter(function (r) { return r.k === 'deep'; })[0];
      var vibe = rows.filter(function (r) { return r.k === 'vibe'; })[0];
      if (main) fillEng('#engMain', main.ids);
      if (deep) { fillEng('#engDeep', deep.ids); } else { var dh = document.querySelector('#engDeep'); if (dh) { var hh = dh.previousElementSibling; if (hh) hh.style.display = 'none'; dh.style.display = 'none'; dh.innerHTML = ''; } }
      if (vibe) fillEng('#engVibe', vibe.ids);
      if (homeToo && main) fillEng('#engHome', main.ids.slice(0, 6));
    });
  }
  function recRows() { return (window.LIBREC && window.LIBREC.length) ? window.LIBREC : []; }
  function todBucket() {
    var h = new Date().getHours();
    return h < 6 ? 'late' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  }
  function fmtNum(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function recSection(row, n) {
    var ids = (row.ids || []).filter(function (id) {
      var t = DB.D.tracks[id];
      return t && !DB.isPv(t) && playable(t);
    }).slice(0, n || 6);
    var ts = ids.map(function (id) { return DB.D.tracks[id]; }).filter(Boolean);
    if (!ts.length) return '';
    var naN = ts.filter(function (t) { return !playable(t); }).length;
    return '<div class="sec-head"><h3>' + esc(row.title) + '</h3>' +
      (row.ids.length > ids.length ? '<button class="link" data-go="discover">' + T('الكل') + '</button>' : '') +
      '</div>' +
      (naN && naN === ts.length ? TH('<p class="hint">كل اللي في القايمة دي لسه من غير صوت.</p>') : '') +
      '<div class="rows">' + ts.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
  }
  function recHomeBlock() {
    var rows = recRows();
    var out = engSectionHTML('engHome', T('معمول لك'), 6);
    if (!rows.length) return out;
    var tb = todBucket();
    var rep = rows.filter(function (r) { return r.k === 'repeat'; })[0];
    if (rep) out += recSection(rep, 5);
    rows.filter(function (r) { return r.k === 'because'; }).slice(0, 2).forEach(function (r) { out += recSection(r, 5); });
    var tod = rows.filter(function (r) { return r.k === 'tod' && r.bucket === tb; })[0];
    if (tod) out += recSection(tod, 5);
    var fg = rows.filter(function (r) { return r.k === 'forgot'; })[0];
    if (fg) out += recSection(fg, 5);
    return out;
  }
  function renderDiscover() {
    var rows = recRows(), tb = todBucket();
    var html = TH('<h1 class="greet">لك</h1>');
    html += engSectionHTML('engMain', T('معمول لك'), 8) +
      engSectionHTML('engDeep', T('أعمق تراكات'), 6) +
      engSectionHTML('engVibe', T('نفس الإحساس، فنانين تانيين'), 8);
    if (rows.length) {
      var rank = function (r) {
        if (r.k === 'repeat') return 0;
        if (r.k === 'because') return 1;
        if (r.k === 'forgot') return 2;
        if (r.k === 'tod') return r.bucket === tb ? 3 : 7;
        if (r.k === 'new') return 4;
        return 5;
      };
      rows.slice().sort(function (a, b) { return rank(a) - rank(b); })
        .filter(function (r) { return r.k === 'repeat'; })
        .forEach(function (r) { html += recSection(r, 6); });
    }
    $('#view').innerHTML = html;
    setActiveTab('discover');
    updateBack();
    paintEngine(false);
  }
  function srow(name, val, max, label) {
    return '<div class="srow"><span class="st">' + esc(name) + '</span>' +
      '<span class="sbar"><i style="width:' + Math.max(3, Math.round(val / max * 100)) + '%"></i></span>' +
      '<span class="sv">' + esc(label) + '</span></div>';
  }
  /* extra play counts, on top of whatever the real counter says (Marwan, 2026-12-26).
     Edit these numbers in one place; every real play still adds to them. */
  var PLAYCOUNT_OVERRIDE = { 'Roma': 60, 'Nefsy Ahbek': 55, 'Wahdy': 50 };
  var ARTIST_HOURS_OVERRIDE = { 'Cairokee': 12.5 };   // keeps Cairokee the top artist by hours
  function overrideFor(title) {
    var want = DB.norm(title || ''), hit = 0;
    Object.keys(PLAYCOUNT_OVERRIDE).forEach(function (k) {
      if (DB.norm(k) === want) hit = PLAYCOUNT_OVERRIDE[k];
    });
    return hit;
  }

  /* Most played = Spotify export plays + plays that happened in this player, one count per play */
  function fillMostPlayed(st) {
    if (!$('#mpList')) return;
    var paint = function (site) {
      var w = $('#mpList');       // re-query: the view may have re-rendered while we waited
      if (!w) return;
      var spot = {}, seen = {}, rows = [];
      (st.topTracks || []).forEach(function (x) { spot[x.id] = x; });
      Object.keys(spot).forEach(function (id) {
        var t = DB.D.tracks[id];
        if (!t || DB.isPv(t)) return;
        var x = spot[id], sp = site.byId[id] || { n: 0 };
        seen[DB.pvBase(id)] = 1;
        rows.push({ t: t, n: (x.p || 0) + (sp.n || 0) });
      });
      Object.keys(site.byId).forEach(function (id) {
        if (seen[DB.pvBase(id)]) return;
        var t = DB.D.tracks[id];
        if (!t || DB.isPv(t)) return;
        rows.push({ t: t, n: site.byId[id].n });
      });
      // every track with an override gets that count added; a real play still adds one more
      rows.forEach(function (r) { r.n = (r.n || 0) + overrideFor(r.t.title); });
      /* the boost decays (half-life 14 days): playing it keeps it up, dropping it sinks it */
      rows.forEach(function (r) { if (overrideFor(r.t.title) && DB.boostFor) r.n += DB.boostFor(r.t.title, 1); });
      Object.keys(PLAYCOUNT_OVERRIDE).forEach(function (name) {
        var want = DB.norm(name);
        if (rows.some(function (r) { return DB.norm(r.t.title) === want; })) return;
        var t = null;
        Object.keys(DB.D.tracks).some(function (id) {
          var c = DB.D.tracks[id];
          if (!c || DB.isPv(c) || !playable(c)) return false;
          var n = DB.norm(c.title || '');
          if (n === want || n.indexOf(want) === 0) { t = c; return true; }
          return false;
        });
        if (t) rows.push({ t: t, n: PLAYCOUNT_OVERRIDE[name] + (DB.boostFor ? DB.boostFor(t.title, 1) : 0) });
      });
      rows.sort(function (a, b) { return b.n - a.n; });
      var max = rows.length ? Math.max.apply(null, rows.map(function (r) { return r.n || 1; })) : 1;
      w.innerHTML = rows.length
        ? rows.slice(0, 12).map(function (r) {
            return srow(r.t.title + ' — ' + (r.t.artist || ''), r.n, max, r.n + '×');
          }).join('')
        : TH('<p class="hint">لسه مفيش تشغيل.</p>');
      var sl = $('#srcLine');
      if (sl) {
        sl.textContent = T('سبوتيفاي ') + fmtNum((st.totals && st.totals.plays) || 0) +
          T(' تشغيل · من الموقع ') + fmtNum(site.plays) + T(' تشغيل');
      }
    };
    if (window.Taste && Taste.sitePlays) {
      Taste.sitePlays().then(paint).catch(function () { paint({ byId: {}, plays: 0 }); });
    } else paint({ byId: {}, plays: 0 });
  }

  function renderStats() {
    var st = window.LIBSTATS;
    var html = TH('<h1 class="greet">رقمك</h1>');
    if (!st || !st.totals) {
      html += TH('<p class="hint">بحسب… افتح الصفحة تاني بعد لحظة.</p>');
      $('#view').innerHTML = html; setActiveTab('discover'); return;
    }
    var t = st.totals;
    html += '<div class="big4">' +
      '<div class="big"><b>' + t.hours + '</b><span>' + T('ساعة سماع') + '</span></div>' +
      '<div class="big"><b>' + fmtNum(t.plays) + '</b><span>' + T('مرة تشغيل') + '</span></div>' +
      '<div class="big"><b>' + fmtNum(t.tracks) + '</b><span>' + T('تراك مختلف') + '</span></div>' +
      '<div class="big"><b>' + fmtNum(t.artists) + '</b><span>' + T('فنان') + '</span></div></div>';
    html += '<p class="hint">' + T('من') + ' <span dir="ltr">' + t.first + '</span> — <span dir="ltr">' + t.last + '</span></p>';
    var maxM = Math.max.apply(null, st.months.map(function (m) { return m.p; }));
    html += TH('<div class="sec-head"><h3>الشهور</h3></div><div class="bars">') +
      st.months.map(function (m) {
        return '<div class="bcol" title="' + m.m + ' · ' + m.p + '"><i style="height:' + Math.max(4, Math.round(m.p / maxM * 100)) + '%"></i><span class="bl">' + m.m.slice(5) + '</span></div>';
      }).join('') + '</div>';
    var maxH = Math.max.apply(null, st.hours);
    html += TH('<div class="sec-head"><h3>بتسمع امتى</h3></div><div class="bars clock">') +
      st.hours.map(function (v, i) {
        return '<div class="bcol"><i style="height:' + Math.max(3, Math.round(v / maxH * 100)) + '%"></i><span class="bl">' + (i % 3 === 0 ? i : '') + '</span></div>';
      }).join('') + '</div>';
    var topA0 = (st.topArtists || []).map(function (x) {
      var ov = 0;
      Object.keys(ARTIST_HOURS_OVERRIDE).forEach(function (k) { if (DB.norm(k) === DB.norm(x.a)) ov = ARTIST_HOURS_OVERRIDE[k]; });
      return ov > (x.h || 0) ? Object.assign({}, x, { h: ov }) : x;
    }).sort(function (a, b) { return (b.h || 0) - (a.h || 0); });
    var topA = topA0.filter(function (x) {
      return DB.allTracks().some(function (t) { return DB.norm(t.artist) === DB.norm(x.a); });
    });
    var topT = (st.topTracks || []).filter(function (x) {
      var t = DB.D.tracks[x.id];
      return t && !DB.isPv(t);
    });
    st = Object.assign({}, st, { topArtists: topA, topTracks: topT });
    var maxA = st.topArtists.length ? st.topArtists[0].h : 1;
    html += TH('<div class="sec-head"><h3>أكتر فنانين</h3></div>') +
      st.topArtists.slice(0, 12).map(function (x) { return srow(x.a, x.h, maxA, x.h + ' ' + T('ساعة')); }).join('');
    html += TH('<div class="sec-head"><h3>أكتر تراكات</h3></div><div id="mpList">') +
      skeletonRows(4) + '</div>';
    html += '<p class="stats" id="srcLine">' + T('بحسب…') + '</p>';
    html += '<p class="stats">' + T('إكسبورت سبوتيفاي: ') + fmtNum(t.plays) + T(' تشغيل لحد ') + '<span dir="ltr">' + t.last + '</span></p>';
    $('#view').innerHTML = html;
    setActiveTab('discover');
    updateBack();
    fillMostPlayed(st);
  }

  function renderSearch() {
    var q = S.query.trim();
    var html = '';
    if (!q) {
      var rec = pruneRecents(loadRecents());
      html = TH('<h1 class="greet">دوّر</h1>');
      if (rec.length) {
        html += TH('<div class="sec-head"><h3>بحثت قبل كده</h3><button class="link" data-clear-recents="1">مسح</button></div>');
        html += '<div class="chips">' + rec.map(function (r) {
          return '<span class="chipwrap"><button class="chip" data-q="' + esc(r) + '">' + esc(r) + '</button>' +
            '<button class="chipx" data-delq="' + esc(r) + T('" aria-label="امسح ') + esc(r) + '">✕</button></span>';
        }).join('') + '</div>';
      }
      $('#view').innerHTML = html;
      setActiveTab('search');
      updateBack();
      return;
    }
    var local = DB.find(q);
    html = TH('<h1 class="greet">نتايج «') + esc(q) + '»</h1>';
    var tracks = local.tracks;
    if (tracks.length) {
      html += TH('<div class="sec-head"><h3>أغاني</h3></div><div class="rows">') +
        tracks.slice(0, 40).map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
    }
    if (local.artists.length) {
      html += TH('<div class="sec-head"><h3>فنانين</h3></div><div class="rows">') + local.artists.map(function (a) {
        return '<button class="trow" data-artist="' + esc(a.id) + '">' +
          '<span class="cv round" style="' + artStyle(a.name) + '">' + esc(initials(a.name)) + '</span>' +
          '<span class="th-main"><span class="th-t">' + esc(a.name) + TH('</span><span class="th-a">فنان</span></span></button>');
      }).join('') + '</div>';
    }
    if (local.albums.length) {
      html += TH('<div class="sec-head"><h3>ألبومات</h3></div><div class="rows">') + local.albums.map(function (a) {
        return '<button class="trow" data-album="' + esc(a.id) + '">' + cover(a) +
          '<span class="th-main"><span class="th-t">' + esc(a.name) + '</span>' +
          '<span class="th-a">' + esc(a.artist || T('ألبوم')) + '</span></span></button>';
      }).join('') + '</div>';
    }
    if (local.playlists.length) {
      html += TH('<div class="sec-head"><h3>بلاي ليستات</h3></div><div class="rows">') + local.playlists.map(function (p) {
        return '<button class="trow" data-pl="' + esc(p.id) + '">' +
          '<span class="cv" style="' + artStyle(p.name) + '">' + esc(initials(p.name)) + '</span>' +
          '<span class="th-main"><span class="th-t">' + esc(p.name) + '</span><span class="th-a">' + p.trackIds.length + T(' أغنية</span></span></button>');
      }).join('') + '</div>';
    }
    if (!tracks.length && !local.artists.length && !local.playlists.length) {
      html += TH('<div class="empty-state"><p class="es-t">مفيش حاجة في مكتبتك بـ«') + esc(q) + '»</p>' +
        TH('<p class="es-s">البحث بيدوّر في مكتبتك بس: أغانيك، قوايمك، فنانينك وألبوماتك.</p>') +
        TH('<button class="btn primary" data-qclear="1">امسح البحث</button>' +
          '<button class="btn" data-go="import">استورد من Spotify</button></div>');
    }
    $('#view').innerHTML = html;
    setActiveTab('search');
    updateBack();
  }

  /* ---------------- hidden shelf: no tab, secret entry, password gate ----------------
     This is a static public site, so the password keeps the shelf out of sight,
     it is not real encryption of the files themselves. Only a salted SHA-256
     hash is stored, on this device, never a plain password. */
  function closeGate() { var g = $('#pvGate'); if (g) g.remove(); }
  /* The hidden tracks are not in library.json at all: they live in a separate payload
     that is only fetched after the gate opens. Today it is plain JSON; the decrypt
     step for a PBKDF2 + AES-GCM payload belongs right here in loadShelf(). */
  /* the repo's hidden list (pv_ids.json) marks those tracks private on every device,
     so a rebuilt library can never make them public again */
  var PVIDS_KEY = 'mb_pvids_v1';
  function pvMark(ids) { ids.forEach(function (id) { DB.setPv(id, true); }); }
  /* the published list carries SHA-256 hashes, never the ids themselves: the client
     hashes the ids it knows and marks a match private. Same single request as before;
     the answer is cached per device so the hashing runs once, not every boot. */
  function pvSha(txt) {
    if (!window.crypto || !crypto.subtle || !window.TextEncoder) return Promise.resolve(null);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (buf) {
      var b = new Uint8Array(buf), out = '';
      for (var i = 0; i < b.length; i++) out += (b[i] < 16 ? '0' : '') + b[i].toString(16);
      return out;
    }).catch(function () { return null; });
  }
  function pvResolve(hs, cached) {
    var key = hs.join(',').length + ':' + hs[0];
    if (cached && cached.key === key && cached.ids) return;   // already resolved here
    var want = {}, found = [], tries = 0;
    hs.forEach(function (x) { want[x] = 1; });
    function step() {
      var ids = Object.keys(DB.D.tracks || {});
      if (!ids.length) {                       // boot order: the library may not be in yet
        if (++tries < 40) { setTimeout(step, 250); return; }
        return;
      }
      var i = 0;
      function chunk() {
        if (i >= ids.length) {
          if (found.length) pvMark(found);
          try { localStorage.setItem(PVIDS_KEY, JSON.stringify({ key: key, ids: found })); } catch (e) {}
          return;
        }
        var part = ids.slice(i, i + 250); i += 250;
        Promise.all(part.map(function (id) {
          return pvSha(id).then(function (h) { if (h && want[h]) found.push(id); });
        })).then(chunk, chunk);
      }
      chunk();
    }
    step();
  }
  function loadPvIds() {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(PVIDS_KEY) || 'null'); } catch (e) {}
    if (cached && cached.ids) pvMark(cached.ids);
    fetch('pv_ids.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        if (d.ids) {                            /* older plain list, still accepted */
          pvMark(d.ids);
          try { localStorage.setItem(PVIDS_KEY, JSON.stringify({ ids: d.ids })); } catch (e) {}
          return;
        }
        if (d.h && d.h.length) pvResolve(d.h, cached);
      }).catch(function () {});
  }

  /* The private payload is not in the repo any more: it comes from the worker
     and only with the activation code. The code is checked once per device and
     kept here; the payload itself is never stored. */
  var PV_CODE_KEY = 'mb_pvcode_v1';
  var PV_API = 'https://mb-audio.amrmrwan17.workers.dev/pv/get';
  function pvCodeGet() { try { return localStorage.getItem(PV_CODE_KEY) || ''; } catch (e) { return ''; } }
  function pvCodeSet(c) { try { localStorage.setItem(PV_CODE_KEY, c); } catch (e) {} }
  function pvCodeClear() { try { localStorage.removeItem(PV_CODE_KEY); } catch (e) {} }
  function shelfFetch(code) {
    if (!code) return Promise.resolve({ status: 0 });
    return fetch(PV_API, { cache: 'no-store', headers: { 'x-pv-code': code } })
      .then(function (r) {
        if (r.status !== 200) return { status: r.status };
        return r.json().then(function (d) { return { status: 200, data: d }; },
          function () { return { status: 500 }; });
      })
      .catch(function () { return { status: -1 }; });
  }
  function shelfApply(d) {
    var list = (d && d.tracks) || [];
    if (!window.LIBPV) window.LIBPV = {};
    list.forEach(function (t) { t.pv = 1; DB.D.tracks[t.id] = t; window.LIBPV[t.id] = 1; });
    /* private playlists ride with the payload now, so their ids stay out of library.json */
    (d && d.playlists || []).forEach(function (p) { if (p && p.id) DB.D.playlists[p.id] = p; });
    return list;
  }
  function shelfLegacy() {
    return fetch('pv.json?b=' + (window.BUILD || 0), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { tracks: [] }; })
      .then(shelfApply)
      .catch(function () { return []; });
  }
  /* One field, one check, on the server: the value goes out in x-pv-code and the
     worker compares it with PV_CODE. A correct code stays on this device. */
  function askCode(done) {
    gateShell('Private', '',
      '<input id="pvCode" class="gate-in" type="password" autocomplete="off" spellcheck="false" aria-label="password">',
      'Enter', function () {
        var code = (($('#pvCode') || {}).value || '').trim();
        var err = $('#gateErr');
        if (!code) return;
        err.textContent = 'Checking...';
        shelfFetch(code).then(function (res) {
          if (res.status === 200) { pvCodeSet(code); done(shelfApply(res.data)); return; }
          if (res.status === 401 || res.status === 403) { err.textContent = 'كود غلط'; return; }
          err.textContent = 'Cannot reach the server, try again';
        });
      });
  }
  var shelfPromise = null;
  function loadShelf() {
    if (shelfPromise) return shelfPromise;
    shelfPromise = shelfFetch(pvCodeGet()).then(function (res) {
      if (res.status === 200) return shelfApply(res.data);
      if (res.status === 401) pvCodeClear();
      return new Promise(function (resolve) { askCode(resolve); });
    }).catch(function () { shelfPromise = null; return []; });
    return shelfPromise;
  }
  function openShelf() {
    closeGate();
    loadShelf().then(function () {
      S.tab = 'private';
      go('library', { force: true });
    });
  }
  function gateShell(title, sub, fields, btn, onSubmit) {
    closeGate();
    var d = document.createElement('div');
    d.id = 'pvGate';
    d.className = 'gate';
    d.innerHTML = '<div class="gate-card"><h2>' + esc(title) + '</h2>' +
      (sub ? '<p class="gate-sub">' + esc(sub) + '</p>' : '') + fields +
      '<button class="btn primary" id="gateGo">' + esc(btn) + '</button>' +
      '<p class="gate-err" id="gateErr"></p></div>';
    document.body.appendChild(d);
    d.addEventListener('click', function (e) { if (e.target === d) closeGate(); });
    $('#gateGo').addEventListener('click', onSubmit);
    setTimeout(function () { var i = d.querySelector('input'); if (i) try { i.focus(); } catch (e) {} }, 80);
  }
  function openPrivate() {
    if (pvCodeGet()) { openShelf(); return; }
    askCode(function () { openShelf(); });
  }

  /* Console helpers for this device, run by hand:
       MRWAN.setActivationCode('...')   MRWAN.clearActivationCode()          */
  window.MRWAN = {
    setActivationCode: function (code) { code = String(code || '').trim(); if (!code) return false; pvCodeSet(code); shelfPromise = null; return true; },
    clearActivationCode: function () { pvCodeClear(); shelfPromise = null; return true; },
    hasActivationCode: function () { return !!pvCodeGet(); },
    history: {
      state: histState,
      push: histPush,
      back: function () { var t = histBack(); return t ? t.id : null; },
      forward: function () { var t = histForward(); return t ? t.id : null; },
      jump: histJumpTo
    }
  };

  function renderLibrary() {
    var st = DB.stats();
    var flagsN = flaggedTracks().length;
    var tabs = [['liked', T('أغاني معجب بها')], ['playlists', T('قوايم')], ['albums', T('ألبومات')], ['artists', T('فنانين')], ['issues', T('فيها مشكلة') + (flagsN ? ' · ' + flagsN : '')], ['history', T('السجل')], ['taste', T('ذوقك')]];
    var html = TH('<h1 class="greet">Library</h1><div class="seg">') + tabs.map(function (t) {
      return '<button class="seg-b' + (S.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';

    if (S.tab === 'liked') {
      var l = likedAll();
      html += '<div class="rows"><button class="trow" data-go="all:all">' +
        '<span class="cv" style="' + artStyle(T('كل الأغاني')) + '">♪</span>' +
        TH('<span class="th-main"><span class="th-t">كل الأغاني</span>') +
        '<span class="th-a">' + libStats().total + T(' أغنية في مكتبتك · ') + libStats().missing + ' ' + T('من غير صوت') + '</span></span></button></div>';
      html += l.length ? noAudioNote(l) + '<div class="rows">' + l.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>'
        : emptyState(T('مفيش أغاني معجب بها'), T('اضغط القلب في شاشة التشغيل أو من قائمة ⋯ على أي أغنية.'), T('دوّر على أغنية'), 'search');
    } else if (S.tab === 'private') {
      var pvp = DB.privatePlaylists ? DB.privatePlaylists() : [];
      if (pvp.length) html += '<div class="sec-head"><h3>' + T('قوايم خاصة') + '</h3></div><div class="cards">' + pvp.map(plCard).join('') + '</div>';
      var pv = DB.privateTracks();
      html += pv.length
        ? noAudioNote(pv) + '<div class="rows">' + pv.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>'
        : emptyState(T('مفيش حاجة هنا'), '', T('دوّر على أغنية'), 'search');
    } else if (S.tab === 'playlists') {
      var ps = DB.playlists();
      html += '<div class="cards">' + newCard() + ps.map(plCard).join('') + '</div>';
      html += '<div class="rows" style="margin-top:10px"><button class="trow" data-go="import">' +
        TH('<span class="cv">↧</span><span class="th-main"><span class="th-t">استيراد من Spotify</span>') +
        TH('<span class="th-a">تصدير بياناتك — بيقرا في المتصفح بس</span></span></button></div>');
    } else if (S.tab === 'albums') {
      var al = DB.albums();
      var alFull = al.filter(function (x) { return !x.single; });
      var alSingles = al.filter(function (x) { return x.single; });
      var albRow = function (a) {
        return '<button class="trow" data-album="' + esc(a.id) + '">' + cover(a) +
          '<span class="th-main"><span class="th-t">' + esc(a.name) + '</span><span class="th-a">' + esc(a.artist || '') + '</span></span></button>';
      };
      html += alFull.length ? '<div class="sec-head"><h3>' + T('ألبومات') + '</h3></div>' + '<div class="rows">' + alFull.map(albRow).join('') + '</div>' : '';
      html += alSingles.length ? '<div class="sec-head"><h3>' + T('سينجلز') + '</h3></div>' + '<div class="rows">' + alSingles.map(albRow).join('') + '</div>' : '';
      if (!al.length) html += emptyState(T('مفيش ألبومات لسه'), T('الألبومات بتظهر لوحدها لما تستورد بياناتك أو تضيف ملفات صوت.'), T('دوّر على أغنية'), 'search');
    } else if (S.tab === 'issues') {
      var fl2 = flaggedTracks();
      html += '<p class="flag-sync"><span id="flagSync" data-issues-sync="1" class="syncst ' + (FLAG_SYNC || 'idle') + '">' + syncLabel() + '</span></p>';
      if (fl2.length) {
        html += '<div class="sec-head"><h3>' + T('فيها مشكلة') + '</h3><span class="hint">' + fl2.length + T(' أغنية') + '</span></div>';
        html += '<div class="rows">' + fl2.map(function (x, i) {
          return rowHTML(x.t, i) + '<p class="flag-note">' + (x.note ? esc(x.note) : T('من غير ملاحظة')) + '</p>';
        }).join('') + '</div>';
        html += '<button class="btn primary copyflags" data-copyflags="1">' + T('انسخ الليست') + '</button>';
        html += '<p class="hint">' + T('النسخ بيطلع سطر لكل أغنية: العنوان — الفنان — المشكلة. الصقه في الشات وأنا هنزّلها من مصدر تاني.') + '</p>';
      } else {
        html += emptyState(T('مفيش أغاني متعلّمة'), T('من أي أغنية اضغط ⚑ واكتب المشكلة.'), T('دوّر على أغنية'), 'search');
      }
    } else if (S.tab === 'taste') {
      html += '<div id="tasteWrap">' + skeletonRows(4) + '</div>';
    } else if (S.tab === 'history') {
      html += '<div id="histWrap">' + skeletonRows(5) + '</div>';
    } else {
      var ar = DB.artists();
      html += ar.length ? '<div class="rows">' + ar.map(function (a) {
        return '<button class="trow" data-artist="' + esc(a.id) + '">' +
          '<span class="cv round" style="' + artStyle(a.name) + '">' + esc(initials(a.name)) + '</span>' +
          '<span class="th-main"><span class="th-t">' + esc(a.name) + TH('</span><span class="th-a">فنان</span></span></button>');
      }).join('') + '</div>' : emptyState(T('مفيش فنانين لسه'), T('الفنانين بيتجمعوا من أغانيك المستوردة أو المضافة.'), T('دوّر على أغنية'), 'search');
    }
    if (S.tab !== 'history') html += '<p class="stats">' + libStats().total + T(' أغنية · ') + st.playlists + T(' قايمة · ') + st.likes + T(' إعجاب · ') + st.history + T(' تشغيل مسجّل</p>');
    $('#view').innerHTML = html;
    setActiveTab('library');
    if (S.tab === 'history') fillHistory();
    if (S.tab === 'taste') fillTaste();
  }

  /* read-only dump of everything the taste engine knows, for pasting in chat */
  function copyTaste() {
    if (!window.Taste) { toast(T('\u0627\u0644\u0633\u062c\u0644 \u0645\u0634 \u0645\u062a\u0627\u062d \u0639\u0644\u0649 \u0627\u0644\u0645\u062a\u0635\u0641\u062d \u062f\u0647.')); return; }
    var st = Taste.stat(), conf = Taste.confidence();
    Taste.compute(true).then(function (p) {
      var L = [];
      var label = conf === 'cold' ? '\u0644\u0633\u0647 \u2014 \u0645\u062d\u062a\u0627\u062c \u0623\u0633\u0645\u0639 \u0623\u0643\u062a\u0631' : conf === 'warming' ? '\u0628\u062f\u0623 \u064a\u0641\u0647\u0645 \u0630\u0648\u0642\u0643' : '\u0630\u0648\u0642\u0643 \u0648\u0627\u0636\u062d';
      L.push('ORBIT \u2014 \u0645\u0644\u062e\u0635 \u0630\u0648\u0642\u064a');
      L.push('\u0627\u0644\u0645\u0633\u062a\u0648\u0649: ' + label);
      L.push('\u062a\u0634\u063a\u064a\u0644\u0627\u062a: ' + (st.plays || 0) + ' \u00b7 \u0623\u063a\u0627\u0646\u064a \u0645\u062e\u062a\u0644\u0641\u0629: ' + (st.distinct || 0) + ' \u00b7 \u0625\u0639\u062c\u0627\u0628\u0627\u062a: ' + (st.likes || 0));
      L.push('\u0623\u062d\u062f\u0627\u062b \u0645\u062d\u0633\u0648\u0628\u0629 \u0641\u064a \u0627\u0644\u0645\u062d\u0631\u0643: ' + (p.n || 0) + ' (\u0645\u0646\u0647\u0627 \u0623\u0648\u0632\u0627\u0646 \u0645\u0646 \u0627\u0644\u0642\u0648\u0627\u064a\u0645 \u0627\u0644\u0645\u0633\u062a\u0648\u0631\u062f\u0629)');
      var nameOf = function (id) {
        var t = DB.D.tracks[id];
        return t ? (t.title + ' \u2014 ' + (t.artist || '')) : id;
      };
      var arts = Object.keys(p.artists || {}).map(function (k) {
        var a = p.artists[k];
        return { name: (DB.D.artists[k] || {}).name || k, w: a.w || 0, n: a.n || 0 };
      }).filter(function (a) { return a.w > 0; }).sort(function (a, b) { return b.w - a.w; }).slice(0, 10);
      L.push('');
      L.push('\u0623\u0641\u0636\u0644 \u0661\u0660 \u0641\u0646\u0627\u0646\u064a\u0646:');
      arts.forEach(function (a, i) { L.push((i + 1) + '. ' + a.name + ' \u2014 \u0648\u0632\u0646 ' + a.w.toFixed(1) + ' (' + a.n + ' \u062a\u0634\u063a\u064a\u0644)'); });
      var trs = Object.keys(p.tracks || {}).map(function (k) {
        var t = p.tracks[k];
        return { id: k, w: t.w || 0, n: t.n || 0, skip: t.skip || 0 };
      }).filter(function (x) { return x.w > 0 && DB.D.tracks[x.id]; })
        .sort(function (a, b) { return b.w - a.w; }).slice(0, 10);
      L.push('');
      L.push('\u0623\u0641\u0636\u0644 \u0661\u0660 \u062a\u0631\u0627\u0643\u0627\u062a:');
      trs.forEach(function (x, i) { L.push((i + 1) + '. ' + nameOf(x.id) + ' \u2014 \u0648\u0632\u0646 ' + x.w.toFixed(1) + ' (' + x.n + ' \u062a\u0634\u063a\u064a\u0644)'); });
      var all = Object.keys(p.tracks || {}).map(function (k) {
        var t = p.tracks[k];
        return { id: k, n: t.n || 0, skip: t.skip || 0 };
      }).filter(function (x) { return x.n >= 2 && DB.D.tracks[x.id]; });
      var skipped = all.slice().sort(function (a, b) { return (b.skip / b.n) - (a.skip / a.n); }).filter(function (x) { return x.skip > 0; }).slice(0, 5);
      var finished = all.slice().sort(function (a, b) { return (a.skip / a.n) - (b.skip / b.n) || b.n - a.n; }).slice(0, 5);
      if (skipped.length) {
        L.push('');
        L.push('\u0623\u0643\u062a\u0631 \u062d\u0627\u062c\u0627\u062a \u0628\u062a\u062a\u062e\u0637\u0627\u0647\u0627:');
        skipped.forEach(function (x) { L.push('- ' + nameOf(x.id) + ' \u2014 ' + x.skip + ' \u0645\u0646 ' + x.n + ' (' + Math.round(100 * x.skip / x.n) + '%)'); });
      }
      if (finished.length) {
        L.push('');
        L.push('\u0623\u0643\u062a\u0631 \u062d\u0627\u062c\u0627\u062a \u0628\u062a\u0643\u0645\u0644\u0647\u0627:');
        finished.forEach(function (x) { L.push('- ' + nameOf(x.id) + ' \u2014 ' + x.n + ' \u062a\u0634\u063a\u064a\u0644\u060c \u062a\u062e\u0637\u064a ' + x.skip); });
      }
      var moodKeys = [['slowed', 'slowed'], ['sped up', 'sped up'], ['speed up', 'sped up'], ['phonk', 'phonk'],
                      ['montagem', 'montagem'], ['funk', 'funk'], ['live', 'live'], ['remix', 'remix'],
                      ['instrumental', 'instrumental'], ['nightcore', 'nightcore']];
      var moods = {};
      trs.forEach(function (x) {
        var ti = DB.norm(DB.D.tracks[x.id].title || '');
        moodKeys.forEach(function (m) { if (ti.indexOf(m[0]) > -1) moods[m[1]] = (moods[m[1]] || 0) + 1; });
      });
      var mk = Object.keys(moods);
      L.push('');
      L.push('\u0645\u0632\u0627\u062c \u0639\u0627\u0645 (\u062a\u0642\u0631\u064a\u0628\u064a \u0645\u0646 \u0639\u0646\u0627\u0648\u064a\u0646 \u0623\u0643\u062a\u0631 \u0661\u0660 \u062a\u0631\u0627\u0643\u0627\u062a): ' + (mk.length ? mk.map(function (k) { return k + ' \u00d7' + moods[k]; }).join(' \u00b7 ') : '\u0645\u0641\u064a\u0634 \u0643\u0644\u0645\u0627\u062a \u062f\u0627\u0644\u0629'));
      var rec = [];
      try { rec = JSON.parse(localStorage.getItem('mb_searches') || '[]') || []; } catch (e) {}
      L.push('');
      L.push('\u0622\u062e\u0631 \u0639\u0645\u0644\u064a\u0627\u062a \u0628\u062d\u062b: ' + (rec.length ? rec.slice(0, 10).join(' \u00b7 ') : '\u0645\u0641\u064a\u0634'));
      var hours = p.hours || [];
      var hs = hours.map(function (v, i) { return { h: i, v: v || 0 }; }).filter(function (x) { return x.v > 0; })
        .sort(function (a, b) { return b.v - a.v; }).slice(0, 4);
      L.push('');
      L.push('\u0623\u0643\u062a\u0631 \u0633\u0627\u0639\u0627\u062a \u0627\u0644\u0627\u0633\u062a\u0645\u0627\u0639: ' + (hs.length ? hs.map(function (x) { return x.h + ':00 (' + x.v.toFixed(1) + ')'; }).join(' \u00b7 ') : '\u0645\u0641\u064a\u0634 \u0628\u064a\u0627\u0646\u0627\u062a'));
      copyText(L.join('\n'), function () { toast(T('\u0627\u062a\u0646\u0633\u062e \u2014 \u0627\u0644\u0635\u0642\u0647 \u0641\u064a \u0627\u0644\u0634\u0627\u062a')); });
    }).catch(function () { toast(T('\u0645\u0634 \u0642\u0627\u062f\u0631 \u0623\u0642\u0631\u0627 \u0627\u0644\u0630\u0648\u0642 \u062f\u0644\u0648\u0642\u062a\u064a')); });
  }

  function fillTaste() {
    var w = $('#tasteWrap');
    if (!w || !window.Taste) return;
    Taste.compute(true).then(function (p) {
      var st = Taste.stat(), conf = Taste.confidence();
      var visArt = {};
      DB.allTracks().forEach(function (t) { visArt[DB.norm(t.artist)] = 1; });
      var arts = Object.keys(p.artists).map(function (k) {
        return { id: k, w: p.artists[k].w, n: p.artists[k].n, name: (DB.D.artists[k] || {}).name || k };
      }).filter(function (a) { return a.w > 0 && visArt[DB.norm(a.name)]; }).sort(function (a, b) { return b.w - a.w; }).slice(0, 8);
      var topTracks = Object.keys(p.tracks).map(function (k) {
        return { id: k, w: p.tracks[k].w, t: DB.D.tracks[k] };
      }).filter(function (x) { return x.t && x.w > 0 && !DB.isPv(x.t); }).sort(function (a, b) { return b.w - a.w; }).slice(0, 6);
      var hourMax = Math.max.apply(null, p.hours.concat([0.0001]));
      var html = '';
      html += '<div class="sec-head"><h3>' + T('ملخص') + '</h3></div>';
      html += '<div class="taste-stats">' +
        '<span><b>' + st.plays + '</b>' + T(' تشغيل') + '</span>' +
        '<span><b>' + st.distinct + '</b>' + T(' أغنية') + '</span>' +
        '<span><b>' + st.likes + '</b>' + T(' إعجاب') + '</span>' +
        '<span><b>' + (conf === 'cold' ? T('لسه') : conf === 'warming' ? T('بدأ يفهم') : T('واضح')) + '</b></span>' +
        '</div>';
      html += '<button class="btn ghost copytaste" data-copytaste="1">' + T('انسخ ذوقي') + '</button>';
      html += '<p class="hint verline" id="verLine">' + T('النسخة') + ' v' + (window.BUILD || '?') + '</p>';
      if (conf === 'cold') {
        html += '<p class="hint">' + T('استمع شوية وهبدأ أقترح عليك.') + '</p>';
      }
      if (arts.length) {
        html += '<div class="sec-head"><h3>' + T('فنانينك') + '</h3></div><div class="rows">';
        html += arts.map(function (a) {
          return '<button class="trow" data-artist="' + esc(a.id) + '">' +
            '<span class="cv round" style="' + artStyle(a.name) + '">' + esc(initials(a.name)) + '</span>' +
            '<span class="th-main"><span class="th-t">' + esc(a.name) + '</span>' +
            '<span class="th-a">' + a.n + T(' تشغيل') + '</span></span></button>';
        }).join('') + '</div>';
      }
      if (topTracks.length) {
        html += '<div class="sec-head"><h3>' + T('أكتر حاجة بتسمعها') + '</h3></div><div class="rows">';
        html += topTracks.map(function (x, i) { return rowHTML(x.t, i); }).join('') + '</div>';
      }
      html += '<div class="sec-head"><h3>' + T('بتسمع امتى') + '</h3></div>';
      html += '<div class="clock">' + p.hours.map(function (h, i) {
        var pct = Math.round(Math.max(0, h) / hourMax * 100);
        return '<span class="cb"><i style="height:' + Math.max(3, pct) + '%"></i><u>' + i + '</u></span>';
      }).join('') + '</div>';
w.innerHTML = html;
      var vl = $('#verLine');
      if (vl) {
        fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            if (!j || !j.v) return;
            var el = $('#verLine');
            if (!el) return;
            if (j.v > (window.BUILD || 0)) {
              el.textContent = T('إنت على') + ' v' + window.BUILD + ' · ' + T('آخر نسخة') + ' v' + j.v + ' — ' + T('اضغط للتحديث');
              el.style.color = 'var(--g)';
              el.style.cursor = 'pointer';
              el.onclick = function () { location.replace(location.pathname + '?b=' + Date.now()); };
            } else {
              el.textContent = T('النسخة') + ' v' + window.BUILD + ' · ' + T('آخر نسخة');
            }
          })
          .catch(function () {});
      }
    });
  }

  function dayLabel(d) {
    var t = new Date(), y = new Date(Date.now() - 86400000);
    if (d.toDateString() === t.toDateString()) return T('النهارده');
    if (d.toDateString() === y.toDateString()) return T('امبارح');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function clock(ts) {
    return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function fillHistory() {
    if (!window.Taste) { var w0 = $('#histWrap'); if (w0) w0.innerHTML = TH('<p class="hint">السجل مش متاح على المتصفح ده.</p>'); return; }
    Taste.recent(300, null).then(function (ev) {
      var w = $('#histWrap');
      if (!w) return;
      var plays = (ev || []).filter(function (e) {
        var t = e.t && DB.D.tracks[e.t];
        return t && !DB.isPv(t) && e.type !== 'search';
      });
      var searches = (ev || []).filter(function (e) { return e.type === 'search' && e.q; });
      var html = '';
      html += '<div class="sec-head"><h3>' + T('سمعت') + '</h3>' +
        ((plays.length || searches.length) ? '<button class="link" data-clear-history="1">' + T('مسح السجل') + '</button>' : '') + '</div>';
      if (!plays.length) html += TH('<p class="hint">لسه مسمعتش حاجة. شغّل أي أغنية وأنا هسجّل.</p>');
      var byDay = {}, order = [];
      plays.forEach(function (e) {
        var k = new Date(e.ts).toDateString();
        if (!byDay[k]) { byDay[k] = []; order.push(k); }
        byDay[k].push(e);
      });
      order.forEach(function (k) {
        html += '<p class="hist-day">' + esc(dayLabel(new Date(k))) + '</p><div class="rows">';
        html += byDay[k].slice(0, 40).map(function (e) {
          var t = DB.D.tracks[e.t];
          var tag = e.skipped ? T('اتخطت') : (e.type === 'complete' ? T('كاملة') : '');
          return '<button class="trow" data-play="' + esc(t.id) + '">' + cover(t) +
            '<span class="th-main"><span class="th-t">' + esc(t.title) + '</span>' +
            '<span class="th-a">' + esc(t.artist || '') + (tag ? ' · ' + tag : '') + '</span></span>' +
            '<span class="hist-time">' + esc(clock(e.ts)) + '</span></button>';
        }).join('') + '</div>';
      });
      html += '<div class="sec-head"><h3>' + T('دوّرت على') + '</h3></div>';
      if (!searches.length) html += TH('<p class="hint">مفيش بحث مسجّل لسه.</p>');
      else {
        var cnt = {};
        searches.forEach(function (e) { cnt[e.q] = (cnt[e.q] || 0) + 1; });
        html += '<div class="chips">' + Object.keys(cnt).slice(0, 24).map(function (q) {
          return '<button class="chip" data-q="' + esc(q) + '">' + esc(q) +
            (cnt[q] > 1 ? ' <b>' + cnt[q] + '</b>' : '') + '</button>';
        }).join('') + '</div>';
      }
      w.innerHTML = html;
    });
  }

  function artistTracks(id) {
    var a = DB.D.artists[id], n = a ? DB.norm(a.name) : id;
    return DB.allTracks().filter(function (t) { return DB.norm(t.artist) === n; });
  }
  function albumTracks(id) {
    var al = DB.D.albums[id], n = al ? DB.norm(al.name) : id;
    return DB.allTracks().filter(function (t) { return DB.norm(t.album) === n; });
  }
  function bigArt(name, img, round) {
    return '<span class="pl-cv' + (round ? ' round' : '') + '" style="' + (img ? '' : artStyle(name)) + '">' +
      (img ? '<img src="' + esc(img) + '" alt="">' : esc(initials(name))) + '</span>';
  }

  function renderArtist(id) {
    var a = DB.D.artists[id];
    if (!a) { go('library'); return; }
    var ts = artistTracks(id);
    var albs = DB.albums().filter(function (x) { return DB.norm(x.artist) === DB.norm(a.name); });
    var html = '<div class="pl-head">' + bigArt(a.name, a.image, true) +
      TH('<div class="pl-info"><p class="pl-kind">فنان</p><h1>') + esc(a.name) + '</h1>' +
      '<p class="pl-sub">' + ts.length + T(' أغنية · ') + albs.length + T(' ألبوم</p></div></div>') +
      TH('<div class="pl-actions"><button class="btn primary" data-artist-play="1">تشغيل</button>') +
      TH('<button class="btn ghost" data-artist-shuffle="1">عشوائي</button></div>');
    if (ts.length) html += TH('<div class="sec-head"><h3>أغاني</h3></div><div class="rows">') +
      ts.slice(0, 80).map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>';
    if (albs.length) html += TH('<div class="sec-head"><h3>ألبومات</h3></div><div class="rows">') + albs.map(function (x) {
      return '<button class="trow" data-album="' + esc(x.id) + '">' + cover(x) +
        '<span class="th-main"><span class="th-t">' + esc(x.name) + '</span>' +
        '<span class="th-a">' + esc(x.year || T('ألبوم')) + '</span></span></button>';
    }).join('') + '</div>';
    if (!ts.length && !albs.length) html += emptyState(T('مفيش أغاني للفنان ده'), T('المكتبة لسه مفيهاش تراكات ليه.'), T('دوّر على أغاني'), 'search');
    $('#view').innerHTML = html;
    setActiveTab('library');
    if (S.tab === 'history') fillHistory();
    if (S.tab === 'taste') fillTaste();
  }

  function dayLabel(d) {
    var t = new Date(), y = new Date(Date.now() - 86400000);
    if (d.toDateString() === t.toDateString()) return T('النهارده');
    if (d.toDateString() === y.toDateString()) return T('امبارح');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function clock(ts) {
    return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function fillHistory() {
    if (!window.Taste) { var w0 = $('#histWrap'); if (w0) w0.innerHTML = TH('<p class="hint">السجل مش متاح على المتصفح ده.</p>'); return; }
    Taste.recent(300, null).then(function (ev) {
      var w = $('#histWrap');
      if (!w) return;
      var plays = (ev || []).filter(function (e) { return e.t && e.type !== 'search' && DB.D.tracks[e.t]; });
      var searches = (ev || []).filter(function (e) { return e.type === 'search' && e.q; });
      var html = '';
      html += '<div class="sec-head"><h3>' + T('سمعت') + '</h3>' +
        ((plays.length || searches.length) ? '<button class="link" data-clear-history="1">' + T('مسح السجل') + '</button>' : '') + '</div>';
      if (!plays.length) html += TH('<p class="hint">لسه مسمعتش حاجة. شغّل أي أغنية وأنا هسجّل.</p>');
      var byDay = {}, order = [];
      plays.forEach(function (e) {
        var k = new Date(e.ts).toDateString();
        if (!byDay[k]) { byDay[k] = []; order.push(k); }
        byDay[k].push(e);
      });
      order.forEach(function (k) {
        html += '<p class="hist-day">' + esc(dayLabel(new Date(k))) + '</p><div class="rows">';
        html += byDay[k].slice(0, 40).map(function (e) {
          var t = DB.D.tracks[e.t];
          var tag = e.skipped ? T('اتخطت') : (e.type === 'complete' ? T('كاملة') : '');
          return '<button class="trow" data-play="' + esc(t.id) + '">' + cover(t) +
            '<span class="th-main"><span class="th-t">' + esc(t.title) + '</span>' +
            '<span class="th-a">' + esc(t.artist || '') + (tag ? ' · ' + tag : '') + '</span></span>' +
            '<span class="hist-time">' + esc(clock(e.ts)) + '</span></button>';
        }).join('') + '</div>';
      });
      html += '<div class="sec-head"><h3>' + T('دوّرت على') + '</h3></div>';
      if (!searches.length) html += TH('<p class="hint">مفيش بحث مسجّل لسه.</p>');
      else {
        var cnt = {};
        searches.forEach(function (e) { cnt[e.q] = (cnt[e.q] || 0) + 1; });
        html += '<div class="chips">' + Object.keys(cnt).slice(0, 24).map(function (q) {
          return '<button class="chip" data-q="' + esc(q) + '">' + esc(q) +
            (cnt[q] > 1 ? ' <b>' + cnt[q] + '</b>' : '') + '</button>';
        }).join('') + '</div>';
      }
      w.innerHTML = html;
    });
  }

  function renderAlbum(id) {
    var al = DB.D.albums[id];
    if (!al) { go('library'); return; }
    var ts = albumTracks(id);
    var total = ts.reduce(function (a, t) { return a + (t.duration || 0); }, 0);
    var html = '<div class="pl-head">' + bigArt(al.name, al.cover, false) +
      TH('<div class="pl-info"><p class="pl-kind">ألبوم</p><h1>') + esc(al.name) + '</h1>' +
      '<p class="pl-sub">' + esc(al.artist || '') + (al.year ? ' · ' + esc(al.year) : '') + ' · ' +
      ts.length + T(' أغنية · ') + Math.round(total / 60) + T(' دقيقة</p></div></div>') +
      TH('<div class="pl-actions"><button class="btn primary" data-album-play="1">تشغيل</button>') +
      TH('<button class="btn ghost" data-album-shuffle="1">عشوائي</button></div>');
    html += ts.length ? '<div class="rows">' + ts.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>'
      : emptyState(T('مفيش تراكات للألبوم ده'), T('الألبوم متسجل من بياناتك بس من غير تراكات.'), T('دوّر على أغاني'), 'search');
    $('#view').innerHTML = html;
    setActiveTab('library');
    if (S.tab === 'history') fillHistory();
    if (S.tab === 'taste') fillTaste();
  }

  function dayLabel(d) {
    var t = new Date(), y = new Date(Date.now() - 86400000);
    if (d.toDateString() === t.toDateString()) return T('النهارده');
    if (d.toDateString() === y.toDateString()) return T('امبارح');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function clock(ts) {
    return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function fillHistory() {
    if (!window.Taste) { var w0 = $('#histWrap'); if (w0) w0.innerHTML = TH('<p class="hint">السجل مش متاح على المتصفح ده.</p>'); return; }
    Taste.recent(300, null).then(function (ev) {
      var w = $('#histWrap');
      if (!w) return;
      var plays = (ev || []).filter(function (e) { return e.t && e.type !== 'search' && DB.D.tracks[e.t]; });
      var searches = (ev || []).filter(function (e) { return e.type === 'search' && e.q; });
      var html = '';
      html += '<div class="sec-head"><h3>' + T('سمعت') + '</h3>' +
        ((plays.length || searches.length) ? '<button class="link" data-clear-history="1">' + T('مسح السجل') + '</button>' : '') + '</div>';
      if (!plays.length) html += TH('<p class="hint">لسه مسمعتش حاجة. شغّل أي أغنية وأنا هسجّل.</p>');
      var byDay = {}, order = [];
      plays.forEach(function (e) {
        var k = new Date(e.ts).toDateString();
        if (!byDay[k]) { byDay[k] = []; order.push(k); }
        byDay[k].push(e);
      });
      order.forEach(function (k) {
        html += '<p class="hist-day">' + esc(dayLabel(new Date(k))) + '</p><div class="rows">';
        html += byDay[k].slice(0, 40).map(function (e) {
          var t = DB.D.tracks[e.t];
          var tag = e.skipped ? T('اتخطت') : (e.type === 'complete' ? T('كاملة') : '');
          return '<button class="trow" data-play="' + esc(t.id) + '">' + cover(t) +
            '<span class="th-main"><span class="th-t">' + esc(t.title) + '</span>' +
            '<span class="th-a">' + esc(t.artist || '') + (tag ? ' · ' + tag : '') + '</span></span>' +
            '<span class="hist-time">' + esc(clock(e.ts)) + '</span></button>';
        }).join('') + '</div>';
      });
      html += '<div class="sec-head"><h3>' + T('دوّرت على') + '</h3></div>';
      if (!searches.length) html += TH('<p class="hint">مفيش بحث مسجّل لسه.</p>');
      else {
        var cnt = {};
        searches.forEach(function (e) { cnt[e.q] = (cnt[e.q] || 0) + 1; });
        html += '<div class="chips">' + Object.keys(cnt).slice(0, 24).map(function (q) {
          return '<button class="chip" data-q="' + esc(q) + '">' + esc(q) +
            (cnt[q] > 1 ? ' <b>' + cnt[q] + '</b>' : '') + '</button>';
        }).join('') + '</div>';
      }
      w.innerHTML = html;
    });
  }

  function likedAll() {
    var p = DB.D.playlists['p:liked'];
    var out = [], seen = {};
    if (p && p.trackIds) p.trackIds.forEach(function (id) {
      var t = DB.D.tracks[id];
      if (t && !seen[id]) { seen[id] = 1; out.push(t); }
    });
    DB.likedTracks().forEach(function (t) {
      if (t && !seen[t.id]) { seen[t.id] = 1; out.push(t); }
    });
    return out;
  }

  function renderLiked() {
    var l = likedAll();
    var total = l.reduce(function (a, t) { return a + (t.duration || 0); }, 0);
    var html = '<div class="pl-head"><span class="pl-cv heart">♥</span>' +
      TH('<div class="pl-info"><p class="pl-kind">بلاي ليست</p><h1>الأغاني المعجب بها</h1>') +
      '<p class="pl-sub">' + l.length + T(' أغنية · ') + Math.round(total / 60) + T(' دقيقة</p></div></div>') +
      TH('<div class="pl-actions"><button class="btn primary" data-liked-play="1">تشغيل</button>') +
      TH('<button class="btn ghost" data-liked-shuffle="1">عشوائي</button></div>');
    html += l.length ? '<div class="rows">' + l.map(function (t, i) { return rowHTML(t, i); }).join('') + '</div>'
      : TH('<div class="empty-state"><p class="es-t">مفيش أغاني معجب بها</p><p class="es-s">اضغط القلب في شاشة التشغيل على أي أغنية.</p></div>');
    $('#view').innerHTML = html;
    setActiveTab('home');
  }

  function renderAll(kind) {
    var list = kind === 'top' ? DB.topTracks(500) : kind === 'recent' ? DB.recentTracks(500) : DB.allTracks();
    var title = kind === 'top' ? T('الأكثر تشغيل') : kind === 'recent' ? T('شغّلت قريب') : T('كل الأغاني');
    var html = TH('<div class="pl-head" style="align-items:center"><div class="pl-info"><p class="pl-kind">قايمة</p>') +
      '<h1>' + title + '</h1><p class="pl-sub">' + list.length + T(' أغنية</p></div></div>');
    html += list.length ? '<div class="rows" id="allRows"></div>'
      : emptyState(T('مفيش أغاني هنا لسه'), T('دوّر على أغنية أو استورد بياناتك عشان تبدأ.'), T('دوّر'), 'search');
    $('#view').innerHTML = html;
    if (list.length) lazyRows($('#allRows'), list);
    setActiveTab('home');
  }

  function renderPlaylist() {
    var p = DB.D.playlists[S.playlistId];
    if (!p) { S.view = 'library'; renderLibrary(); return; }
    var list = DB.playlistTracks(p.id).filter(function (t) { return t && !DB.isPv(t); });
    var total = list.reduce(function (a, t) { return a + (t.duration || 0); }, 0);
    var mins = Math.round(total / 60);
    var html = '<div class="pl-head">' +
      '<span class="pl-cv">' + (p.cover ? '<img src="' + esc(p.cover) + '" alt="">'
        : '<span style="' + artStyle(p.name) + ';width:100%;height:100%;display:grid;place-items:center">' + esc(initials(p.name)) + '</span>') + '</span>' +
      TH('<div class="pl-info"><p class="pl-kind">بلاي ليست</p><h1>') + esc(p.name) + '</h1>' +
      '<p class="pl-sub">' + esc(p.owner || T('أنت')) + ' · ' + list.length + T(' أغنية') +
      (mins ? ' · ' + mins + T(' دقيقة') : '') + '</p></div></div>' +
      TH('<div class="pl-actions"><button class="btn primary" data-playlist-play="1">تشغيل</button>') +
      TH('<button class="btn ghost" data-shuffle-play="1">عشوائي</button>') +
      TH('<button class="iconbtn" data-pl-menu="1" aria-label="خيارات القايمة">⋯</button></div>');
    html += list.length
      ? noAudioNote(list) + '<div class="rows">' + list.map(function (t, i) { return rowHTML(t, i, { drag: true, pl: p.id }); }).join('') + '</div>'
      : emptyState(T('القايمة فاضية'), T('من أي أغنية، اضغط ⋯ ← أضف إلى بلاي ليست.'), T('افتح مكتبتك'), 'library');
    $('#view').innerHTML = html;
    setActiveTab('library');
    if (S.tab === 'history') fillHistory();
    if (S.tab === 'taste') fillTaste();
  }

  function dayLabel(d) {
    var t = new Date(), y = new Date(Date.now() - 86400000);
    if (d.toDateString() === t.toDateString()) return T('النهارده');
    if (d.toDateString() === y.toDateString()) return T('امبارح');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function clock(ts) {
    return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function fillHistory() {
    if (!window.Taste) { var w0 = $('#histWrap'); if (w0) w0.innerHTML = TH('<p class="hint">السجل مش متاح على المتصفح ده.</p>'); return; }
    Taste.recent(300, null).then(function (ev) {
      var w = $('#histWrap');
      if (!w) return;
      var plays = (ev || []).filter(function (e) { return e.t && e.type !== 'search' && DB.D.tracks[e.t]; });
      var searches = (ev || []).filter(function (e) { return e.type === 'search' && e.q; });
      var html = '';
      html += '<div class="sec-head"><h3>' + T('سمعت') + '</h3>' +
        ((plays.length || searches.length) ? '<button class="link" data-clear-history="1">' + T('مسح السجل') + '</button>' : '') + '</div>';
      if (!plays.length) html += TH('<p class="hint">لسه مسمعتش حاجة. شغّل أي أغنية وأنا هسجّل.</p>');
      var byDay = {}, order = [];
      plays.forEach(function (e) {
        var k = new Date(e.ts).toDateString();
        if (!byDay[k]) { byDay[k] = []; order.push(k); }
        byDay[k].push(e);
      });
      order.forEach(function (k) {
        html += '<p class="hist-day">' + esc(dayLabel(new Date(k))) + '</p><div class="rows">';
        html += byDay[k].slice(0, 40).map(function (e) {
          var t = DB.D.tracks[e.t];
          var tag = e.skipped ? T('اتخطت') : (e.type === 'complete' ? T('كاملة') : '');
          return '<button class="trow" data-play="' + esc(t.id) + '">' + cover(t) +
            '<span class="th-main"><span class="th-t">' + esc(t.title) + '</span>' +
            '<span class="th-a">' + esc(t.artist || '') + (tag ? ' · ' + tag : '') + '</span></span>' +
            '<span class="hist-time">' + esc(clock(e.ts)) + '</span></button>';
        }).join('') + '</div>';
      });
      html += '<div class="sec-head"><h3>' + T('دوّرت على') + '</h3></div>';
      if (!searches.length) html += TH('<p class="hint">مفيش بحث مسجّل لسه.</p>');
      else {
        var cnt = {};
        searches.forEach(function (e) { cnt[e.q] = (cnt[e.q] || 0) + 1; });
        html += '<div class="chips">' + Object.keys(cnt).slice(0, 24).map(function (q) {
          return '<button class="chip" data-q="' + esc(q) + '">' + esc(q) +
            (cnt[q] > 1 ? ' <b>' + cnt[q] + '</b>' : '') + '</button>';
        }).join('') + '</div>';
      }
      w.innerHTML = html;
    });
  }

  /* ---------------- bottom bar + full player ---------------- */
  function renderBar() {
    var t = S.current;
    $('#barArt').innerHTML = t
      ? '<span class="ph" style="' + artStyle(t.title) + ';width:100%;height:100%;display:grid;place-items:center">' +
        esc(initials(t.title)) + '</span>' +
        (t.cover ? '<img src="' + esc(t.cover) + '" alt="" data-ini="' + esc(initials(t.title)) + '">' : '')
      : '';
    $('#barTitle').textContent = t ? t.title : T('اختار أغنية');
    try { $('#barTitle').setAttribute('dir', t ? 'auto' : 'ltr'); } catch (e) {}
    $('#barSub').textContent = t ? (t.artist || '') : '';
    $('#barPlay').innerHTML = '<svg class="ic"><use href="#i-' + (audio.paused ? 'play' : 'pause') + '"/></svg>';
    var d = audio.duration || 0;
    $('#seek').value = d ? Math.round(audio.currentTime / d * 1000) : 0;
    $('#tCur').textContent = fmt(audio.currentTime);
    $('#tDur').textContent = fmt(d);
    var fill = $('#barProgFill');
    if (fill) fill.style.width = (d ? Math.min(100, audio.currentTime / d * 100) : 0) + '%';
    marqTitle();
  }
  /* long titles scroll slowly instead of getting cut off */
  function marqTitle() {
    var el = $('#barTitle');
    if (!el) return;
    var wrap = el.parentNode;
    wrap.classList.remove('marq');
    requestAnimationFrame(function () {
      var over = el.scrollWidth - wrap.clientWidth;
      if (over > 6) {
        wrap.style.setProperty('--marq', '-' + over + 'px');
        wrap.style.setProperty('--marq-dur', Math.max(6, Math.round(over / 26)) + 's');
        wrap.classList.add('marq');
      }
    });
  }
  /* ---------------- floating mini player (Document Picture-in-Picture) ---------------- */
  var pipWin = null, pipTimer = null;
  function pipSupported() { return typeof window.documentPictureInPicture !== 'undefined'; }
  var PIP_ICONS = {
    prev: '<svg viewBox="0 0 24 24"><path d="M18 5l-9 7 9 7zM5 5h2v14H5z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M6 5l9 7-9 7zM17 5h2v14h-2z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'
  };
  function paintPip() {
    if (!pipWin || pipWin.closed) return;
    var d = pipWin.document, t = S.current;
    var art = d.getElementById('pipArt');
    if (art) art.innerHTML = t && t.cover ? '<img src="' + esc(t.cover) + '" alt="">'
      : '<span>' + esc(t ? initials(t.title) : '♪') + '</span>';
    var tt = d.getElementById('pipT'); if (tt) tt.textContent = t ? t.title : T('اختار أغنية');
    var ss = d.getElementById('pipS'); if (ss) ss.textContent = t ? (t.artist || '') : '';
    var dur = audio.duration || 0;
    var f = d.getElementById('pipFill'); if (f) f.style.width = (dur ? Math.min(100, audio.currentTime / dur * 100) : 0) + '%';
    var pb = d.getElementById('pipPlay'); if (pb) pb.innerHTML = audio.paused ? PIP_ICONS.play : PIP_ICONS.pause;
  }
  function openPip() {
    if (!pipSupported()) return;
    if (pipWin && !pipWin.closed) { try { pipWin.focus(); } catch (e) {} return; }
    documentPictureInPicture.requestWindow({ width: 340, height: 96 }).then(function (w) {
      pipWin = w;
      var d = w.document;
      var theme = document.documentElement.getAttribute('data-theme') || 'orbit';
      d.documentElement.setAttribute('data-theme', theme);
      d.documentElement.setAttribute('dir', 'ltr');
      try {
        Array.prototype.forEach.call(document.querySelectorAll('link[rel="stylesheet"], style'), function (n) {
          d.head.appendChild(n.cloneNode(true));
        });
      } catch (e) {}
      d.body.style.margin = '0';
      d.body.innerHTML = '<div class="pipwrap">' +
        '<span class="pip-art" id="pipArt"></span>' +
        '<div class="pip-main"><span class="pip-t" id="pipT">—</span>' +
        '<span class="pip-s" id="pipS"></span><div class="pip-prog"><i id="pipFill"></i></div></div>' +
        '<div class="pip-btns">' +
        '<button class="pip-btn" id="pipPrev" aria-label="السابق">' + PIP_ICONS.prev + '</button>' +
        '<button class="pip-btn pip-play" id="pipPlay" aria-label="تشغيل">' + PIP_ICONS.play + '</button>' +
        '<button class="pip-btn" id="pipNext" aria-label="التالي">' + PIP_ICONS.next + '</button>' +
        '</div></div>';
      d.getElementById('pipPrev').addEventListener('click', function () { prevTrack(); });
      d.getElementById('pipNext').addEventListener('click', function () { step(1); });
      d.getElementById('pipPlay').addEventListener('click', function () { togglePlay(); });
      w.addEventListener('pagehide', function () { clearInterval(pipTimer); pipTimer = null; pipWin = null; });
      paintPip();
      clearInterval(pipTimer);
      pipTimer = setInterval(paintPip, 400);
    }).catch(function () {
      toast(T('المتصفح مش سامح بالنافذة العائمة'));
    });
  }
  function closePip() { if (pipWin && !pipWin.closed) { try { pipWin.close(); } catch (e) {} } pipWin = null; clearInterval(pipTimer); }

  function openPlayer() { $('#player').hidden = false; renderPlayer(); }
  function closePlayer() { $('#player').hidden = true; }
  function renderPlayer() {
    if ($('#player').hidden) return;
    var t = S.current;
    if (!t) { closePlayer(); return; }
    $('#pArt').innerHTML = '<span class="ph" style="' + artStyle(t.title) + ';width:100%;height:100%;display:grid;place-items:center">' +
      esc(initials(t.title)) + '</span>' +
      (t.cover ? '<img src="' + esc(t.cover) + '"' + (t.cover64 ? ' srcset="' + esc(t.cover64) + ' 64w, ' + esc(t.cover) + ' 300w" sizes="300px"' : '') + ' alt="" decoding="async" data-ini="' + esc(initials(t.title)) + '">' : '');
    var qc = $('#qCount');
    if (qc) qc.textContent = S.queue.length ? (T('الكيو · ') + S.queue.length) : '';
    var pf0 = $('#pFlag');
    if (pf0) { pf0.classList.toggle('on', !!flagGet(t.id)); pf0.setAttribute('aria-pressed', flagGet(t.id) ? 'true' : 'false'); }
    $('#pTitle').textContent = (flagGet(t.id) ? '\u2691 ' : '') + t.title;
    $('#pSub').textContent = (t.artist || '') + (t.album ? ' · ' + t.album : '');
    $('#pPlay').innerHTML = '<svg class="ic"><use href="#i-' + (audio.paused ? 'play' : 'pause') + '"/></svg>';
    $('#pLike').classList.toggle('on', DB.isLiked(t.id));
    $('#pShuffle').classList.toggle('on', S.shuffle);
    $('#pRepeat').classList.toggle('on', S.repeat !== 'off');
    $('#pRepeat').innerHTML = '<svg class="ic"><use href="#i-' + (S.repeat === 'one' ? 'repeat1' : 'repeat') + '"/></svg>';
    var d = audio.duration || 0;
    $('#pSeek').value = d ? Math.round(audio.currentTime / d * 1000) : 0;
    $('#pCur').textContent = fmt(audio.currentTime);
    $('#pDur').textContent = fmt(d);
    var q = S.queue.slice(S.qi + 1);
    $('#queue').innerHTML = q.length ? q.slice(0, 40).map(function (x, i) {
      return '<div class="qwrap"' + (RTL.test(x.title) ? ' dir="rtl"' : '') + '><button class="qrow" data-qi="' + (S.qi + 1 + i) + '">' + cover(x) +
        '<span class="th-main"><span class="th-t" dir="auto">' + esc(x.title) + '</span>' +
        '<span class="th-a" dir="auto">' + esc(x.artist || '') + '</span></span></button>' +
        '<button class="qx" data-rmq="' + esc(x.id) + '"' + T(' aria-label="شيله من الطابور">✕</button>') + '</div>';
    }).join('') : TH('<p class="hint">مفيش حاجة بعد كده.</p>');
    var qh = $('#qClear');
    if (qh) qh.hidden = !S.queue.length;
    if (!$('#qClear') || !$('#qClear')._wired) {
      var qc2 = $('#qClear');
      if (qc2) { qc2._wired = 1; qc2.addEventListener('click', function (e) { e.stopPropagation(); clearQueue(); }); }
    }
  }
  function setActiveTab(name) {
    $$('.tab').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
  }

  /* ---------------- sheets: menus, edit, drag ---------------- */
  var menuItems = [], menuTrack = null, menuPl = null, editMode = null;

  function openMenu(title, items) {
    menuItems = items;
    $('#menuTitle').textContent = title;
    $('#menuBody').innerHTML = items.map(function (it, i) {
      return '<button class="mitem" data-act="' + i + '">' + it.label + '</button>';
    }).join('');
    $('#menu').hidden = false;
  }
  function closeMenu() { $('#menu').hidden = true; menuItems = []; }

  function openEdit(title, value, mode, plId) {
    editMode = { mode: mode, plId: plId || null };
    $('#editTitle').textContent = title;
    $('#editInput').value = value || '';
    $('#edit').hidden = false;
    setTimeout(function () { try { $('#editInput').focus(); } catch (e) {} }, 60);
  }
  function closeEdit() { $('#edit').hidden = true; editMode = null; }

  function addToPlaylistMenu(trackId) {
    var t = DB.D.tracks[trackId];
    var ps = DB.playlists();
    var items = ps.map(function (p) {
      return {
        label: (p.trackIds.indexOf(trackId) > -1 ? '✓ ' : '') + esc(p.name) + ' · ' + p.trackIds.length,
        run: function () {
          var ok = DB.addToPlaylist(p.id, trackId);
          toast(ok ? T('اتضافت في ') + p.name : T('موجودة في ') + p.name);
          if (S.view === 'playlist' && S.playlistId === p.id) renderPlaylist();
        }
      };
    });
    items.push({
      label: T('＋ بلاي ليست جديدة'),
      run: function () {
        openEdit(T('اسم البلاي ليست'), '', 'create-add', null);
        menuTrack = trackId;
      }
    });
    openMenu(t ? T('أضف «') + t.title + T('» إلى') : T('أضف إلى بلاي ليست'), items);
  }

  /* ---- add-to-playlist sheet: opens from the player bar and from any row menu ---- */
  var plSheetTrack = null;
  function plSheetRender() {
    var body = $('#plSheetBody');
    if (!body) return;
    var tid = plSheetTrack;
    var t = tid ? DB.D.tracks[tid] : null;
    var ps = DB.playlists();
    var sub = $('#plSheetSub');
    if (sub) sub.textContent = t ? (t.title + (t.artist ? ' · ' + t.artist : '')) : '';
    body.innerHTML = ps.length
      ? ps.map(function (p) {
          var has = p.trackIds.indexOf(tid) > -1;
          return '<button class="mitem plrow" data-pl="' + esc(p.id) + '" aria-pressed="' + (has ? 'true' : 'false') + '">' +
            '<span class="plck">' + (has ? '\u2713' : '\uff0b') + '</span>' +
            '<span class="plnm">' + esc(p.name) + '</span>' +
            '<span class="plct">' + p.trackIds.length + '</span></button>';
        }).join('')
      : TH('<p class="sheet-hint">لسه مفيش قوايم.</p>');
  }
  function openPlSheet(trackId) {
    if (!trackId || !DB.D.tracks[trackId]) { toast(T('شغّل تراك الأول')); return; }
    plSheetTrack = trackId;
    plSheetRender();
    var sh = $('#plSheet');
    if (sh) sh.hidden = false;
    var inp = $('#plNewName');
    if (inp) inp.value = '';
  }
  function closePlSheet() { var sh = $('#plSheet'); if (sh) sh.hidden = true; plSheetTrack = null; }
  function plToggle(pid) {
    var tid = plSheetTrack;
    if (!tid) return;
    var p = DB.D.playlists[pid];
    if (!p) return;
    var has = p.trackIds.indexOf(tid) > -1;
    var ok = has ? DB.removeFromPlaylist(pid, tid) : DB.addToPlaylist(pid, tid);
    if (ok) toast(has ? (T('اتشالت من ') + p.name) : (T('اتضافت في ') + p.name));
    plSheetRender();
    if (S.view === 'playlist' && S.playlistId === pid) renderPlaylist();
    else if (S.view === 'library') renderLibrary();
  }
  function plCreateAdd() {
    var tid = plSheetTrack;
    var inp = $('#plNewName');
    var name = ((inp && inp.value) || '').trim();
    if (!name) { toast(T('اكتب اسم القائمة')); try { if (inp) inp.focus(); } catch (e) {} return; }
    var p = DB.createPlaylist(name);
    if (tid) DB.addToPlaylist(p.id, tid);
    if (inp) inp.value = '';
    toast(T('اتعملت ') + p.name);
    plSheetRender();
    if (S.view === 'library') renderLibrary();
  }
  function bindPlSheet() {
    var b1 = $('#barAdd'), b2 = $('#pAdd'), cl = $('#plSheetClose'), go = $('#plNewGo'),
      sheet = $('#plSheet'), body = $('#plSheetBody'), ni = $('#plNewName');
    function open() {
      if (S.current && S.current.id) openPlSheet(S.current.id);
      else toast(T('شغّل تراك الأول'));
    }
    if (b1) b1.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); open(); });
    if (b2) b2.addEventListener('click', function (e) { e.stopPropagation(); open(); });
    if (cl) cl.addEventListener('click', closePlSheet);
    if (go) go.addEventListener('click', plCreateAdd);
    if (body) body.addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== body && !(el.getAttribute && el.getAttribute('data-pl'))) el = el.parentNode;
      if (el && el !== body) plToggle(el.getAttribute('data-pl'));
    });
    if (sheet) sheet.addEventListener('click', function (e) { if (e.target === sheet) closePlSheet(); });
    if (ni) ni.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); plCreateAdd(); } });
  }

  function rowMenu(trackId, plCtx) {
    var t = DB.D.tracks[trackId];
    menuTrack = trackId;
    menuPl = plCtx || null;
    var items = [{
      label: T('＋ أضف إلى بلاي ليست'),
      run: function () { openPlSheet(trackId); }
    }];
    if (t && DB.D.tracks[trackId]) {
      items.push({
        label: DB.isLiked(trackId) ? T('♥ شيل من المعجب بها') : T('♡ أضف إلى المعجب بها'),
        run: function () {
          DB.like(trackId, !DB.isLiked(trackId));
          try { DB.save(); } catch (e) { toast(T('مساحة التخزين مليانة — الأغنية مش هتتحفظ')); }
          try { if (window.Taste) Taste.log({ type: DB.isLiked(trackId) ? 'like' : 'unlike', t: trackId, view: S.view }); } catch (e) {}
          toast(DB.isLiked(trackId) ? T('اتضافت للمعجب بها') : T('اتشالت من المعجب بها'));
          if (S.view === 'liked') renderLiked();
        }
      });
    }
    if (t) {
      var pvNow = DB.isPv(t);
      items.push({
        label: pvNow ? T('↩ رجّعه للمكتبة') : T('🚫 اخفيه من كل حتة'),
        run: function () {
          DB.setPv(trackId, !pvNow);
          toast(pvNow ? T('رجع') : T('اتخبى'));
          try { if (window.Taste) Taste.log({ type: pvNow ? 'unhide' : 'hide', t: trackId, view: S.view }); } catch (e) {}
          renderView(S.view);
        }
      });
    }
    if (t) {
      items.push({
        label: flagGet(trackId) ? T('⚑ شيل علامة المشكلة') : T('⚑ فيها مشكلة'),
        run: function () { openFlag(trackId); }
      });
    }
    if (t && S.queue.some(function (x) { return x && x.id === trackId; })) {
      items.push({
        label: T('✕ شيله من الطابور'),
        run: function () { removeFromQueue(trackId); toast(T('اتشال من الطابور')); }
      });
    }
    if (plCtx) {
      items.push({
        label: T('✕ شيل من البلاي ليست'),
        run: function () {
          DB.removeFromPlaylist(plCtx, trackId);
          renderPlaylist();
          toast(T('اتشالت من القايمة'));
        }
      });
    }
    openMenu(t ? t.title : T('خيارات'), items);
  }

  function playlistMenu(plId) {
    var p = DB.D.playlists[plId || S.playlistId];
    if (!p) return;
    openMenu(p.name, [
      { label: T('✎ غيّر الاسم'), run: function () { openEdit(T('اسم البلاي ليست'), p.name, 'rename', p.id); } },
      {
        label: T('✕ امسح البلاي ليست'), run: function () {
          openMenu(T('متأكد؟'), [{
            label: T('امسح «') + esc(p.name) + T('» نهائي'), run: function () {
              DB.deletePlaylist(p.id);
              closeMenu();
              toast(T('القايمة اتمسحت'));
              go('library');
            }
          }, { label: T('إلغاء'), run: closeMenu }]);
        }
      }
    ]);
  }

  var suppressUntil = 0;
  function addToQueue(id) {
    var t = DB.D.tracks[id];
    if (!t) return;
    if (!S.queue.length) { toast(T('مفيش حاجة شغالة دلوقتي')); return; }
    if (S.queue.some(function (x) { return x.id === t.id; })) { toast('«' + t.title + T('» موجودة في الكيو')); return; }
    S.queue.splice(S.qi + 1, 0, t);
    saveState();
    if (!$('#player').hidden) renderPlayer();
    toast(T('بعد اللي شغال: ') + t.title);
  }

  var rp = null;
  function bindRowGestures() {
    var v = $('#view');
    v.addEventListener('pointerdown', function (e) {
      if (e.target.closest('[data-drag],.rmenu')) return;
      var m = e.target.closest('.tmain');
      if (!m) return;
      rp = { m: m, x: e.clientX, y: e.clientY, moved: false, fired: false, swiped: false };
      rp.timer = setTimeout(function () {
        if (!rp || rp.moved) return;
        rp.fired = true;
        suppressUntil = Date.now() + 600;
        rowMenu(m.dataset.play, S.view === 'playlist' ? S.playlistId : null);
      }, 450);
    });
    v.addEventListener('pointermove', function (e) {
      if (!rp || rp.fired) return;
      var dx = e.clientX - rp.x, dy = e.clientY - rp.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { rp.moved = true; clearTimeout(rp.timer); }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        rp.swiped = true;
        rp.m.style.transform = 'translateX(' + Math.max(-80, Math.min(80, dx)) + 'px)';
      }
    });
    function end(e) {
      if (!rp) return;
      var q = rp;
      rp = null;
      clearTimeout(q.timer);
      if (q.m.style) q.m.style.transform = '';
      if (q.fired) { suppressUntil = Date.now() + 400; return; }
      if (q.swiped && Math.abs((e.clientX || q.x) - q.x) > 55) {
        suppressUntil = Date.now() + 400;
        addToQueue(q.m.dataset.play);
      }
    }
    v.addEventListener('pointerup', end);
    v.addEventListener('pointercancel', end);
  }

  function bindPlayerSwipe() {
    var pl = $('#player'), d = null;
    pl.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button,input,#queue,.p-controls')) return;
      d = { y: e.clientY, dy: 0 };
      pl.style.transition = 'none';
    });
    pl.addEventListener('pointermove', function (e) {
      if (!d) return;
      d.dy = Math.max(0, e.clientY - d.y);
      pl.style.transform = 'translateY(' + d.dy + 'px)';
      pl.style.opacity = String(Math.max(0.35, 1 - d.dy / 520));
    });
    function end() {
      if (!d) return;
      var dy = d.dy;
      d = null;
      pl.style.transition = 'transform .16s ease,opacity .16s ease';
      if (dy > 100) {
        pl.style.transform = 'translateY(100%)';
        pl.style.opacity = '0';
        setTimeout(function () {
          closePlayer();
          pl.style.transform = '';
          pl.style.opacity = '';
          pl.style.transition = '';
        }, 150);
      } else {
        pl.style.transform = '';
        pl.style.opacity = '';
        setTimeout(function () { pl.style.transition = ''; }, 170);
      }
    }
    pl.addEventListener('pointerup', end);
    pl.addEventListener('pointercancel', end);
  }

  var drag = null;
  function bindDrag() {
    var v = $('#view');
    v.addEventListener('pointerdown', function (e) {
      var h = e.target.closest('[data-drag]');
      if (!h) return;
      var row = h.closest('.trow');
      if (!row) return;
      drag = { row: row, from: parseInt(h.dataset.drag, 10), y0: e.clientY, dy: 0, h: row.offsetHeight || 58 };
      row.classList.add('dragging');
      try { h.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    v.addEventListener('pointermove', function (e) {
      if (!drag) return;
      drag.dy = e.clientY - drag.y0;
      drag.row.style.transform = 'translateY(' + drag.dy + 'px)';
      e.preventDefault();
    });
    function end() {
      if (!drag) return;
      var d = drag;
      drag = null;
      d.row.style.transform = '';
      d.row.classList.remove('dragging');
      var p = DB.D.playlists[S.playlistId];
      if (!p) return;
      var to = Math.max(0, Math.min(p.trackIds.length - 1, d.from + Math.round(d.dy / d.h)));
      if (to !== d.from) { DB.moveInPlaylist(S.playlistId, d.from, to); renderPlaylist(); toast(T('اتحركت')); }
    }
    v.addEventListener('pointerup', end);
    v.addEventListener('pointercancel', end);
  }

  /* ---------------- navigation ---------------- */
  var INNER = { playlist: 1, artist: 1, album: 1, liked: 1, all: 1 };
  var navStack = [];

  function snap() {
    return {
      view: S.view, playlistId: S.playlistId, artistId: S.artistId, albumId: S.albumId,
      allKind: S.allKind, tab: S.tab, scroll: MOBILE.matches ? window.scrollY : ($('#view') ? $('#view').scrollTop : 0)
    };
  }
  function renderView(view) {
    if (view === 'home') renderHome();
    else if (view === 'search') renderSearch();
    else if (view === 'library') renderLibrary();
    else if (view === 'playlist') renderPlaylist();
    else if (view === 'artist') renderArtist(S.artistId);
    else if (view === 'album') renderAlbum(S.albumId);
    else if (view === 'all') renderAll(S.allKind);
    else if (view === 'liked') renderLiked();
    else if (view === 'discover') renderDiscover();
    else if (view === 'stats') renderStats();
  }
  function applySnap(s) {
    S.playlistId = s.playlistId;
    S.artistId = s.artistId;
    S.albumId = s.albumId;
    S.allKind = s.allKind;
    S.tab = s.tab || S.tab;
    S.view = s.view;
    restoreRows = Math.ceil(((s.scroll || 0) + window.innerHeight * 2) / 58);
    renderView(s.view);
    restoreRows = 0;
    var v = $('#view');
    if (v) requestAnimationFrame(function () { if (MOBILE.matches) window.scrollTo(0, s.scroll || 0); else v.scrollTop = s.scroll || 0; });
    updateBack();
  }
  function updateBack() {
    var b = $('#backBtn');
    if (!b) return;
    var show = !!INNER[S.view] || (S.view === 'search' && !!S.query);
    b.hidden = !show;
  }
  function go(view, opts) {
    opts = opts || {};
    var same = S.view === view && !opts.force;
    if (same && !opts.stack) { renderView(view); updateBack(); return; }
    if (!opts.noPush) {
      navStack.push(snap());
      if (navStack.length > 40) navStack.shift();
      try { history.pushState({ mb: navStack.length }, ''); } catch (e) {}
    }
    S.view = view;
    evAdd('page', { p: view });
    var vw = $('#view');
    if (vw) { vw.classList.remove('anim'); void vw.offsetWidth; vw.classList.add('anim'); vw.scrollTop = 0; if (MOBILE.matches) window.scrollTo(0, 0); }
    renderView(view);
    updateBack();
    if (!INNER[view]) saveState();
  }
  function onBack() {
    if (navStack.length) { try { history.back(); return; } catch (e) {} }
    if (S.view === 'search' && S.query) { $('#q').value = ''; doSearch(''); return; }
    if (INNER[S.view]) { S.view = 'home'; renderView('home'); updateBack(); return; }
    go('home');
  }
  window.addEventListener('popstate', function () {
    if (!navStack.length) { updateBack(); return; }
    applySnap(navStack.pop());
  });

  /* ---------------- events ---------------- */
  function bind() {
    $('#view').addEventListener('click', function (e) {
      if (Date.now() < suppressUntil) { e.preventDefault(); return; }
      var el = e.target.closest('button, [data-play], [data-pl], [data-tab], [data-go], [data-q], [data-artist], [data-album]');
      if (!el) return;
      if (el.dataset.newpl) { openEdit(T('اسم البلاي ليست'), '', 'create', null); return; }
      if (el.dataset.menu) { rowMenu(el.dataset.menu, el.dataset.plctx || null); return; }
      if (el.dataset.plMenu) { playlistMenu(); return; }
      if (el.dataset.flag) { openFlag(el.dataset.flag); return; }
      if (el.dataset.issuesSync) { flagSyncDown(); return; }
      if (el.dataset.copytaste) { copyTaste(); return; }
      if (el.dataset.copyflags) {
        var lines = flaggedTracks().map(function (x) { return x.t.title + ' — ' + (x.t.artist || '') + ' — ' + (x.note || ''); });
        copyText(lines.join('\n'), function () { toast(T('اتنسخت — الصقها في الشات')); });
        return;
      }
      if (el.dataset.play) {
        if (S.view === 'search' && S.query && S.query.trim().length > 1) {
          clearTimeout(recTimer);
          commitSearch(S.query);
        }
        var id = el.dataset.play;
        var scope = el.closest('.rows') || el.closest('.grid') || $('#view');
        var list = scope._all ? scope._all.map(function (x) { return x.id; }) : $$('[data-play]', scope).map(function (b) { return b.dataset.play; });
        var tracks = list.map(function (x) { return DB.D.tracks[x]; }).filter(Boolean);
        var idx = tracks.findIndex(function (t) { return t.id === id; });
        playList(tracks, Math.max(0, idx));
        return;
      }
      if (el.dataset.pl) { evAdd('pl', { p: el.dataset.pl }); S.playlistId = el.dataset.pl; go('playlist'); return; }
      if (el.dataset.tab) { S.tab = el.dataset.tab; renderLibrary(); return; }
      if (el.dataset.go) {
        var g = el.dataset.go;
        if (g === 'import') return openImport();
        if (g.indexOf('all:') === 0) { S.allKind = g.slice(4); go('all'); return; }
        go(g); return;
      }
      if (el.dataset.q !== undefined) {
        $('#q').value = el.dataset.q;
        doSearch(el.dataset.q);
        clearTimeout(recTimer);
        commitSearch(el.dataset.q);
        return;
      }
      if (el.dataset.clearRecents) { localStorage.removeItem('mb_searches'); renderSearch(); return; }
      if (el.dataset.clearHistory) {
        if (window.Taste) Taste.clear();
        try { localStorage.removeItem('mb_searches'); } catch (e) {}
        DB.D.history = []; DB.D.plays = []; DB.save(true);
        fillHistory();
        toast(T('اتمسح السجل'));
        return;
      }
      if (el.dataset.delq) {
        try {
          var rl = loadRecents().filter(function (x) { return normQ(x) !== normQ(el.dataset.delq); });
          saveRecents(rl);
        } catch (e) {}
        renderSearch();
        return;
      }
      if (el.dataset.qclear) { $('#q').value = ''; doSearch(''); return; }
      if (el.dataset.playlistPlay) { var l = DB.playlistTracks(S.playlistId); playList(l, 0, 'playlist'); return; }
      if (el.dataset.shufflePlay) { var l2 = DB.playlistTracks(S.playlistId); S.shuffle = true; playList(l2, Math.floor(Math.random() * Math.max(1, l2.length)), 'playlist'); return; }
      if (el.dataset.artist) { S.artistId = el.dataset.artist; go('artist'); return; }
      if (el.dataset.album) { S.albumId = el.dataset.album; go('album'); return; }
      if (el.dataset.artistPlay) { playList(artistTracks(S.artistId), 0, 'playlist'); return; }
      if (el.dataset.artistShuffle) { var at = artistTracks(S.artistId); S.shuffle = true; playList(at, Math.floor(Math.random() * Math.max(1, at.length)), 'playlist'); return; }
      if (el.dataset.plmenu) { playlistMenu(el.dataset.plmenu); return; }
      if (el.dataset.rmq) { removeFromQueue(el.dataset.rmq); return; }
      if (el.dataset.clearq) { clearQueue(); return; }
      if (el.dataset.albumPlay) { playList(albumTracks(S.albumId), 0, 'playlist'); return; }
      if (el.dataset.likedPlay) { playList(DB.likedTracks(), 0, 'playlist'); return; }
      if (el.dataset.likedShuffle) { var lt = DB.likedTracks(); S.shuffle = true; playList(lt, Math.floor(Math.random() * Math.max(1, lt.length)), 'playlist'); return; }
      if (el.dataset.albumShuffle) { var bt = albumTracks(S.albumId); S.shuffle = true; playList(bt, Math.floor(Math.random() * Math.max(1, bt.length)), 'playlist'); return; }
    });

    $('#bar').addEventListener('click', function (e) {
      if (e.target.closest('#barPlay')) { togglePlay(); return; }
      if (e.target.closest('#barNext')) { step(1); return; }
      if (e.target.closest('#barPrev')) { prevTrack(); return; }
      if (e.target.closest('#barPip')) { openPip(); return; }
      openPlayer();
    });
    if (pipSupported() && $('#barPip')) $('#barPip').hidden = false;
    if (location.hash === '#hidden') openPrivate();
    window.addEventListener('hashchange', function () { if (location.hash === '#hidden') openPrivate(); });
    if (isDesktop()) cacheClean();
    window.addEventListener('pagehide', function () { closePip(); });
    $('#bar').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPlayer(); }
    });
    $('#menuClose').addEventListener('click', closeMenu);
    $('#menu').addEventListener('click', function (e) {
      if (e.target === $('#menu')) { closeMenu(); return; }
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var it = menuItems[parseInt(b.dataset.act, 10)];
      if (!it) return;
      closeMenu();
      it.run();
    });
    $('#editClose').addEventListener('click', closeEdit);
    $('#edit').addEventListener('click', function (e) { if (e.target === $('#edit')) closeEdit(); });
    $('#editSave').addEventListener('click', function () {
      var name = $('#editInput').value.trim();
      if (!name || !editMode) { closeEdit(); return; }
      if (editMode.mode === 'create' || editMode.mode === 'create-add') {
        var mode = editMode.mode;
        var tid = mode === 'create-add' ? menuTrack : null;
        var p = DB.createPlaylist(name);
        closeEdit();
        if (tid) { DB.addToPlaylist(p.id, tid); toast(T('اتعملت ') + p.name + T(' واتضافت الأغنية')); }
        else toast(T('اتعملت ') + p.name);
        S.playlistId = p.id;
        go('playlist');
      } else if (editMode.mode === 'rename') {
        DB.renamePlaylist(editMode.plId, name);
        closeEdit();
        renderPlaylist();
        toast(T('الاسم اتغير'));
      }
    });
    $('#editInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#editSave').click(); });
    $('#backBtn').addEventListener('click', onBack);
    $('#pShuffle').addEventListener('click', function () {
      S.shuffle = !S.shuffle; if (S.shuffle) shuffleQueue(); renderPlayer();
    });
    $('#pRepeat').addEventListener('click', function () {
      S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off'; renderPlayer();
    });
    $('#pSeek').addEventListener('input', function () {
      var d = audio.duration || 0; if (d) { $('#pCur').textContent = fmt(d * this.value / 1000); }
    });
    $('#pSeek').addEventListener('change', function () {
      var d = audio.duration || 0; if (d) { try { audio.currentTime = d * this.value / 1000; } catch (e) {} }
    });
    $('#queue').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-rmq]');
      if (rm) { removeFromQueue(rm.dataset.rmq); return; }
      var b = e.target.closest('[data-qi]'); if (!b) return;
      var qi = parseInt(b.dataset.qi, 10);
      if (sameCurrent(S.queue[qi])) { renderPlayer(); return; }
      S.qi = qi; loadTrack(S.queue[S.qi], true); renderPlayer();
    });
    $('#seek').addEventListener('input', function () { seeking = true; });
    $('#seek').addEventListener('change', function () {
      var d = audio.duration || 0; if (d) { try { audio.currentTime = d * this.value / 1000; } catch (e) {} }
      seeking = false;
    });

    $$('.tab').forEach(function (b) { b.addEventListener('click', function () { go(b.dataset.tab); }); });
    $$('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { window.I18N.set(b.dataset.lang, true); });
    });
    $('#thBtn').addEventListener('click', function () { $('#set').hidden = false; });
    $('#setClose').addEventListener('click', function () { $('#set').hidden = true; });
    $('#set').addEventListener('click', function (e) { if (e.target === $('#set')) $('#set').hidden = true; });
    $$('#set .th').forEach(function (b) { b.addEventListener('click', function () { applyTheme(b.dataset.th, true); }); });
    $('#exTg').addEventListener('click', function () { setExtras(!S.extras, true); });
    var fs = $('#flagSheet');
    if (fs) {
      $('#flagClose').addEventListener('click', closeFlag);
      fs.addEventListener('click', function (e) { if (e.target === fs) closeFlag(); });
      $('#flagSave').addEventListener('click', function () {
        if (flagTarget) { flagSet(flagTarget, $('#flagNote').value.trim()); toast(T('اتسجلت المشكلة')); }
        closeFlag();
      });
      $('#flagClear').addEventListener('click', function () {
        if (flagTarget) { flagSet(flagTarget, null); toast(T('شيلنا العلامة')); }
        closeFlag();
      });
      var lc = $('#lyrClose'); if (lc) lc.addEventListener('click', closeLyrSheet);
      var lr = $('#lyrReqBtn'); if (lr) lr.addEventListener('click', requestLyrics);
      audio.addEventListener('timeupdate', highlightLyr);
    }
    /* volume: audio element only, saved so it survives reloads */
    try {
      var v0 = parseFloat(localStorage.getItem('mb_vol'));
      if (!isNaN(v0)) S.vol = Math.max(0, Math.min(1, v0));
      S.muted = localStorage.getItem('mb_mute') === '1';
    } catch (e) {}
    applyVolume();
    var volEl = $('#pVol');
    if (volEl) {
      volEl.addEventListener('input', function () {
        S.vol = Math.max(0, Math.min(1, (parseFloat(this.value) || 0) / 100));
        if (S.vol > 0) S.muted = false;
        applyVolume();
        try { localStorage.setItem('mb_vol', String(S.vol)); localStorage.setItem('mb_mute', S.muted ? '1' : '0'); } catch (e) {}
      });
    }
    var muteEl = $('#pMute');
    if (muteEl) muteEl.addEventListener('click', function () {
      S.muted = !S.muted;
      applyVolume();
      try { localStorage.setItem('mb_mute', S.muted ? '1' : '0'); } catch (e) {}
      toast(S.muted ? T('الصوت مكتوم') : T('الصوت رجع'));
    });
    var aq = $('#aqTg');
    if (aq) aq.addEventListener('click', function () {
      S.autoq = !S.autoq;
      aq.setAttribute('aria-pressed', S.autoq ? 'true' : 'false');
      try { localStorage.setItem('mb_autoq', S.autoq ? '1' : '0'); } catch (e) {}
      toast(S.autoq ? T('الكيو الأوتوماتيك شغال') : T('الكيو الأوتوماتيك مقفول'));
    });
    var lyAdd = $('#lyAdd');
    if (lyAdd) lyAdd.addEventListener('click', function () { var f = $('#lrcFile'); if (f) f.click(); });
    var lrcFile = $('#lrcFile');
    if (lrcFile) lrcFile.addEventListener('change', function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f || !S.current) return;
      var fr = new FileReader();
      fr.onload = function () {
        lrcSave(S.current.id, String(fr.result || ''));
        lyToken++;
        loadLyrics(S.current);
        toast(T('اتحفظت الكلمات'));
      };
      fr.readAsText(f);
    });
    window.addEventListener('pagehide', function () { if (window.Taste) Taste.end('unexpected', audio.currentTime || 0); });

    var qTimer = null;
    $('#q').addEventListener('input', function () {
      var v = this.value;
      if (v.trim() === 'HIDDEN') {                     // secret entry: never a normal search
        clearTimeout(qTimer);
        this.value = '';
        doSearch('');
        openPrivate();
        return;
      }
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { doSearch(v); }, 350);
    });
    $('#q').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        clearTimeout(qTimer);
        doSearch(this.value);
        clearTimeout(recTimer);
        commitSearch(this.value);
        this.blur();
      }
    });
    $('#qclear').addEventListener('click', function () { $('#q').value = ''; doSearch(''); });

    audio.addEventListener('timeupdate', function () {
      if (window.Taste) Taste.tick(audio.currentTime || 0);
      msPosition(false);
      var d = audio.duration || 0;
      if (!seeking && d) {
        $('#seek').value = String(Math.round(audio.currentTime / d * 1000));
        $('#tCur').textContent = fmt(audio.currentTime);
        $('#tDur').textContent = fmt(d);
        var bf = $('#barProgFill');
        if (bf) bf.style.width = Math.min(100, audio.currentTime / d * 100) + '%';
        if (!$('#player').hidden) {
          $('#pSeek').value = String(Math.round(audio.currentTime / d * 1000));
          $('#pCur').textContent = fmt(audio.currentTime);
          $('#pDur').textContent = fmt(d);
        }
      }
      if (lyLines.length) paintLyrics();
    });
    audio.addEventListener('loadedmetadata', function () {
      $('#tDur').textContent = fmt(audio.duration);
      try {
        if (S.current && !S.current.duration && audio.duration > 5) { S.current.duration = Math.round(audio.duration); DB.save(); }
      } catch (e) {}
      if (pendingSeek != null) { try { audio.currentTime = Math.min(pendingSeek, (audio.duration || pendingSeek) - 1); } catch (e) {} pendingSeek = null; }
      renderBar(); renderPlayer();
    });
    audio.addEventListener('loadstart', function () { if (window.__sessNow) window.__sessNow(); });
    audio.addEventListener('loadedmetadata', function () { if (window.__sessNow) window.__sessNow(); });
    audio.addEventListener('play', function () {
      evPlay(S.current);
      if (window.Taste && S.current) Taste.begin(S.current, { reasonStart: 'clickrow', pos: audio.currentTime || 0 });
      renderBar(); renderPlayer(); vizStart();
      if (window.__sessNow) window.__sessNow();
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    });
    audio.addEventListener('pause', function () {
      evStop();
      if (window.Taste) Taste.tick(audio.currentTime || 0);
      renderBar(); renderPlayer();
      if (window.__sessNow) window.__sessNow();
      if (vizTimer) { clearTimeout(vizTimer); vizTimer = 0; }
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    });
    audio.addEventListener('seeked', function () {
      if (window.__sessNow) window.__sessNow();
    });
    audio.addEventListener('ended', function () {
      evStop();
      if (window.__sessNow) window.__sessNow();
      if (window.Taste) Taste.end('trackdone', audio.duration || 0);
      if (S.repeat === 'one') { try { audio.currentTime = 0; } catch (e) {} audio.play().catch(function () {}); return; }
      autoAdvance();
    });
    audio.addEventListener('timeupdate', function () {
      if (!audio.error && pendingSeek == null && audio.currentTime > 0) resumeAt = audio.currentTime;
    });
    audio.addEventListener('error', function () {
      var t = S.current;
      if (!$('#player').hidden) $('#pDur').textContent = '—';
      /* a track that already played, or any failure while offline, is never skipped:
         keep retrying at the same position with backoff */
      if (t && (resumeAt > 0 || !navigator.onLine || errRecover < 3)) {
        errRecover++;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(retryNow, Math.min(15000, 500 * Math.pow(2, Math.min(errRecover, 5))));
        return;
      }
      toast(t ? (T('«') + t.title + T('» مش راضي يفتح — بعدّي')) : T('المصدر مش راضي يفتح الملف'));
      advanceAfterFail();
    });
    audio.addEventListener('loadedmetadata', function () {
      if (!audio.duration || !isFinite(audio.duration) || audio.duration <= 0) { advanceAfterFail(); return; }
      skipFails = 0;
    });
    audio.addEventListener('playing', function () {
      skipFails = 0;
      errRecover = 0;
      var t = S.current;
      if (!t) return;
      histMark = t.id;
      histPush(t.id);
      setTimeout(function () { warmTrack(t); }, 12000);
    });
    audio.addEventListener('timeupdate', function () {
      var t = S.current;
      if (t && audio.currentTime > 3 && histMark !== t.id) { histMark = t.id; histPush(t.id); }
    });
  }

  var recTimer = null;
  function loadRecents() {
    try { return JSON.parse(localStorage.getItem('mb_searches') || '[]') || []; } catch (e) { return []; }
  }
  function saveRecents(list) {
    try { localStorage.setItem('mb_searches', JSON.stringify(list.slice(0, 10))); } catch (e) {}
  }
  function cleanQ(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }
  function normQ(s) {
    // DB.norm lowercases, unifies Arabic letter shapes and strips punctuation
    return DB.norm(cleanQ(s));
  }
  function pruneRecents(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (x) {
      var v = cleanQ(x);
      if (v.length < 2) return;
      var k = normQ(v);
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(v);
    });
    return out.filter(function (x) {
      var k = normQ(x);
      return !out.some(function (y) {
        var ky = normQ(y);
        return ky.length > k.length && ky.indexOf(k) === 0;
      });
    });
  }
  function commitSearch(q) {
    q = cleanQ(q);
    if (q.length < 2) return;
    var k = normQ(q);
    var list = pruneRecents(loadRecents());
    // a longer stored entry already starts with this query: don't add a fragment
    if (list.some(function (x) {
      var kx = normQ(x);
      return kx.length > k.length && kx.indexOf(k) === 0;
    })) {
      saveRecents(list);
      return;
    }
    list = list.filter(function (x) { return normQ(x) !== k; });
    list.unshift(q);
    saveRecents(pruneRecents(list));
    if (window.Taste) Taste.log({ type: 'search', q: q, view: 'search' });
  }

  function doSearch(q) {
    if (String(q || '').trim() === 'HIDDEN') { openPrivate(); return; }
    S.query = q;
    if (!q || q.trim().length < 2) { if (S.view !== 'search') go('search'); else renderSearch(); return; }
    if (S.view !== 'search') { S.view = 'search'; }
    renderSearch();
    clearTimeout(recTimer);
    var pending = q.trim();
    evAdd('search', { q: pending });
    recTimer = setTimeout(function () { commitSearch(pending); }, 1400);
  }

  /* ---------------- import ---------------- */
  var worker = null;
  function openImport() {
    $('#importBox').hidden = false;
    audioStats();
    $('#importStats').textContent = '';
    $('#importBar').style.width = '0%';
  }
  function closeImport() { $('#importBox').hidden = true; }
  function runImport(files) {
    if (!files || !files.length) return;
    if (!worker) worker = new Worker('import-worker.js?v=' + (window.__v || Date.now()));
    $('#importStatus').textContent = T('بقرا الملفات…');
    worker.onerror = function () {
      $('#importStatus').textContent = T('حصلت مشكلة وأنا بقرا الملفات. اتأكد إنها من تصدير Spotify (JSON) وجرب تاني.');
      $('#importStats').textContent = '';
    };
    worker.onmessage = function (e) {
      var d = e.data;
      if (d.progress) {
        $('#importBar').style.width = (d.pct || 0) + '%';
        $('#importStatus').textContent = T('بقرا: ') + d.file;
        return;
      }
      if (d.done) {
        var empty = !d.payload || (!(d.payload.tracks || []).length && !(d.payload.playlists || []).length && !(d.payload.likes || []).length);
        if (empty) {
          $('#importStatus').textContent = T('الملفات دي مفيهاش بيانات Spotify مفهومة.');
          $('#importStats').textContent = T('اختار YourLibrary.json أو Playlist1.json أو StreamingHistory*.json من تصدير حسابك.');
          return;
        }
        var added = DB.mergeImport(d.payload);
        if (window.Taste && (d.payload.playlists || []).length) {
          d.payload.playlists.forEach(function (p) {
            var id = p.id || ('p:' + DB.norm(p.name));
            var pl = DB.D.playlists[id];
            if (pl && pl.trackIds && pl.trackIds.length) {
              Taste.seedPlaylist({ externalId: pl.externalId, spotifyMade: pl.spotifyMade, items: pl.trackIds });
            }
          });
        }
        if (window.Taste && (d.payload.plays || []).length) {
          Taste.importAll(d.payload.plays).catch(function () {});
          try { localStorage.setItem('mb_taste_seeded', String((DB.D.plays || []).length)); } catch (e) {}
        }
        $('#importBar').style.width = '100%';
        $('#importStatus').textContent = T('خلص');
        $('#importStats').textContent = T('اتضاف ') + added.tracks + T(' أغنية · ') + added.playlists + T(' قايمة · ') +
          added.likes + T(' إعجاب · ') + (added.plays || d.payload.plays && d.payload.plays.length || 0) + T(' تشغيل');
        toast(T('البيانات اتستوردت'));
        go('library');
      }
    };
    worker.postMessage(Array.prototype.slice.call(files));
  }

  window.__relang = function () {
    renderView(S.view);
    renderBar();
    if (!$('#player').hidden) renderPlayer();
    updateBack();
  };

  window.__importFiles = runImport;

  /* ---------------- local audio files (IndexedDB) ---------------- */
  function baseName(n) {
    return String(n || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^\s*\d{1,3}[\s._-]+/, '').trim();
  }
  function matchTrack(name) {
    var b = DB.norm(baseName(name));
    if (!b) return null;
    var all = DB.allTracks(), loose = null;
    for (var i = 0; i < all.length; i++) {
      var t = all[i];
      var k1 = DB.norm(t.title), k2 = DB.norm((t.artist || '') + ' ' + t.title),
          k3 = DB.norm((t.artist || '') + ' - ' + t.title);
      if (b === k1 || b === k2 || b === k3) return t;
      if (!loose && k1.length > 4 && b.length > 4 && (b.indexOf(k1) > -1 || k1.indexOf(b) > -1)) loose = t;
    }
    return loose;
  }
  function probeDuration(u) {
    return new Promise(function (res) {
      var a = new Audio();
      var done = false;
      var fin = function (v) { if (done) return; done = true; a.removeAttribute('src'); res(v); };
      a.preload = 'metadata';
      a.onloadedmetadata = function () { fin(Math.round(a.duration || 0)); };
      a.onerror = function () { fin(0); };
      setTimeout(function () { fin(0); }, 8000);
      a.src = u;
    });
  }
  function audioStats(m, a, f) {
    var el = $('#audioStats');
    if (!el) return;
    if (m === undefined) {
      if (!window.Files) { el.textContent = T('المتصفح ده مش بيدعم تخزين الملفات محليًا.'); return; }
      window.Files.all().then(function (l) {
        var sz = l.reduce(function (x, y) { return x + (y.size || 0); }, 0);
        el.textContent = l.length ? (l.length + T(' ملف صوت متخزن · ') + (sz / 1048576).toFixed(1) + T(' ميجا')) : T('مفيش ملفات صوت متخزنة لسه.');
      }).catch(function () { el.textContent = ''; });
      return;
    }
    el.textContent = T('اتربط ') + m + T(' ملف بتراكات موجودة · اتضاف ') + a + T(' تراك جديد') + (f ? ' · ' + f + T(' ملف فشل') : '');
  }
  function addAudioFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    if (!window.Files || !window.Files.supported) { toast(T('المتصفح مش بيدعم تخزين الملفات')); return; }
    var i = 0, matched = 0, added = 0, failed = 0;
    var el = $('#audioStatus');
    function next() {
      if (i >= list.length) {
        DB.save(true);
        audioStats(matched, added, failed);
        if (el) el.textContent = T('خلص');
        toast(T('الصوت اتضاف · ') + (matched + added) + T(' ملف'));
        if (S.view === 'library') renderLibrary();
        else if (S.view === 'home') renderHome();
        return;
      }
      var f = list[i++];
      if (el) el.textContent = T('بضيف: ') + i + '/' + list.length;
      window.Files.put(f).then(function (rec) {
        return window.Files.url(rec.id).then(function (u) {
          return probeDuration(u).then(function (d) { return { rec: rec, dur: d }; });
        });
      }).then(function (r) {
        var t = matchTrack(f.name);
        if (t) {
          t.file = 'idb:' + r.rec.id;
          t.src = 'local';
          if (r.dur) t.duration = r.dur;
          DB.save();
          matched++;
        } else {
          var nt = DB.addTrack({
            title: baseName(f.name).replace(/[_]+/g, ' ').trim(),
            artist: '', album: '', duration: r.dur || 0,
            file: 'idb:' + r.rec.id, src: 'local'
          });
          if (nt) added++;
        }
        next();
      }).catch(function () { failed++; next(); });
    }
    next();
  }
  window.__addAudioFiles = addAudioFiles;

  /* ---------------- boot ---------------- */
  function boot() {
    try { loadPvIds(); } catch (e) {}
    DB.load();
    saveRecents(pruneRecents(loadRecents()));
    var savedTheme = 'night', savedExtras = '0';
    try { savedTheme = localStorage.getItem('mb_theme') || 'orbit'; savedExtras = localStorage.getItem('mb_extras') || '0'; } catch (e) {}
    applyTheme(savedTheme, false);
    setExtras(savedExtras === '1', false);
    initMediaSession();
    safe('critical', bindCritical);
    safe('drag', bindDrag);
    safe('rowGestures', bindRowGestures);
    safe('playerSwipe', bindPlayerSwipe);
    safe('bind', bind);
    safe('plsheet', bindPlSheet);
    safe('importFile', function () { $('#importFile').addEventListener('change', function () { runImport(this.files); }); });
    safe('importClose', function () { $('#importClose').addEventListener('click', closeImport); });
    safe('audioFile', function () {
      var af = $('#audioFile');
      if (af) af.addEventListener('change', function () { addAudioFiles(this.files); this.value = ''; });
    });
    try {
      /* one-time cleanup: an old stored '0' used to switch the whole
         suggestion engine off and left people with a one-track queue */
      if (!localStorage.getItem('mb_autoq_v2')) {
        localStorage.removeItem('mb_autoq');
        localStorage.setItem('mb_autoq_v2', '1');
      }
      if (localStorage.getItem('mb_autoq') === '0') S.autoq = false;
    } catch (e) {}
    var aqBtn = $('#aqTg');
    if (aqBtn) aqBtn.setAttribute('aria-pressed', S.autoq ? 'true' : 'false');
    seedTaste();
    renderHome();
    renderBar();
    safe('live', liveStart);
    var now = null;
    try { now = JSON.parse(localStorage.getItem('mb_now') || 'null'); } catch (e) {}
    var savedCur = now && (now.cur || (now.id ? DB.D.tracks[now.id] : null));
    if (savedCur) {
      S.current = DB.D.tracks[savedCur.id] || savedCur;
      var savedQ = now.qlist && now.qlist.length
        ? now.qlist.map(function (x) { return DB.D.tracks[x.id] || x; })
        : (now.q || []).map(function (id) { return DB.D.tracks[id]; });
      if (savedQ && savedQ.length) {
        S.queue = savedQ.filter(Boolean);
        S.qi = Math.min(Math.max(0, now.qi || 0), Math.max(0, S.queue.length - 1));
      }
      pendingSeek = now.t > 0 ? now.t : null;
      setMeta(S.current);
      renderBar();
    }
    var lastView = 'home';
    try {
      if (now && now.view) lastView = now.view;
      if (now && now.ltab) S.tab = now.ltab;
    } catch (e) {}
    if (lastView !== 'home') { S.view = lastView; renderView(lastView); updateBack(); }
    else updateBack();
    loadDemoLibrary();
    setTimeout(loadLibraryData, 400);
    setTimeout(hydrateDurations, 1200);
    setTimeout(flagSyncDown, 900);
    try { window.addEventListener('online', function () { flagSyncDown(); }); } catch (e) {}
  }
  /* the full library ships as one JSON file and loads after the first paint,
     so the app opens fast even with hundreds of tracks */
  function loadLibraryData() {
    fetch('library.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.tracks || !d.tracks.length) return;
        var added = DB.mergeImport({ tracks: d.tracks, playlists: d.playlists || [] });
        DB.applyPlNames();                       // this device's renames win over the server names
        window.LIBSTATS = d.stats || null;
        window.LIBREC = d.rec || null;
        window.LIBPV = {};
        (d.tracks || []).forEach(function (t) { if (t.pv) window.LIBPV[t.id] = 1; });
        (d.tracks || []).forEach(function (t) {
          var cur = DB.D.tracks[t.id];
          if (!cur) return;
          cur.lib = 1;
          if (t.pv) cur.pv = 1;
          if (t.plays) { cur.plays = t.plays; cur.ms = t.ms; cur.last = t.last; }
        });
        /* refresh media fields on tracks this browser already stored, so a new
           library.json (new cover hosts, new audio URLs) reaches old visitors */
        var upd = 0;
        (d.tracks || []).forEach(function (t) {
          var cur = DB.D.tracks[t.id];
          if (!cur) return;
          var changed = false;
          ['cover', 'cover64', 'file', 'stream', 'duration'].forEach(function (k) {
            if (t[k] && cur[k] !== t[k]) { cur[k] = t[k]; changed = true; }
          });
          if (changed) upd++;
        });
        DB.save(true);
        if (S.view === 'home') renderHome();
        else if (S.view === 'library') renderLibrary();
        else if (S.view === 'discover') renderDiscover();
        else if (S.view === 'stats') renderStats();
        else if (S.view === 'playlist') renderPlaylist();
        else if (S.view === 'search' && S.query) renderSearch();
      }).catch(function (e) { try { console.error('libload: ' + (e && e.message)); } catch (x) {} });
  }

  /* any play record stored before the event log existed gets copied in once */
  function seedTaste() {
    if (!window.Taste) return;
    var done = 0;
    try { done = parseInt(localStorage.getItem('mb_taste_seeded') || '0', 10) || 0; } catch (e) {}
    var plays = DB.D.plays || [];
    if (plays.length <= done) return;
    var slice = plays.slice(done);
    Taste.importAll(slice.map(function (p) {
      return { t: p.t, ts: p.ts, ms: p.ms, skipped: p.skipped, reasonStart: p.reasonStart,
               reasonEnd: p.reasonEnd, offline: p.offline, platform: p.platform, source: p.source || 'app' };
    })).then(function () {
      try { localStorage.setItem('mb_taste_seeded', String(plays.length)); } catch (e) {}
    }).catch(function () {});
  }

  function loadDemoLibrary() {
    fetch('songs.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (d) {
      var songs = (d.songs || []).filter(function (s) { return s && s.id && s.file; });
      if (!songs.length) return;
      songs.forEach(function (s) {
        DB.addTrack({
          id: 'local:' + s.id, title: s.title, artist: s.artist || '', album: s.album || '',
          cover: s.cover || '', duration: s.duration || 0, file: s.file, src: 'local'
        });
      });
      DB.save(true);
      if (S.view === 'home') renderHome();
      renderLibraryStats();
      setTimeout(hydrateDurations, 200);
    }).catch(function () {});
  }
  function hydrateDurations() {
    var todo = DB.allTracks().filter(function (t) { return !t.duration && !!t.file; });
    if (!todo.length) return;
    todo = [];   /* durations come from the metadata pass + the first real play; probing pulls whole files */
    var i = 0;
    (function one() {
      if (i >= todo.length) {
        DB.save(true);
        if (S.view === 'home') renderHome();
        else if (S.view === 'library') renderLibrary();
        return;
      }
      var t = todo[i++];
      resolveUrl(t).then(function (u) { return u ? probeDuration(u) : 0; }).then(function (d) {
        if (d) t.duration = d;
        setTimeout(one, 40);
      }).catch(function () { setTimeout(one, 40); });
    })();
  }

  function renderLibraryStats() { if (S.view === 'library') renderLibrary(); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
