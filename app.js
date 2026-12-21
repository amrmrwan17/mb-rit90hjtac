/* مكتبة مروان — بحث وتشغيل أغاني، static بالكامل في المتصفح */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var K = { pl: 'mb_playlists_v2', st: 'mb_state_v2' };
  var APP = 'MarwanMusic';

  var localSongs = [], localById = {}, playlists = [];
  var view = 'search', openPlId = null, contextItems = [];
  var queue = [], qIndex = -1, current = null;
  var shuffle = false, repeat = 'off';
  var seeking = false, pendingSeek = null, pendingAdd = null, sheetMode = 'add', nameCb = null;
  var searchSeq = 0, searchTimer = null, lastQuery = '', lastRendered = 0;
  var seenMap = null, pendingCount = 0, sourceStats = {};

  var audio = new Audio();
  audio.preload = 'none';

  var el = {
    count: $('#count'), q: $('#q'), qclear: $('#qclear'), form: $('#searchForm'),
    status: $('#searchStatus'), results: $('#results'), suggest: $('#suggest'), chips: $('#chips'),
    welcome: $('#welcome'), welcomeChips: $('#welcomeChips'),
    libList: $('#libList'), plList: $('#plList'), newPlaylist: $('#newPlaylist'),
    plName: $('#plName'), plCount: $('#plCount'), plSongs: $('#plSongs'), plEmpty: $('#plEmpty'),
    cover: $('#cover'), npTitle: $('#npTitle'), npArtist: $('#npArtist'), npSrc: $('#npSrc'),
    favBtn: $('#favBtn'), dlBtn: $('#dlBtn'),
    tCur: $('#tCur'), tDur: $('#tDur'), seek: $('#seek'),
    shuffleBtn: $('#shuffleBtn'), prevBtn: $('#prevBtn'), playBtn: $('#playBtn'),
    nextBtn: $('#nextBtn'), repeatBtn: $('#repeatBtn'),
    sheet: $('#sheet'), sheetTitle: $('#sheetTitle'), sheetList: $('#sheetList'),
    sheetClose: $('#sheetClose'), newName: $('#newName'), newAdd: $('#newAdd'),
    plBack: $('#plBack'), plPlay: $('#plPlay'), plRename: $('#plRename'), plDelete: $('#plDelete')
  };

  /* ================= helpers ================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(t) {
    t = Number(t) || 0;
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:calc(170px + env(safe-area-inset-bottom));transform:translateX(-50%);' +
        'background:#2a2a36;color:#f2f2f5;padding:9px 16px;border-radius:20px;font-size:13px;z-index:80;' +
        'box-shadow:0 6px 18px rgba(0,0,0,.4);transition:opacity .25s;pointer-events:none;max-width:86vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.style.opacity = '0'; }, 1900);
  }

  var AR_DIAC = /[\u064B-\u0652\u0670\u0640]/g;
  function norm(s) {
    s = String(s || '').toLowerCase();
    s = s.replace(AR_DIAC, '');
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
    s = s.replace(/&/g, ' and ');
    s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  function stripAl(s) { return s.replace(/(^|\s)ال(?=\S)/g, '$1'); }

  var FRANCO = { '2': 'a', '3': 'a', '4': 'th', '5': 'kh', '6': 't', '7': 'h', '8': 'gh', '9': 's' };
  function francoToLatin(s) { return s.replace(/[23456789]/g, function (d) { return FRANCO[d]; }); }

  var AR2LAT = {
    'ا': 'a', 'أ': 'a', 'إ': 'a', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h',
    'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd',
    'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm',
    'ن': 'n', 'ه': 'h', 'و': 'o', 'ي': 'i', 'ى': 'a', 'ة': 'a', 'ء': '', 'ئ': 'i', 'ؤ': 'o'
  };
  function arabicToLatin(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      out += (AR2LAT[c] !== undefined ? AR2LAT[c] : c);
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  var NOISE = ['official', 'video', 'lyrics', 'lyric', 'audio', 'hd', 'hq', 'music', 'song',
    'اغنيه', 'اغنية', 'أغنية', 'فيديو', 'كلمات', 'مهرجان'];

  function variants(q) {
    var out = [];
    function add(v) {
      v = String(v || '').trim();
      if (v.length > 1 && out.indexOf(v) === -1) out.push(v);
    }
    var raw = String(q || '').trim();
    add(raw);
    var n = norm(raw);
    add(n);
    var noAl = stripAl(n);
    add(noAl);
    if (/[0-9]/.test(raw)) add(francoToLatin(raw));
    if (/[\u0600-\u06FF]/.test(raw)) add(arabicToLatin(n));
    var stripped = n.split(' ').filter(function (w) { return NOISE.indexOf(w) === -1; }).join(' ');
    if (stripped && stripped !== n) add(stripped);
    return out.slice(0, 4);
  }

  function parseLen(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    var s = String(v).trim();
    if (s.indexOf(':') !== -1) {
      var parts = s.split(':').map(Number), tot = 0;
      for (var i = 0; i < parts.length; i++) tot = tot * 60 + (parts[i] || 0);
      return tot;
    }
    return parseFloat(s) || 0;
  }

  function priority(t) {
    return t.src === 'local' ? 3 : t.src === 'audius' ? 2 : t.src === 'archive' ? 1 : 0;
  }
  function dedupeKey(t) {
    var a = norm(t.title).replace(/[^a-z0-9\u0600-\u06ff]/g, '');
    var b = norm(t.artist).replace(/[^a-z0-9\u0600-\u06ff]/g, '');
    return a + '|' + b;
  }

  var BAD_TITLE = ['cover', 'remix', 'type beat', 'mashup', 'sped up', 'slowed', 'nightcore',
    'instrumental', 'karaoke', 'tribute', '8d', 'reverb', 'reaction', 'bootleg', 'live at'];

  function artStyle(seed) {
    var h = 0, str = String(seed || 'x');
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    var a = Math.abs(h) % 360, b = (a + 46) % 360;
    return 'background:linear-gradient(140deg,hsl(' + a + ',52%,30%),hsl(' + b + ',58%,13%))';
  }
  function initials(title) {
    var w = String(title || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '♪';
    var s = w[0].slice(0, 1);
    if (w.length > 1) s += w[1].slice(0, 1);
    return s.toUpperCase();
  }

  function scoreOf(t, qs) {
    var title = norm(t.title), artist = norm(t.artist), best = 0, qAll = qs.join(' ');
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (!q) continue;
      var s = 0;
      if (title === q) s = 105;
      else if (title.indexOf(q) === 0) s = 82;
      else if (title.indexOf(q) !== -1) s = 60;
      if (artist === q) s = Math.max(s, 95);
      else if (artist.indexOf(q) !== -1) s = Math.max(s, 70);
      var toks = q.split(' ').filter(Boolean);
      if (toks.length > 1) {
        var hit = 0;
        for (var j = 0; j < toks.length; j++) {
          if (title.indexOf(toks[j]) !== -1 || artist.indexOf(toks[j]) !== -1) hit++;
        }
        s = Math.max(s, Math.round(60 * hit / toks.length));
      }
      best = Math.max(best, s);
    }
    if (best) best += priority(t) * 5;
    // نزّي الكوفرات والريمكسات والنسخ المزيفة، إلا لو هو اللي طالبها
    for (var b = 0; b < BAD_TITLE.length; b++) {
      var w = BAD_TITLE[b];
      if (title.indexOf(w) !== -1 && qAll.indexOf(w) === -1) { best -= 38; break; }
    }
    return best;
  }

  function fetchJSON(url, ms) {
    var c = new AbortController();
    var id = setTimeout(function () { c.abort(); }, ms || 8000);
    return fetch(url, { signal: c.signal, mode: 'cors' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { clearTimeout(id); return j; }, function (e) { clearTimeout(id); throw e; });
  }

  /* ================= storage ================= */
  function loadPlaylists() {
    try { playlists = JSON.parse(localStorage.getItem(K.pl) || '[]') || []; } catch (e) { playlists = []; }
    if (!Array.isArray(playlists)) playlists = [];
    playlists.forEach(function (p) { if (!Array.isArray(p.items)) p.items = []; });
    if (!playlists.some(function (p) { return p.id === 'fav'; })) {
      playlists.unshift({ id: 'fav', name: 'المفضلة', items: [], fixed: true });
    }
  }
  function savePlaylists() {
    try { localStorage.setItem(K.pl, JSON.stringify(playlists)); } catch (e) {}
  }
  function saveState() {
    try {
      localStorage.setItem(K.st, JSON.stringify({
        track: current, t: audio.currentTime || 0, shuffle: shuffle, repeat: repeat
      }));
    } catch (e) {}
  }
  var saveTimer = null;
  function saveStateSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 1500); }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(K.st) || '{}') || {};
      shuffle = !!s.shuffle;
      repeat = (s.repeat === 'all' || s.repeat === 'one') ? s.repeat : 'off';
      return s;
    } catch (e) { return {}; }
  }
  function pl(id) {
    for (var i = 0; i < playlists.length; i++) if (playlists[i].id === id) return playlists[i];
    return null;
  }
  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ================= sources ================= */
  function localTrack(s) {
    return {
      id: 'local:' + s.id, src: 'local', kind: 'local',
      title: s.title, artist: s.artist, duration: s.duration,
      cover: s.cover || '', coverBig: s.cover || '',
      stream: s.file, file: s.file
    };
  }

  function audiusSearch(q) {
    var u = 'https://api.audius.co/v1/tracks/search?query=' + encodeURIComponent(q) +
      '&app_name=' + APP + '&limit=12';
    return fetchJSON(u, 7000).then(function (d) {
      return (d.data || []).filter(function (t) { return t && t.id; }).map(function (t) {
        var art = t.artwork || {};
        return {
          id: 'au:' + t.id, src: 'audius', kind: 'full',
          title: t.title || '', artist: (t.user && t.user.name) || '',
          duration: Math.round(t.duration || 0),
          cover: art['150x150'] || art['480x480'] || '',
          coverBig: art['480x480'] || art['150x150'] || '',
          stream: 'https://api.audius.co/v1/tracks/' + t.id + '/stream?app_name=' + APP
        };
      });
    });
  }

  function itunesSearch(q) {
    var u = 'https://itunes.apple.com/search?term=' + encodeURIComponent(q) + '&entity=song&limit=15&country=US';
    return fetchJSON(u, 7000).then(function (d) {
      return (d.results || []).filter(function (x) { return x && x.previewUrl; }).map(function (x) {
        return {
          id: 'it:' + x.trackId, src: 'itunes', kind: 'preview',
          title: x.trackName || '', artist: x.artistName || '',
          duration: Math.round((x.trackTimeMillis || 0) / 1000),
          cover: (x.artworkUrl100 || '').replace('100x100', '200x200'),
          coverBig: (x.artworkUrl100 || '').replace('100x100', '400x400'),
          stream: x.previewUrl
        };
      });
    });
  }

  function archiveSearch(q) {
    var s = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q + ' AND mediatype:audio') +
      '&fl[]=identifier&fl[]=title&fl[]=creator&rows=5&page=1&output=json&sort[]=downloads desc';
    return fetchJSON(s, 9000).then(function (d) {
      var docs = (d.response && d.response.docs) || [];
      return Promise.all(docs.slice(0, 4).map(function (doc) {
        return fetchJSON('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), 9000)
          .then(function (m) { return { doc: doc, meta: m }; }, function () { return null; });
      })).then(function (rows) {
        var out = [];
        rows.forEach(function (row) {
          if (!row || !row.meta) return;
          var files = (row.meta.files || []).filter(function (f) {
            return (f.name || '').toLowerCase().slice(-4) === '.mp3';
          });
          if (!files.length) return;
          var f = files.filter(function (x) { return parseLen(x.length) >= 60; })[0] || files[0];
          var md = row.meta.metadata || {};
          var creator = md.creator || row.doc.creator || 'أرشيف الإنترنت';
          if (Array.isArray(creator)) creator = creator[0];
          var path = String(f.name).split('/').map(encodeURIComponent).join('/');
          out.push({
            id: 'ar:' + row.doc.identifier + ':' + f.name, src: 'archive', kind: 'full',
            title: String(f.title || row.doc.title || f.name),
            artist: String(creator),
            duration: Math.round(parseLen(f.length)),
            cover: '', coverBig: '',
            stream: 'https://archive.org/download/' + row.doc.identifier + '/' + path
          });
        });
        return out;
      });
    });
  }

  function searchSources(qs, seq) {
    var plan = [];
    plan.push(['audius', function () { return audiusSearch(qs[0]); }]);
    plan.push(['itunes', function () { return itunesSearch(qs[0]); }]);
    plan.push(['archive', function () { return archiveSearch(qs[0]); }]);
    if (qs.length > 1) {
      plan.push(['audius', function () { return audiusSearch(qs[1]); }]);
      plan.push(['itunes', function () { return itunesSearch(qs[1]); }]);
    }
    if (qs.length > 2) {
      plan.push(['itunes', function () { return itunesSearch(qs[2]); }]);
    }
    pendingCount = plan.length;
    sourceStats = {};
    plan.forEach(function (p) {
      var name = p[0];
      p[1]().then(function (items) {
        if (seq !== searchSeq) return;
        sourceStats[name] = (sourceStats[name] || 0) + items.length;
        pushBatch(items, qs, seq);
      }, function () {
        if (seq !== searchSeq) return;
        sourceStats[name + '_fail'] = (sourceStats[name + '_fail'] || 0) + 1;
      }).then(function () {
        if (seq !== searchSeq) return;
        pendingCount--;
        if (pendingCount <= 0) finishSearch(qs, seq);
        else setStatus('loading');
      });
    });
  }

  function pushBatch(items, qs, seq) {
    items.forEach(function (t) {
      var k = dedupeKey(t);
      var prev = seenMap.get(k);
      if (!prev || priority(t) > priority(prev)) seenMap.set(k, t);
    });
    renderResults(qs, seq);
  }

  function setStatus(kind, text) {
    if (kind === 'loading') {
      el.status.innerHTML = '<span class="dot"></span>بتحمّل…';
    } else if (kind === 'done') {
      el.status.textContent = text || '';
    } else {
      el.status.textContent = text || '';
    }
  }

  function finishSearch(qs, seq) {
    if (seq !== searchSeq) return;
    var n = lastRendered;
    var parts = [];
    if (sourceStats.audius) parts.push('Audius ' + sourceStats.audius);
    if (sourceStats.itunes) parts.push('آبل ' + sourceStats.itunes);
    if (sourceStats.archive) parts.push('أرشيف ' + sourceStats.archive);
    if (n) setStatus('done', n + ' نتيجة' + (parts.length ? ' — ' + parts.join(' · ') : ''));
    else setStatus('done', '');
    if (!n) {
      el.suggest.hidden = false;
      el.welcome.hidden = true;
    }
  }

  /* ================= rendering ================= */
  function badgeFor(t) {
    if (t.src === 'local') return '<span class="badge local">مكتبتي</span>';
    if (t.kind === 'preview') return '<span class="badge preview">مقطع ٣٠ث</span>';
    if (t.src === 'archive') return '<span class="badge full">أرشيف · كامل</span>';
    return '<span class="badge full">كامل</span>';
  }

  function trackRow(t, opts) {
    opts = opts || {};
    var playing = current && current.id === t.id;
    var tail = opts.remove
      ? '<button class="iconbtn small" data-remove="' + esc(t.id) + '" aria-label="شيل"><svg class="ic"><use href="#i-trash"/></svg></button>'
      : '<button class="iconbtn small" data-add="' + esc(t.id) + '" aria-label="أضف لقائمة"><svg class="ic"><use href="#i-plus"/></svg></button>';
    var img = t.cover
      ? '<img class="thumb" src="' + esc(t.cover) + '" alt="" loading="lazy" width="56" height="56">'
      : '<div class="thumb art-ph" style="' + artStyle(t.title + t.artist) + '"><span>' + esc(initials(t.title)) + '</span></div>';
    return '<li class="row' + (playing ? ' playing' : '') + '" data-id="' + esc(t.id) + '">' +
      img +
      '<div class="r-main"><p class="r-title">' + esc(t.title) + '</p>' +
      '<div class="r-sub"><span class="r-artist">' + esc(t.artist || '') + '</span>' + badgeFor(t) + '</div></div>' +
      '<span class="r-dur">' + fmt(t.duration) + '</span>' +
      tail +
      '<button class="iconbtn small" data-dl="' + esc(t.id) + '" aria-label="تحميل"><svg class="ic"><use href="#i-download"/></svg></button>' +
      '</li>';
  }

  function skeleton(n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      out += '<li class="skel"><div class="b th"></div><div style="flex:1"><div class="b l1"></div><div class="b l2"></div></div></li>';
    }
    return out;
  }

  function renderResults(qs, seq) {
    var list = Array.from(seenMap.values());
    list.forEach(function (t) { t._score = scoreOf(t, qs); });
    list = list.filter(function (t) { return t._score >= 20; });
    list.sort(function (a, b) { return b._score - a._score; });
    list = list.slice(0, 40);
    contextItems = list;
    lastRendered = list.length;
    if (!list.length) {
      el.results.innerHTML = pendingCount > 0 ? skeleton(3) : '';
      return;
    }
    el.results.innerHTML = list.map(function (t) { return trackRow(t); }).join('') +
      (pendingCount > 0 ? skeleton(2) : '');
  }

  function renderLibrary() {
    var items = localSongs.map(localTrack);
    contextItems = items;
    el.libList.innerHTML = items.map(function (t) { return trackRow(t); }).join('');
  }

  function renderPlaylistsView() {
    el.plList.innerHTML = playlists.map(function (p) {
      return '<li class="row" data-pl="' + esc(p.id) + '">' +
        '<div class="pl-cover"><svg class="ic"><use href="#i-list"/></svg></div>' +
        '<div class="r-main"><p class="r-title">' + esc(p.name) + '</p>' +
        '<p class="r-artist">' + p.items.length + ' أغنية</p></div>' +
        '<svg class="ic" style="width:18px;height:18px;color:#6f6f7d"><use href="#i-back"/></svg>' +
        '</li>';
    }).join('');
  }

  function renderPlaylistView() {
    var p = pl(openPlId);
    if (!p) { showView('playlists'); return; }
    el.plName.textContent = p.name;
    el.plCount.textContent = p.items.length + ' أغنية';
    contextItems = p.items.slice();
    el.plSongs.innerHTML = p.items.map(function (t) { return trackRow(t, { remove: true }); }).join('');
    el.plEmpty.hidden = p.items.length > 0;
    el.plDelete.style.display = p.fixed ? 'none' : '';
    el.plRename.style.display = p.fixed ? 'none' : '';
  }

  function showView(v, plId) {
    view = v;
    if (v === 'playlist') openPlId = plId || openPlId;
    ['search', 'library', 'playlists', 'playlist'].forEach(function (name) {
      var sec = document.getElementById('view-' + name);
      if (sec) sec.hidden = (name !== v);
    });
    $$('.tab').forEach(function (t) {
      t.classList.toggle('on', t.dataset.view === (v === 'playlist' ? 'playlists' : v));
    });
    if (v === 'library') renderLibrary();
    else if (v === 'playlists') renderPlaylistsView();
    else if (v === 'playlist') renderPlaylistView();
    updateNow();
  }

  function setAmbient(t) {
    var box = document.getElementById('ambient');
    var img = document.getElementById('ambientImg');
    if (!box || !img) return;
    var src = t && (t.coverBig || t.cover);
    if (src) {
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
      box.classList.remove('empty');
    } else {
      box.classList.add('empty');
    }
  }

  function updateNow() {
    var t = current;
    setAmbient(t);
    if (t) {
      if (t.cover) { el.cover.src = t.cover; el.cover.classList.remove('blank'); el.cover.style.background = ''; }
      else {
        el.cover.removeAttribute('src');
        el.cover.classList.add('blank');
        el.cover.style.background = artStyle(t.title + t.artist);
      }
      el.npTitle.textContent = t.title;
      el.npArtist.textContent = t.artist || '';
      var srcLabel = t.src === 'local' ? 'LOCAL · 96K' : t.src === 'audius' ? 'AUDIUS · FULL'
        : t.src === 'archive' ? 'ARCHIVE · FULL' : 'APPLE · 30S';
      if (el.npSrc) el.npSrc.textContent = srcLabel;
      el.dlBtn.style.visibility = 'visible';
      el.tDur.textContent = fmt(audio.duration || t.duration);
      var fav = pl('fav');
      el.favBtn.classList.toggle('on', !!(fav && fav.items.some(function (x) { return x.id === t.id; })));
    } else {
      el.npTitle.textContent = 'اختار أغنية';
      el.npArtist.textContent = '';
      el.favBtn.classList.remove('on');
      el.dlBtn.style.visibility = 'hidden';
    }
    el.shuffleBtn.classList.toggle('on', shuffle);
    el.repeatBtn.classList.toggle('on', repeat !== 'off');
    el.repeatBtn.querySelector('use').setAttribute('href', repeat === 'one' ? '#i-repeat1' : '#i-repeat');
  }

  function setPlayIcon(playing) {
    el.playBtn.innerHTML = '<svg class="ic"><use href="#i-' + (playing ? 'pause' : 'play') + '"/></svg>';
    el.playBtn.setAttribute('aria-label', playing ? 'إيقاف مؤقت' : 'تشغيل');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }

  /* ================= playback ================= */
  function setMeta(t) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist || '',
        album: 'مكتبة مروان',
        artwork: t.coverBig ? [{ src: t.coverBig, sizes: '400x400', type: 'image/jpeg' }] : []
      });
    } catch (e) {}
  }

  function loadTrack(t, autoplay, startAt) {
    current = t;
    pendingSeek = (typeof startAt === 'number' && startAt > 0) ? startAt : null;
    audio.src = t.stream;
    setMeta(t);
    if (autoplay) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { toast('دوس تشغيل عشان الصوت يبدأ'); });
    }
    refreshRows();
    updateNow();
    saveState();
  }

  function refreshRows() {
    if (view === 'search') { if (seenMap && lastQuery) renderResults(variants(lastQuery), searchSeq); }
    else if (view === 'library') renderLibrary();
    else if (view === 'playlist') renderPlaylistView();
  }

  function playItem(t, list) {
    if (!t) return;
    queue = (list || contextItems).slice();
    if (!queue.some(function (x) { return x.id === t.id; })) queue = [t];
    qIndex = queue.findIndex(function (x) { return x.id === t.id; });
    if (qIndex < 0) qIndex = 0;
    loadTrack(t, true);
  }

  function next(auto) {
    if (!queue.length) return;
    if (auto && repeat === 'one') {
      try { audio.currentTime = 0; } catch (e) {}
      audio.play().catch(function () {});
      return;
    }
    var i = qIndex;
    if (shuffle && queue.length > 1) {
      var guard = 0;
      do { i = Math.floor(Math.random() * queue.length); guard++; } while (i === qIndex && guard < 30);
    } else {
      i = qIndex + 1;
      if (i >= queue.length) {
        if (auto && repeat !== 'all') { audio.pause(); setPlayIcon(false); return; }
        i = 0;
      }
    }
    qIndex = i;
    loadTrack(queue[i], true);
  }

  function prev() {
    if (audio.currentTime > 3) { try { audio.currentTime = 0; } catch (e) {} return; }
    if (!queue.length) return;
    var i = qIndex - 1;
    if (i < 0) i = queue.length - 1;
    qIndex = i;
    loadTrack(queue[i], true);
  }

  function togglePlay() {
    if (!current) {
      var first = contextItems[0];
      if (first) playItem(first);
      return;
    }
    if (audio.paused) {
      if (!audio.src) loadTrack(current, true);
      else audio.play().catch(function () {});
    } else audio.pause();
  }

  function download(t) {
    if (!t) return;
    if (t.src === 'local' || t.file) {
      var a = document.createElement('a');
      a.href = t.stream;
      a.download = (t.file || '').split('/').pop() || 'song.mp3';
      document.body.appendChild(a); a.click(); a.remove();
      return;
    }
    toast('بنجهّز التحميل…');
    fetch(t.stream, { mode: 'cors' }).then(function (r) {
      if (!r.ok) throw new Error('http');
      return r.blob();
    }).then(function (b) {
      var url = URL.createObjectURL(b);
      var a = document.createElement('a');
      a.href = url;
      a.download = (t.artist ? t.artist + ' - ' : '') + (t.title || 'track') + '.mp3';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }).catch(function () {
      window.open(t.stream, '_blank');
      toast('فتحت الملف في تاب جديد');
    });
  }

  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var ms = navigator.mediaSession;
    function safe(a, fn) { try { ms.setActionHandler(a, fn); } catch (e) {} }
    safe('play', function () { audio.play().catch(function () {}); });
    safe('pause', function () { audio.pause(); });
    safe('previoustrack', prev);
    safe('nexttrack', function () { next(false); });
    safe('seekbackward', function (d) { audio.currentTime = Math.max(0, audio.currentTime - ((d && d.seekOffset) || 10)); });
    safe('seekforward', function (d) { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + ((d && d.seekOffset) || 10)); });
    safe('seekto', function (d) { if (d && typeof d.seekTime === 'number') audio.currentTime = d.seekTime; });
    safe('stop', function () { audio.pause(); try { audio.currentTime = 0; } catch (e) {} });
  }

  /* ================= sheet ================= */
  function closeSheet() { el.sheet.hidden = true; }
  function openAddSheet(trackId) {
    var t = null;
    for (var i = 0; i < contextItems.length; i++) if (contextItems[i].id === trackId) t = contextItems[i];
    if (!t) return;
    pendingAdd = t;
    sheetMode = 'add';
    nameCb = null;
    el.sheetTitle.textContent = 'أضف لقائمة';
    el.sheetList.innerHTML = playlists.map(function (p) {
      var has = p.items.some(function (x) { return x.id === t.id; });
      return '<li class="row" data-pick="' + esc(p.id) + '">' +
        '<div class="pl-cover"><svg class="ic"><use href="#i-list"/></svg></div>' +
        '<div class="r-main"><p class="r-title">' + esc(p.name) + '</p>' +
        '<p class="r-artist">' + (has ? 'موجودة بالفعل' : p.items.length + ' أغنية') + '</p></div>' +
        (has ? '<svg class="ic" style="width:18px;height:18px;color:#1fdf64"><use href="#i-heart"/></svg>' : '') +
        '</li>';
    }).join('');
    el.newName.value = '';
    el.newAdd.textContent = 'إنشاء وإضافة';
    el.sheet.hidden = false;
  }
  function askName(title, value, cb) {
    sheetMode = 'name';
    pendingAdd = null;
    nameCb = cb;
    el.sheetTitle.textContent = title;
    el.sheetList.innerHTML = '';
    el.newName.value = value || '';
    el.newAdd.textContent = 'حفظ';
    el.sheet.hidden = false;
    setTimeout(function () { el.newName.focus(); }, 60);
  }
  function addToPlaylist(plId, t) {
    var p = pl(plId);
    if (!p || !t) return;
    if (p.items.some(function (x) { return x.id === t.id; })) { toast('موجودة بالفعل في «' + p.name + '»'); return; }
    p.items.push(t);
    savePlaylists();
    toast('اتضافت في «' + p.name + '»');
  }

  /* ================= events ================= */
  function runSearch(q) {
    q = String(q || '').trim();
    lastQuery = q;
    el.qclear.hidden = !q;
    if (q.length < 2) {
      searchSeq++;
      seenMap = null;
      el.results.innerHTML = '';
      el.status.textContent = '';
      el.suggest.hidden = true;
      el.welcome.hidden = false;
      contextItems = [];
      return;
    }
    var seq = ++searchSeq;
    seenMap = new Map();
    sourceStats = {};
    pendingCount = 0;
    el.welcome.hidden = true;
    el.suggest.hidden = true;
    var qs = variants(q);
    // local library first
    var localHits = localSongs.map(localTrack).filter(function (t) { return scoreOf(t, qs) >= 20; });
    localHits.forEach(function (t) { seenMap.set(dedupeKey(t), t); });
    el.results.innerHTML = localHits.map(function (t) { return trackRow(t); }).join('');
    setStatus('loading');
    if (!localHits.length) el.results.innerHTML = skeleton(3);
    searchSources(qs, seq);
  }

  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    el.q.blur();
    clearTimeout(searchTimer);
    runSearch(el.q.value);
  });
  el.q.addEventListener('input', function () {
    el.qclear.hidden = !el.q.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { runSearch(el.q.value); }, 500);
  });
  el.qclear.addEventListener('click', function () {
    el.q.value = '';
    el.qclear.hidden = true;
    runSearch('');
    el.q.focus();
  });

  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });

  function handleListClick(e, container) {
    var add = e.target.closest('[data-add]');
    if (add) { e.preventDefault(); e.stopPropagation(); openAddSheet(add.dataset.add); return; }
    var dl = e.target.closest('[data-dl]');
    if (dl) {
      e.preventDefault(); e.stopPropagation();
      var id = dl.dataset.dl;
      var t = contextItems.filter(function (x) { return x.id === id; })[0];
      download(t);
      return;
    }
    var rm = e.target.closest('[data-remove]');
    if (rm) {
      e.preventDefault(); e.stopPropagation();
      var p = pl(openPlId);
      if (p) {
        p.items = p.items.filter(function (x) { return x.id !== rm.dataset.remove; });
        savePlaylists();
        renderPlaylistView();
        toast('اتشالت من القائمة');
      }
      return;
    }
    var row = e.target.closest('[data-id]');
    if (row) {
      var id2 = row.dataset.id;
      var item = contextItems.filter(function (x) { return x.id === id2; })[0];
      if (item) playItem(item);
    }
  }

  el.results.addEventListener('click', function (e) { handleListClick(e); });
  el.libList.addEventListener('click', function (e) { handleListClick(e); });
  el.plSongs.addEventListener('click', function (e) { handleListClick(e); });

  el.plList.addEventListener('click', function (e) {
    var row = e.target.closest('[data-pl]');
    if (row) showView('playlist', row.dataset.pl);
  });

  el.newPlaylist.addEventListener('click', function () {
    askName('اسم قائمة جديدة', '', function (name) {
      if (!name) return;
      var p = { id: newId(), name: name, items: [] };
      playlists.push(p);
      savePlaylists();
      showView('playlist', p.id);
    });
  });

  el.plBack.addEventListener('click', function () { showView('playlists'); });
  el.plPlay.addEventListener('click', function () {
    var p = pl(openPlId);
    if (p && p.items.length) playItem(p.items[0], p.items);
    else toast('القائمة فاضية');
  });
  el.plRename.addEventListener('click', function () {
    var p = pl(openPlId);
    if (!p) return;
    askName('اسم القائمة', p.name, function (name) {
      if (!name) return;
      p.name = name; savePlaylists(); renderPlaylistView();
    });
  });
  el.plDelete.addEventListener('click', function () {
    var p = pl(openPlId);
    if (!p || p.fixed) return;
    if (el.plDelete.dataset.armed !== '1') {
      el.plDelete.dataset.armed = '1';
      el.plDelete.style.color = '#ff4d6d';
      toast('دوس تاني عشان تحذف القائمة');
      setTimeout(function () { el.plDelete.dataset.armed = '0'; el.plDelete.style.color = ''; }, 3000);
      return;
    }
    playlists = playlists.filter(function (x) { return x.id !== p.id; });
    savePlaylists();
    showView('playlists');
    toast('اتحذفت القائمة');
  });

  el.sheetList.addEventListener('click', function (e) {
    var pick = e.target.closest('[data-pick]');
    if (!pick) return;
    addToPlaylist(pick.dataset.pick, pendingAdd);
    closeSheet();
  });
  el.sheetClose.addEventListener('click', closeSheet);
  el.sheet.addEventListener('click', function (e) { if (e.target === el.sheet) closeSheet(); });
  el.newAdd.addEventListener('click', submitSheetName);
  el.newName.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitSheetName(); } });
  function submitSheetName() {
    var name = (el.newName.value || '').trim();
    if (sheetMode === 'name') {
      var cb = nameCb; nameCb = null;
      if (!name) { el.newName.focus(); return; }
      closeSheet();
      if (cb) cb(name);
    } else {
      if (!name) { el.newName.focus(); return; }
      var p = { id: newId(), name: name, items: [] };
      playlists.push(p);
      if (pendingAdd) p.items.push(pendingAdd);
      savePlaylists();
      closeSheet();
      toast('اتعملت «' + name + '»');
      if (view === 'playlists') renderPlaylistsView();
      if (view === 'playlist') renderPlaylistView();
    }
  }

  el.playBtn.addEventListener('click', togglePlay);
  el.nextBtn.addEventListener('click', function () { next(false); });
  el.prevBtn.addEventListener('click', prev);
  el.shuffleBtn.addEventListener('click', function () {
    shuffle = !shuffle; saveState(); updateNow();
    toast(shuffle ? 'عشوائي شغال' : 'عشوائي مقفول');
  });
  el.repeatBtn.addEventListener('click', function () {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    saveState(); updateNow();
    toast(repeat === 'off' ? 'التكرار مقفول' : repeat === 'all' ? 'تكرار القائمة' : 'تكرار الأغنية');
  });
  el.favBtn.addEventListener('click', function () {
    if (!current) return;
    var fav = pl('fav');
    if (!fav) return;
    var i = fav.items.findIndex(function (x) { return x.id === current.id; });
    if (i === -1) { fav.items.push(current); toast('اتضافت في المفضلة'); }
    else { fav.items.splice(i, 1); toast('اتشالت من المفضلة'); }
    savePlaylists(); updateNow();
    if (view === 'playlist' && openPlId === 'fav') renderPlaylistView();
  });
  el.dlBtn.addEventListener('click', function (e) {
    if (!current) { e.preventDefault(); return; }
    e.preventDefault();
    download(current);
  });

  el.seek.addEventListener('input', function () {
    seeking = true;
    var d = audio.duration || 0;
    if (d) el.tCur.textContent = fmt(d * el.seek.value / 1000);
  });
  el.seek.addEventListener('change', function () {
    var d = audio.duration || 0;
    if (d) { try { audio.currentTime = d * el.seek.value / 1000; } catch (e) {} }
    seeking = false;
    saveState();
  });

  audio.addEventListener('loadedmetadata', function () {
    el.tDur.textContent = fmt(audio.duration);
    if (pendingSeek != null) {
      try { audio.currentTime = Math.min(pendingSeek, (audio.duration || pendingSeek) - 1); } catch (e) {}
      pendingSeek = null;
    }
  });
  audio.addEventListener('timeupdate', function () {
    var d = audio.duration || 0;
    if (!seeking && d) {
      el.seek.value = String(Math.round(audio.currentTime / d * 1000));
      el.tCur.textContent = fmt(audio.currentTime);
      el.tDur.textContent = fmt(d);
    }
    if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && d) {
      try {
        navigator.mediaSession.setPositionState({
          duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1
        });
      } catch (e) {}
    }
    saveStateSoon();
  });
  audio.addEventListener('play', function () { setPlayIcon(true); });
  audio.addEventListener('pause', function () { setPlayIcon(false); });
  audio.addEventListener('ended', function () { next(true); });
  audio.addEventListener('error', function () {
    if (!audio.src) return;
    toast('المصدر مش راضي يشغّل الملف، جرّب نتيجة تانية');
    setPlayIcon(false);
  });

  function seedPlaylists() {
    fetch('playlists.json', { cache: 'no-cache' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      if (!d || !Array.isArray(d.playlists)) return;
      var changed = false;
      d.playlists.forEach(function (p) {
        if (!p || !p.name || !Array.isArray(p.items)) return;
        var exists = playlists.some(function (x) { return x.name === p.name; });
        if (exists) return;
        playlists.push({
          id: newId(), name: String(p.name),
          items: p.items.filter(function (i) { return i && i.id && i.title; })
        });
        changed = true;
      });
      if (changed) {
        savePlaylists();
        if (view === 'playlists') renderPlaylistsView();
        toast('اتضافت قوائم من ملف playlists.json');
      }
    }).catch(function () {});
  }

  /* ================= boot ================= */
  var CHIPS = ['عمرو دياب', 'The Weeknd', 'قرآن كريم', 'Drake', 'lofi study', 'تامر حسني', 'بيانو هادي', 'Avicii'];

  function chipHtml(list) {
    return list.map(function (c) { return '<button class="chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
  }

  function boot() {
    loadPlaylists();
    var st = loadState();
    initMediaSession();
    setPlayIcon(false);

    el.chips.innerHTML = chipHtml(CHIPS);
    el.welcomeChips.innerHTML = chipHtml(CHIPS);
    document.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-chip]');
      if (!chip) return;
      el.q.value = chip.dataset.chip;
      el.qclear.hidden = false;
      runSearch(chip.dataset.chip);
    });

    seedPlaylists();
    fetch('songs.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('manifest'); return r.json(); })
      .then(function (data) {
        localSongs = (data.songs || []).filter(function (s) { return s && s.id && s.file; });
        localSongs.forEach(function (s) { localById[s.id] = s; });
        el.count.textContent = 'بحث لايف + ' + localSongs.length + ' أغنية محفوظة';
        renderLibrary();
        if (st.track && st.track.id) {
          var t = st.track;
          current = t;
          pendingSeek = st.t || null;
          audio.src = t.stream;
          setMeta(t);
          updateNow();
          if (pendingSeek) el.tCur.textContent = fmt(pendingSeek);
        }
        showView('search');
      })
      .catch(function () {
        el.count.textContent = 'تعذر تحميل المكتبة المحلية';
      });

    showView('search');
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) saveState(); });
  window.addEventListener('pagehide', saveState);

  boot();
})();
