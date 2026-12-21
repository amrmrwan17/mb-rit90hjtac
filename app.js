/* MRWAN.AI · audio — cover-as-screen, feeling search, floating layout */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var APP = 'MarwanMusic';
  var K = { pl: 'mb_playlists_v3', st: 'mb_state_v3' };

  var localSongs = [], playlists = [];
  var tracks = [], idx = 0, current = null, playing = false;
  var shuffle = false, repeat = 'off';
  var seeking = false, pendingSeek = null, nameCb = null;
  var searchSeq = 0, searchTimer = null, focusTimer = null, ambFlip = 0, seenMap = null, pending = 0;

  var audio = new Audio();
  audio.preload = 'none';
  window.__audio = audio;

  var THEMES = ['night', 'terminal', 'paper', 'amber', 'mono'];
  var theme = 'night', extras = false;

  var el = {
    q: $('#q'), qclear: $('#qclear'), chips: $('#chips'), orbit: $('#orbit'),
    heroArt: $('#heroArt'), heroImg: $('#heroImg'), heroPh: $('#heroPh'),
    heroTitle: $('#heroTitle'), heroMeta: $('#heroMeta'), status: $('#statusLine'),
    amb0: $('#amb0'), amb1: $('#amb1'),
    tCur: $('#tCur'), tDur: $('#tDur'), seek: $('#seek'),
    shuffleBtn: $('#shuffleBtn'), prevBtn: $('#prevBtn'), playBtn: $('#playBtn'),
    nextBtn: $('#nextBtn'), repeatBtn: $('#repeatBtn'),
    favBtn: $('#favBtn'), addBtn: $('#addBtn'), dlBtn: $('#dlBtn'), srcChip: $('#srcChip'),
    lyrics: $('#lyrics'), lyCur: $('#lyCur'), lyNext: $('#lyNext'), viz: $('#viz'), list: $('#list'),
    plBtn: $('#plBtn'), sheet: $('#sheet'), sheetList: $('#sheetList'),
    thBtn: $('#thBtn'), set: $('#set'), setClose: $('#setClose'), exTg: $('#exTg'),
    sheetClose: $('#sheetClose'), newName: $('#newName'), newAdd: $('#newAdd')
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
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div'); t.id = 'toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);background:#22252f;color:#f2f4f8;' +
        'padding:9px 16px;border-radius:20px;font-size:13px;z-index:80;transition:opacity .25s;pointer-events:none;max-width:86vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.style.opacity = '1';
    clearTimeout(t._h); t._h = setTimeout(function () { t.style.opacity = '0'; }, 1900);
  }
  var AR_DIAC = /[\u064B-\u0652\u0670\u0640]/g;
  function norm(s) {
    s = String(s || '').toLowerCase().replace(AR_DIAC, '');
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
    s = s.replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  function stripAl(s) { return s.replace(/(^|\s)ال(?=\S)/g, '$1'); }
  var FRANCO = { '2': 'a', '3': 'a', '4': 'th', '5': 'kh', '6': 't', '7': 'h', '8': 'gh', '9': 's' };
  function francoToLatin(s) { return s.replace(/[23456789]/g, function (d) { return FRANCO[d]; }); }
  var AR2LAT = { 'ا': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh',
    'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh',
    'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'o', 'ي': 'i', 'ى': 'a', 'ة': 'a', 'ء': '' };
  function arabicToLatin(s) {
    var o = ''; for (var i = 0; i < s.length; i++) o += (AR2LAT[s[i]] !== undefined ? AR2LAT[s[i]] : s[i]);
    return o.replace(/\s+/g, ' ').trim();
  }
  function variants(q) {
    var out = [];
    function add(v) { v = String(v || '').trim(); if (v.length > 1 && out.indexOf(v) === -1) out.push(v); }
    var raw = String(q || '').trim();
    add(raw); var n = norm(raw); add(n); add(stripAl(n));
    if (/[0-9]/.test(raw)) add(francoToLatin(raw));
    if (/[\u0600-\u06FF]/.test(raw)) add(arabicToLatin(n));
    return out.slice(0, 4);
  }
  function parseLen(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    var s = String(v).trim();
    if (s.indexOf(':') !== -1) { var p = s.split(':').map(Number), t = 0; for (var i = 0; i < p.length; i++) t = t * 60 + (p[i] || 0); return t; }
    return parseFloat(s) || 0;
  }
  function artStyle(seed) {
    var h = 0, str = String(seed || 'x');
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    var a = Math.abs(h) % 360, b = (a + 48) % 360;
    return 'background:linear-gradient(140deg,hsl(' + a + ',55%,34%),hsl(' + b + ',60%,13%))';
  }
  function initials(title) {
    var w = String(title || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '♪';
    var s = w[0].slice(0, 1); if (w.length > 1) s += w[1].slice(0, 1);
    return s.toUpperCase();
  }
  var BAD_TITLE = ['cover', 'remix', 'type beat', 'mashup', 'sped up', 'slowed', 'nightcore', 'instrumental',
    'karaoke', 'tribute', '8d', 'reverb', 'reaction', 'bootleg', 'live at'];
  function priority(t) { return t.src === 'local' ? 3 : t.src === 'audius' ? 2 : t.src === 'archive' ? 1 : 0; }
  function dedupeKey(t) {
    return norm(t.title).replace(/[^a-z0-9\u0600-\u06ff]/g, '') + '|' + norm(t.artist).replace(/[^a-z0-9\u0600-\u06ff]/g, '');
  }
  function scoreOf(t, qs) {
    var title = norm(t.title), artist = norm(t.artist), best = 0, all = qs.join(' ');
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i]; if (!q) continue;
      var s = 0;
      if (title === q) s = 105; else if (title.indexOf(q) === 0) s = 82; else if (title.indexOf(q) !== -1) s = 60;
      if (artist === q) s = Math.max(s, 95); else if (artist.indexOf(q) !== -1) s = Math.max(s, 70);
      var toks = q.split(' ').filter(Boolean);
      if (toks.length > 1) {
        var hit = 0;
        for (var j = 0; j < toks.length; j++) if (title.indexOf(toks[j]) !== -1 || artist.indexOf(toks[j]) !== -1) hit++;
        s = Math.max(s, Math.round(60 * hit / toks.length));
      }
      best = Math.max(best, s);
    }
    if (best) best += priority(t) * 5;
    for (var b = 0; b < BAD_TITLE.length; b++) {
      if (title.indexOf(BAD_TITLE[b]) !== -1 && all.indexOf(BAD_TITLE[b]) === -1) { best -= 38; break; }
    }
    return best;
  }
  function fetchJSON(url, ms) {
    var c = new AbortController(); var id = setTimeout(function () { c.abort(); }, ms || 8000);
    return fetch(url, { signal: c.signal, mode: 'cors' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) { clearTimeout(id); return j; }, function (e) { clearTimeout(id); throw e; });
  }

  /* ---------------- feelings ---------------- */
  var FEELINGS = [
    { label: 'هادي', q: 'lofi chill calm mix', k: ['هادي', 'هادية', 'هدوء', 'رايق', 'روقان', 'مريح', 'chill', 'calm', 'relax', 'lofi', 'quiet'] },
    { label: 'طاقة', q: 'upbeat party hits', k: ['طاقة', 'حماس', 'ترفع', 'مزاج', 'فرح', 'نشاط', 'رقص', 'party', 'hype', 'energy', 'workout', 'gym'] },
    { label: 'حزين', q: 'sad emotional songs', k: ['حزين', 'زعلان', 'زعل', 'مكتئب', 'دموع', 'sad', 'cry', 'emotional'] },
    { label: 'تركيز', q: 'lofi study beats focus', k: ['دراسة', 'مذاكرة', 'تركيز', 'study', 'focus', 'exam', 'concentrate'] },
    { label: 'قرآن', q: 'quran recitation', k: ['قرآن', 'قران', 'تلاوة', 'quran', 'surah', 'tilawa', 'اذكار'] },
    { label: 'ليل', q: 'late night chill ambient', k: ['ليل', 'نوم', 'سهر', 'sleep', 'night', 'midnight'] },
    { label: 'صباح', q: 'morning acoustic playlist', k: ['صباح', 'فطار', 'morning', 'sunrise'] },
    { label: 'راب', q: 'rap hip hop hits', k: ['راب', 'رابري', 'rap', 'hip hop', 'hiphop', 'تراب'] }
  ];
  var CHIP_LABELS = ['هادي', 'طاقة', 'حزين', 'تركيز', 'قرآن', 'ليل', 'صباح', 'The Weeknd', 'عمرو دياب'];
  function interpret(q) {
    var n = norm(q), best = null;
    for (var i = 0; i < FEELINGS.length; i++) {
      var f = FEELINGS[i];
      for (var j = 0; j < f.k.length; j++) {
        if (n.indexOf(norm(f.k[j])) !== -1) { best = f; break; }
      }
      if (best) break;
    }
    return best;
  }

  /* ---------------- sources ---------------- */
  function localTrack(s) {
    return { id: 'local:' + s.id, src: 'local', kind: 'local', title: s.title, artist: s.artist,
      duration: s.duration, cover: s.cover || '', coverBig: s.cover || '', stream: s.file, file: s.file };
  }
  function localTracks() { return localSongs.map(localTrack); }
  function audiusSearch(q) {
    var u = 'https://api.audius.co/v1/tracks/search?query=' + encodeURIComponent(q) + '&app_name=' + APP + '&limit=12';
    return fetchJSON(u, 7000).then(function (d) {
      return (d.data || []).filter(function (t) { return t && t.id; }).map(function (t) {
        var a = t.artwork || {};
        return { id: 'au:' + t.id, src: 'audius', kind: 'full', title: t.title || '',
          artist: (t.user && t.user.name) || '', duration: Math.round(t.duration || 0),
          cover: a['150x150'] || a['480x480'] || '', coverBig: a['480x480'] || a['150x150'] || '',
          stream: 'https://api.audius.co/v1/tracks/' + t.id + '/stream?app_name=' + APP };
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
          var files = (row.meta.files || []).filter(function (f) { return (f.name || '').toLowerCase().slice(-4) === '.mp3'; });
          if (!files.length) return;
          var f = files.filter(function (x) { return parseLen(x.length) >= 60; })[0] || files[0];
          var md = row.meta.metadata || {};
          var cr = md.creator || row.doc.creator || 'أرشيف الإنترنت';
          if (Array.isArray(cr)) cr = cr[0];
          var path = String(f.name).split('/').map(encodeURIComponent).join('/');
          out.push({ id: 'ar:' + row.doc.identifier + ':' + f.name, src: 'archive', kind: 'full',
            title: String(f.title || row.doc.title || f.name), artist: String(cr),
            duration: Math.round(parseLen(f.length)), cover: '', coverBig: '',
            stream: 'https://archive.org/download/' + row.doc.identifier + '/' + path });
        });
        return out;
      });
    });
  }

  /* ---------------- storage ---------------- */
  function loadPlaylists() {
    try { playlists = JSON.parse(localStorage.getItem(K.pl) || '[]') || []; } catch (e) { playlists = []; }
    if (!Array.isArray(playlists)) playlists = [];
    playlists.forEach(function (p) { if (!Array.isArray(p.items)) p.items = []; });
    if (!playlists.some(function (p) { return p.id === 'fav'; })) {
      playlists.unshift({ id: 'fav', name: 'المفضلة', items: [], fixed: true });
    }
  }
  function savePlaylists() { try { localStorage.setItem(K.pl, JSON.stringify(playlists)); } catch (e) {} }
  function saveState() {
    try { localStorage.setItem(K.st, JSON.stringify({ track: current, t: audio.currentTime || 0, shuffle: shuffle, repeat: repeat })); } catch (e) {}
  }
  var saveTimer = null;
  function saveStateSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 1500); }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(K.st) || '{}') || {};
      shuffle = !!s.shuffle; repeat = (s.repeat === 'all' || s.repeat === 'one') ? s.repeat : 'off';
      return s;
    } catch (e) { return {}; }
  }
  function pl(id) { for (var i = 0; i < playlists.length; i++) if (playlists[i].id === id) return playlists[i]; return null; }
  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------------- render ---------------- */
  function setAmbient(t) {
    var src = t && (t.coverBig || t.cover);
    var next = ambFlip ? el.amb0 : el.amb1, prev = ambFlip ? el.amb1 : el.amb0;
    if (!src) { el.amb0.classList.remove('on'); el.amb1.classList.remove('on'); return; }
    if (next.getAttribute('src') !== src) next.setAttribute('src', src);
    next.classList.add('on'); prev.classList.remove('on');
    ambFlip = ambFlip ? 0 : 1;
  }

  function renderOrbit() {
    if (!el.list) return;
    var frag = '';
    for (var j = 0; j < tracks.length; j++) {
      var t = tracks[j];
      var on = j === idx ? ' on' : '';
      var art = t.cover
        ? '<img src="' + esc(t.cover) + '" alt="">'
        : '<span class="ph" style="' + artStyle(t.title + t.artist) + '">' + esc(initials(t.title)) + '</span>';
      frag += '<button class="trow' + on + '" data-j="' + j + '">' +
        '<span class="th-art">' + art + '</span>' +
        '<span class="th-main"><span class="th-t">' + esc(t.title) + '</span>' +
        '<span class="th-a">' + esc(t.artist || '') + '</span></span>' +
        '<span class="th-d">' + fmt(t.duration) + '</span></button>';
    }
    el.list.innerHTML = frag || '<p class="empty">مفيش نتايج — جرّب اسم تاني أو إحساس</p>';
    var cur = el.list.querySelector('.trow.on');
    if (cur) { try { cur.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }

  function render() {
    var t = tracks[idx];
    if (t) {
      if (t.cover) { el.heroImg.src = t.cover; el.heroImg.hidden = false; el.heroPh.hidden = true; }
      else {
        el.heroImg.hidden = true; el.heroPh.hidden = false;
        el.heroPh.style.cssText = artStyle(t.title + t.artist);
        el.heroPh.textContent = initials(t.title);
      }
      el.heroTitle.textContent = t.title;
      if (window.__moodId !== t.id) {
        window.__moodId = t.id;
        accentFromArt(t.coverBig || t.cover);
        loadLyrics(t);
      }
      el.heroMeta.textContent = (t.artist || '') + ' · ' + fmt(t.duration);
      if (!current || current.id !== t.id) {
        el.tCur.textContent = '0:00';
        el.tDur.textContent = fmt(t.duration || 0);
        el.seek.value = '0';
      }
      setAmbient(t);
    } else {
      el.heroImg.hidden = true; el.heroPh.hidden = false;
      el.heroPh.style.cssText = 'background:linear-gradient(140deg,#1b2030,#0b0d12)';
      el.heroPh.textContent = '♪';
      el.heroTitle.textContent = 'دوّر على أي حاجة';
      el.heroMeta.textContent = 'اكتب إحساس أو اسم أغنية فوق';
      setAmbient(null);
    }
    renderOrbit();
    updatePlayerUI();
  }

  function updatePlayerUI() {
    var t = current;
    if (t) {
      var label = t.src === 'local' ? 'LOCAL' : t.src === 'audius' ? 'AUDIUS' : 'ARCHIVE';
      el.srcChip.textContent = label;
      if (tracks[idx] && tracks[idx].id === t.id) el.tDur.textContent = fmt(audio.duration || t.duration);
      var fav = pl('fav');
      el.favBtn.classList.toggle('on', !!(fav && fav.items.some(function (x) { return x.id === t.id; })));
    } else {
      el.srcChip.textContent = '';
      el.favBtn.classList.remove('on');
    }
    el.shuffleBtn.classList.toggle('on', shuffle);
    el.repeatBtn.classList.toggle('on', repeat !== 'off');
    el.repeatBtn.querySelector('use').setAttribute('href', repeat === 'one' ? '#i-repeat1' : '#i-repeat');
  }

  function setPlayIcon(p) {
    playing = p;
    el.playBtn.innerHTML = '<svg class="ic"><use href="#i-' + (p ? 'pause' : 'play') + '"/></svg>';
    el.playBtn.setAttribute('aria-label', p ? 'إيقاف مؤقت' : 'تشغيل');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = p ? 'playing' : 'paused';
  }

  function status(kind, text) {
    if (kind === 'loading') el.status.innerHTML = '<span class="dot"></span>' + (text || 'بتحمّل…');
    else el.status.textContent = text || '';
  }

  /* ---------------- playback ---------------- */
  function setMeta(t) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist || '', album: 'MRWAN.AI',
        artwork: t.coverBig ? [{ src: t.coverBig, sizes: '400x400', type: 'image/jpeg' }] : []
      });
    } catch (e) {}
  }
  function loadTrack(t, autoplay, startAt) {
    if (!t) return;
    current = t;
    pendingSeek = (typeof startAt === 'number' && startAt > 0) ? startAt : null;
    try { audio.crossOrigin = (t.src === 'local' || t.src === 'audius') ? 'anonymous' : null; } catch (e) {}
    window.__corsTries = 0;
    vizZero = 0;
    audio.src = t.stream;
    setMeta(t);
    loadLyrics(t);
    accentFromArt(t.coverBig || t.cover);
    if (autoplay) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { toast('دوس تشغيل عشان الصوت يبدأ'); });
    }
    updatePlayerUI(); saveState();
  }
  function playFocused() { var t = tracks[idx]; if (t) loadTrack(t, true); }
  function togglePlay() {
    var ft = tracks[idx];
    if (!current || (ft && current.id !== ft.id)) { playFocused(); return; }
    if (audio.paused) { if (!audio.src) loadTrack(current, true); else audio.play().catch(function () {}); }
    else audio.pause();
  }
  function step(d) {
    if (!tracks.length) return;
    if (shuffle && tracks.length > 1) {
      var i = idx, guard = 0;
      do { i = Math.floor(Math.random() * tracks.length); guard++; } while (i === idx && guard < 30);
      idx = i;
    } else {
      idx = idx + d;
      if (idx < 0) idx = repeat === 'off' ? 0 : tracks.length - 1;
      if (idx >= tracks.length) idx = repeat === 'off' ? tracks.length - 1 : 0;
    }
    render();
    if (playing) loadTrack(tracks[idx], true);
  }
  function focus(i) {
    if (!tracks.length) return;
    if (i < 0) i = 0;
    if (i > tracks.length - 1) i = tracks.length - 1;
    if (i === idx) return;
    idx = i;
    render();
    clearTimeout(focusTimer);
    if (playing) focusTimer = setTimeout(function () { loadTrack(tracks[idx], true); }, 550);
  }

  function download(t) {
    if (!t) return;
    if (t.src === 'local' || t.file) {
      var a = document.createElement('a'); a.href = t.stream;
      a.download = (t.file || '').split('/').pop() || 'song.mp3';
      document.body.appendChild(a); a.click(); a.remove(); return;
    }
    toast('بنجهّز التحميل…');
    fetch(t.stream, { mode: 'cors' }).then(function (r) { if (!r.ok) throw 0; return r.blob(); })
      .then(function (b) {
        var url = URL.createObjectURL(b), a = document.createElement('a');
        a.href = url; a.download = (t.artist ? t.artist + ' - ' : '') + (t.title || 'track') + '.mp3';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      }).catch(function () { window.open(t.stream, '_blank'); toast('فتحت الملف في تاب جديد'); });
  }

  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var ms = navigator.mediaSession;
    function safe(a, fn) { try { ms.setActionHandler(a, fn); } catch (e) {} }
    safe('play', function () { audio.play().catch(function () {}); });
    safe('pause', function () { audio.pause(); });
    safe('previoustrack', function () { step(-1); });
    safe('nexttrack', function () { step(1); });
    safe('seekbackward', function (d) { audio.currentTime = Math.max(0, audio.currentTime - ((d && d.seekOffset) || 10)); });
    safe('seekforward', function (d) { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + ((d && d.seekOffset) || 10)); });
    safe('seekto', function (d) { if (d && typeof d.seekTime === 'number') audio.currentTime = d.seekTime; });
    safe('stop', function () { audio.pause(); });
  }

  /* ---------------- search ---------------- */
  function applyResults(qs) {
    var list = Array.from(seenMap.values());
    list.forEach(function (t) { t._s = scoreOf(t, qs); });
    list = list.filter(function (t) { return t._s >= 20; }).sort(function (a, b) { return b._s - a._s; });
    tracks = list.slice(0, 30);
    if (idx > tracks.length - 1) idx = 0;
    render();
  }

  function runSearch(raw) {
    var q = String(raw || '').trim();
    el.qclear.hidden = !q;
    if (q.length < 2) { tracks = localTracks(); idx = 0; status('', ''); render(); return; }
    var feel = interpret(q);
    var base = feel ? feel.q : q;
    var qs = variants(base).concat(variants(q)).filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 4);
    var seq = ++searchSeq;
    seenMap = new Map();
    var localHits = localTracks().filter(function (t) { return scoreOf(t, qs) >= 20; });
    localHits.forEach(function (t) { seenMap.set(dedupeKey(t), t); });
    pending = 4;
    status('loading', feel ? 'بتحمّل · ' + feel.label : 'بتحمّل…');
    applyResults(qs);
    function done() {
      if (seq !== searchSeq) return;
      pending--;
      if (pending <= 0) {
        status('', tracks.length ? (feel ? feel.label + ' · ' : '') + tracks.length + ' نتيجة' : 'مفيش نتايج — جرّب إحساس تاني');
      }
    }
    function push(items) {
      if (seq !== searchSeq) return;
      items.forEach(function (t) {
        var k = dedupeKey(t), p = seenMap.get(k);
        if (!p || priority(t) > priority(p)) seenMap.set(k, t);
      });
      applyResults(qs);
    }
    [audiusSearch(qs[0]), archiveSearch(qs[0]),
     audiusSearch(qs[1] || qs[0]), archiveSearch(qs[1] || qs[0])].forEach(function (p) {
      p.then(push, function () {}).then(done, done);
    });
  }

  /* ---------------- sheet ---------------- */
  function openSheet() {
    el.newName.value = '';
    el.newAdd.textContent = 'إنشاء';
    el.sheetList.innerHTML = playlists.map(function (p) {
      return '<li class="row">' +
        '<div class="r-main"><p class="r-title">' + esc(p.name) + '</p>' +
        '<p class="r-sub">' + p.items.length + ' أغنية</p></div>' +
        '<button class="iconbtn small" data-open="' + esc(p.id) + '" aria-label="افتح">▶</button>' +
        '<button class="iconbtn small" data-addto="' + esc(p.id) + '" aria-label="أضف">＋</button></li>';
    }).join('');
    el.sheet.hidden = false;
  }
  function closeSheet() { el.sheet.hidden = true; }


  /* ---------------- mood: accent colour from the artwork ---------------- */
  var accToken = 0;
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), h = 0, s = 0, l = (mx + mn) / 2;
    var d = mx - mn;
    if (d) {
      s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function accentFromArt(src) {
    if (!src) return;
    var token = ++accToken;
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      if (token !== accToken) return;
      try {
        var c = document.createElement('canvas');
        c.width = c.height = 24;
        var x = c.getContext('2d');
        x.drawImage(img, 0, 0, 24, 24);
        var d = x.getImageData(0, 0, 24, 24).data;
        var buckets = {}, best = null, bestScore = -1;
        for (var i = 0; i < d.length; i += 4) {
          var r = d[i], g = d[i + 1], b = d[i + 2];
          var hsl = rgb2hsl(r, g, b);
          if (hsl[1] < .22 || hsl[2] < .18 || hsl[2] > .93) continue;
          var k = Math.round(hsl[0] / 12);
          var e = buckets[k] || (buckets[k] = { n: 0, r: 0, g: 0, b: 0, h: hsl[0], s: hsl[1] });
          e.n++; e.r += r; e.g += g; e.b += b; e.s += hsl[1];
        }
        for (var kk in buckets) {
          var q = buckets[kk];
          var sc = q.n * (0.5 + q.s / q.n);
          if (sc > bestScore) { bestScore = sc; best = q; }
        }
        if (!best) return;
        var hsl2 = rgb2hsl(best.r / best.n, best.g / best.n, best.b / best.n);
        var h = hsl2[0], s = Math.min(.95, Math.max(.55, hsl2[1])), l = Math.min(.72, Math.max(.56, hsl2[2]));
        var col = 'hsl(' + Math.round(h) + ' ' + Math.round(s * 100) + '% ' + Math.round(l * 100) + '%)';
        window.__acc = col;
        if (theme === 'night') document.documentElement.style.setProperty('--g', col);
      } catch (err) { /* tainted canvas or CORS image: keep the current accent */ }
    };
    img.src = src;
  }

  /* ---------------- synced lyrics ---------------- */
  var lyToken = 0, lyLines = [], lyPlain = '', lyIdx = -2;
  function cleanTitle(s) {
    return String(s || '')
      .replace(/\((?:official|lyrics?|audio|video|hd|hq|remaster(?:ed)?)[^)]*\)/gi, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\s*[-–]\s*(?:official|lyrics?|audio|video).*$/i, '')
      .trim();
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
  function hideLyrics() { lyLines = []; lyPlain = ''; lyIdx = -2; if (el.lyrics) el.lyrics.hidden = true; }
  function paintLyrics() {
    if (!el.lyrics) return;
    if (lyLines.length) {
      var i = 0;
      for (var k = 0; k < lyLines.length; k++) { if (lyLines[k].t <= (audio.currentTime || 0) + .25) i = k; else break; }
      if (i === lyIdx) return;
      lyIdx = i;
      el.lyCur.textContent = lyLines[i].s;
      el.lyNext.textContent = lyLines[i + 1] ? lyLines[i + 1].s : '';
      el.lyrics.hidden = false;
    } else if (lyPlain) {
      if (lyIdx === -1) return;
      lyIdx = -1;
      var rows = lyPlain.split(/\n/).filter(function (x) { return x.trim(); }).slice(0, 4);
      el.lyCur.textContent = rows[0] || '';
      el.lyNext.textContent = rows.slice(1).join(' · ');
      el.lyrics.hidden = !rows.length;
    } else {
      el.lyrics.hidden = true;
    }
  }
  function loadLyrics(t) {
    var token = ++lyToken;
    hideLyrics();
    if (!extras) return;
    if (!t || !t.title) return;
    var title = cleanTitle(t.title), artist = String(t.artist || '').split('·')[0].trim();
    var dur = Math.round(t.duration || 0);
    function ok() { if (token === lyToken) paintLyrics(); }
    function plain() {
      if (token !== lyToken) return;
      fetch('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(title))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (token !== lyToken) return;
          if (d && d.lyrics && d.lyrics.trim()) { lyPlain = d.lyrics.trim(); lyIdx = -2; ok(); }
          else hideLyrics();
        }).catch(function () { if (token === lyToken) hideLyrics(); });
    }
    function search() {
      if (token !== lyToken) return;
      fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(title + ' ' + artist))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (arr) {
          if (token !== lyToken) return;
          var pick = null;
          (arr || []).forEach(function (x) {
            if (pick || !x || !x.syncedLyrics) return;
            if (dur && x.duration && Math.abs(x.duration - dur) > 25) return;
            pick = x;
          });
          if (pick) { lyLines = parseLrc(pick.syncedLyrics); if (lyLines.length) { ok(); return; } }
          plain();
        }).catch(function () { if (token === lyToken) plain(); });
    }
    fetch('https://lrclib.net/api/get?artist_name=' + encodeURIComponent(artist) +
      '&track_name=' + encodeURIComponent(title) + (dur ? '&duration=' + dur : ''))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (token !== lyToken) return;
        var syn = d && d.syncedLyrics;
        if (syn) { lyLines = parseLrc(syn); if (lyLines.length) { ok(); return; } }
        search();
      }).catch(function () { if (token === lyToken) search(); });
  }

  /* ---------------- real audio visualiser (Web Audio analyser) ---------------- */
  var actx = null, analyser = null, vizBuf = null, vizRaf = 0, vizDead = false, vizZero = 0, vizCtx = null, vizStream = null;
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
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = .72;
      node.connect(analyser);
      vizBuf = new Uint8Array(analyser.frequencyBinCount);
      vizCtx = el.viz.getContext('2d');
      return true;
    } catch (e) { analyser = null; window.__vizErr = String(e && e.message || e); return false; }
  }
  function vizHide() {
    if (el.viz) el.viz.hidden = true;
    if (vizRaf) { clearTimeout(vizRaf); vizRaf = 0; }
  }
  function vizOff() { vizDead = true; vizHide(); }
  function vizFrame() {
    vizRaf = 0;
    if (!analyser || vizDead) return;
    analyser.getByteFrequencyData(vizBuf);
    var peak = 0;
    for (var i = 0; i < vizBuf.length; i++) if (vizBuf[i] > peak) peak = vizBuf[i];
    window.__vizPeak = peak;
    if (!peak) {
      vizZero++;
      if (vizZero > 20 && el.viz && !el.viz.hidden) el.viz.hidden = true;
    } else {
      vizZero = 0;
      if (el.viz && el.viz.hidden) el.viz.hidden = false;
    }
    var w = el.viz.clientWidth, h = el.viz.clientHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (el.viz.width !== Math.round(w * dpr) || el.viz.height !== Math.round(h * dpr)) {
      el.viz.width = Math.round(w * dpr); el.viz.height = Math.round(h * dpr);
    }
    var g = vizCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    var n = 32, bw = w / n, css = getComputedStyle(document.documentElement).getPropertyValue('--g').trim() || '#3dff9a';
    for (var b = 0; b < n; b++) {
      var v = vizBuf[b] / 255;
      var bh = Math.max(1.5, v * v * (h - 2));
      g.fillStyle = css;
      g.globalAlpha = .25 + v * .75;
      g.fillRect(b * bw + bw * .22, h - bh, bw * .56, bh);
    }
    g.globalAlpha = 1;
    if (!audio.paused) vizRaf = setTimeout(vizFrame, 50);
  }
  function vizStart() {
    if (!extras || vizDead || !el.viz) return;
    var tries = 0;
    (function attempt() {
      if (vizDead || !el.viz || audio.paused) return;
      if (audio.readyState < 2) { if (tries++ < 12) setTimeout(attempt, 700); return; }
      if (!vizInit()) {
        if (window.__vizErr && window.__vizErr.indexOf('cross-origin') > -1) { vizHide(); return; }
        if (tries++ < 12) { setTimeout(attempt, 700); return; }
        vizHide();
        return;
      }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      el.viz.hidden = false;
      if (!vizRaf) vizRaf = setTimeout(vizFrame, 50);
    })();
  }

  /* ---------------- gestures ---------------- */
  (function gestures() {
    var sx = 0, sy = 0, dx = 0, active = false, moved = false;
    document.addEventListener('pointerdown', function (e) {
      if (e.target.closest('#dock,#topbar,.sheet,.feeling,button,input,a,.chips')) return;
      if (e.cancelable) e.preventDefault();
      active = true; moved = false; sx = e.clientX; sy = e.clientY; dx = 0;
      el.orbit.style.transition = 'none';
    });
    document.addEventListener('pointermove', function (e) {
      if (!active) return;
      dx = e.clientX - sx;
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - sy)) { moved = true; e.preventDefault(); }
      if (moved) el.orbit.style.transform = 'translateX(' + (dx * 0.45) + 'px)';
    });
    function end() {
      if (!active) return;
      active = false;
      el.orbit.style.transition = '';
      el.orbit.style.transform = '';
      if (Math.abs(dx) > 42) { focus(idx + (dx > 0 ? -1 : 1)); window.__swiped = Date.now(); }
      dx = 0;
    }
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    el.orbit.addEventListener('click', function (e) {
      var sat = e.target.closest('.sat');
      if (sat && !moved) { focus(parseInt(sat.dataset.j, 10)); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    });
  })();

  /* ---------------- events ---------------- */
  el.q.addEventListener('input', function () {
    el.qclear.hidden = !el.q.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { runSearch(el.q.value); }, 650);
  });
  el.q.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); runSearch(el.q.value); el.q.blur(); }
  });
  el.qclear.addEventListener('click', function () { el.q.value = ''; el.qclear.hidden = true; runSearch(''); el.q.focus(); });

  el.chips.innerHTML = CHIP_LABELS.map(function (c) {
    return '<button class="chip" data-chip="' + esc(c) + '">' + esc(c) + '</button>';
  }).join('');
  el.chips.addEventListener('click', function (e) {
    var c = e.target.closest('[data-chip]'); if (!c) return;
    el.q.value = c.dataset.chip; el.qclear.hidden = false;
    runSearch(c.dataset.chip);
  });

  el.playBtn.addEventListener('click', togglePlay);
  el.nextBtn.addEventListener('click', function () { step(1); });
  el.prevBtn.addEventListener('click', function () { step(-1); });
  el.heroArt.addEventListener('click', function () {
    if (window.__swiped && Date.now() - window.__swiped < 500) return;
    if (current && tracks[idx] && current.id === tracks[idx].id) togglePlay();
    else playFocused();
  });
  el.shuffleBtn.addEventListener('click', function () {
    shuffle = !shuffle; saveState(); updatePlayerUI(); toast(shuffle ? 'عشوائي شغال' : 'عشوائي مقفول');
  });
  el.repeatBtn.addEventListener('click', function () {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    saveState(); updatePlayerUI();
    toast(repeat === 'off' ? 'التكرار مقفول' : repeat === 'all' ? 'تكرار' : 'تكرار الأغنية');
  });
  el.favBtn.addEventListener('click', function () {
    var t = current || tracks[idx]; if (!t) return;
    var fav = pl('fav'); if (!fav) return;
    var i = fav.items.findIndex(function (x) { return x.id === t.id; });
    if (i === -1) { fav.items.push(t); toast('اتضافت في المفضلة'); } else { fav.items.splice(i, 1); toast('اتشالت'); }
    savePlaylists(); updatePlayerUI();
  });
  el.addBtn.addEventListener('click', openSheet);
  el.plBtn.addEventListener('click', openSheet);
  el.dlBtn.addEventListener('click', function () { download(current || tracks[idx]); });

  el.sheet.addEventListener('click', function (e) {
    if (e.target === el.sheet) return closeSheet();
    var open = e.target.closest('[data-open]');
    if (open) {
      var p = pl(open.dataset.open);
      if (p && p.items.length) { tracks = p.items.slice(); idx = 0; render(); status('', p.name + ' · ' + p.items.length + ' أغنية'); }
      closeSheet(); return;
    }
    var addto = e.target.closest('[data-addto]');
    if (addto) {
      var t = current || tracks[idx];
      var q = pl(addto.dataset.addto);
      if (t && q) {
        if (q.items.some(function (x) { return x.id === t.id; })) toast('موجودة بالفعل');
        else { q.items.push(t); savePlaylists(); toast('اتضافت في «' + q.name + '»'); }
      }
      closeSheet(); return;
    }
  });
  el.sheetClose.addEventListener('click', closeSheet);
  el.newAdd.addEventListener('click', function () {
    var name = (el.newName.value || '').trim();
    if (!name) { el.newName.focus(); return; }
    var p = { id: newId(), name: name, items: [] };
    var t = current || tracks[idx];
    if (t) p.items.push(t);
    playlists.push(p); savePlaylists(); closeSheet(); toast('اتعملت «' + name + '»');
  });

  el.seek.addEventListener('input', function () {
    seeking = true; var d = audio.duration || 0;
    if (d) el.tCur.textContent = fmt(d * el.seek.value / 1000);
  });
  el.seek.addEventListener('change', function () {
    var d = audio.duration || 0;
    if (d) { try { audio.currentTime = d * el.seek.value / 1000; } catch (e) {} }
    seeking = false; saveState();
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
        navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: 1 });
      } catch (e) {}
    }
    if (lyLines.length) paintLyrics();
    saveStateSoon();
  });
  audio.addEventListener('play', function () { setPlayIcon(true); vizStart(); });
  audio.addEventListener('pause', function () {
    setPlayIcon(false);
    if (vizRaf) { clearTimeout(vizRaf); vizRaf = 0; }
  });
  audio.addEventListener('ended', function () {
    if (repeat === 'one') { try { audio.currentTime = 0; } catch (e) {} audio.play().catch(function () {}); return; }
    step(1);
  });
  audio.addEventListener('error', function () {
    if (!audio.src) return;
    if (audio.crossOrigin && (window.__corsTries || 0) < 2) {
      window.__corsTries = (window.__corsTries || 0) + 1;
      var again = audio.src;
      try { audio.removeAttribute('src'); audio.load(); } catch (e) {}
      setTimeout(function () {
        audio.src = again;
        audio.play().catch(function () {});
      }, 300);
      return;
    }
    if (audio.crossOrigin) {
      vizHide();
      try { audio.crossOrigin = null; } catch (e) {}
      var plain = audio.src;
      audio.src = plain;
      audio.play().catch(function () {});
      return;
    }
    toast('المصدر مش راضي يشغّل الملف — جرّب تاني');
    setPlayIcon(false);
  });


  function applyTheme(name, save) {
    if (THEMES.indexOf(name) < 0) name = 'night';
    theme = name;
    document.documentElement.dataset.theme = name;
    var root = document.documentElement;
    if (name === 'night') { if (window.__acc) root.style.setProperty('--g', window.__acc); }
    else root.style.removeProperty('--g');
    var cur = document.querySelector('#set .th[data-th="' + name + '"]');
    Array.prototype.forEach.call(document.querySelectorAll('#set .th'), function (b) {
      b.setAttribute('aria-pressed', b === cur ? 'true' : 'false');
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#06070a');
    if (save) { try { localStorage.setItem('mb_theme', name); } catch (e) {} }
  }
  function setExtras(on, save) {
    extras = !!on;
    el.exTg.setAttribute('aria-pressed', extras ? 'true' : 'false');
    if (save) { try { localStorage.setItem('mb_extras', extras ? '1' : '0'); } catch (e) {} }
    if (!extras) {
      hideLyrics();
      vizHide();
      if (vizRaf) { clearTimeout(vizRaf); vizRaf = 0; }
    } else {
      var t = current || tracks[idx];
      if (t) { window.__moodId = t.id; loadLyrics(t); }
      if (!audio.paused) vizStart();
    }
  }
  el.list.addEventListener('click', function (e) {
    var row = e.target.closest ? e.target.closest('.trow') : null;
    if (!row) return;
    var j = parseInt(row.dataset.j, 10);
    if (isNaN(j) || !tracks[j]) return;
    if (current && tracks[j] && current.id === tracks[j].id && j === idx) { togglePlay(); return; }
    idx = j; render(); playFocused();
  });
  el.thBtn.addEventListener('click', function () { el.set.hidden = false; });
  el.setClose.addEventListener('click', function () { el.set.hidden = true; });
  el.set.addEventListener('click', function (e) { if (e.target === el.set) el.set.hidden = true; });
  Array.prototype.forEach.call(document.querySelectorAll('#set .th'), function (b) {
    b.addEventListener('click', function () { applyTheme(b.dataset.th, true); });
  });
  el.exTg.addEventListener('click', function () { setExtras(!extras, true); });

  /* ---------------- boot ---------------- */
  function boot() {
    var gEl = document.getElementById('greet');
    if (gEl) { var hr = new Date().getHours(); gEl.textContent = hr < 12 ? 'صباح الخير' : 'مساء الخير'; }
    var savedTheme = 'night', savedExtras = '0';
    try { savedTheme = localStorage.getItem('mb_theme') || 'night'; savedExtras = localStorage.getItem('mb_extras') || '0'; } catch (e) {}
    applyTheme(savedTheme, false);
    setExtras(savedExtras === '1', false);
    loadPlaylists();
    var st = loadState();
    initMediaSession(); setPlayIcon(false);
    fetch('songs.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (d) {
      localSongs = (d.songs || []).filter(function (s) { return s && s.id && s.file; });
      tracks = localTracks();
      idx = 0;
      if (st.track && st.track.id) {
        var i = tracks.findIndex(function (t) { return t.id === st.track.id; });
        if (i === -1) { tracks.unshift(st.track); i = 0; }
        idx = i; current = tracks[i]; pendingSeek = st.t || null;
        audio.src = current.stream; setMeta(current);
        if (pendingSeek) el.tCur.textContent = fmt(pendingSeek);
      }
      render();
      status('', 'مكتبتك · ' + localSongs.length + ' أغنية');
    }).catch(function () { render(); status('', 'تعذر تحميل المكتبة'); });
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveState(); });
  window.addEventListener('pagehide', saveState);
  boot();
})();
