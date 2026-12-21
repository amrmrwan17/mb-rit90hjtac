/* مكتبة مروان — مشغل أغاني بسيط، كله static */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var K = { pl: 'mb_playlists_v1', st: 'mb_state_v1' };

  var songs = [], byId = {}, playlists = [];
  var view = 'songs', openPlId = null, contextIds = [];
  var queue = [], qIndex = -1, currentId = null;
  var shuffle = false, repeat = 'off';
  var seeking = false, pendingSeek = null, pendingAddSong = null, sheetMode = 'add', nameCb = null;

  var audio = new Audio();
  audio.preload = 'none';

  var el = {
    count: $('#count'), q: $('#q'), songList: $('#songList'), empty: $('#empty'),
    plList: $('#plList'), newPlaylist: $('#newPlaylist'),
    plName: $('#plName'), plCount: $('#plCount'), plSongs: $('#plSongs'), plEmpty: $('#plEmpty'),
    cover: $('#cover'), npTitle: $('#npTitle'), npArtist: $('#npArtist'),
    favBtn: $('#favBtn'), dlBtn: $('#dlBtn'),
    tCur: $('#tCur'), tDur: $('#tDur'), seek: $('#seek'),
    shuffleBtn: $('#shuffleBtn'), prevBtn: $('#prevBtn'), playBtn: $('#playBtn'),
    nextBtn: $('#nextBtn'), repeatBtn: $('#repeatBtn'),
    sheet: $('#sheet'), sheetTitle: $('#sheetTitle'), sheetList: $('#sheetList'),
    sheetClose: $('#sheetClose'), newName: $('#newName'), newAdd: $('#newAdd'),
    plBack: $('#plBack'), plPlay: $('#plPlay'), plRename: $('#plRename'), plDelete: $('#plDelete')
  };

  /* ---------- helpers ---------- */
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
    t._h = setTimeout(function () { t.style.opacity = '0'; }, 1800);
  }

  /* ---------- storage ---------- */
  function loadPlaylists() {
    try { playlists = JSON.parse(localStorage.getItem(K.pl) || '[]') || []; } catch (e) { playlists = []; }
    if (!Array.isArray(playlists)) playlists = [];
    playlists.forEach(function (p) { if (!Array.isArray(p.songIds)) p.songIds = []; });
    if (!playlists.some(function (p) { return p.id === 'fav'; })) {
      playlists.unshift({ id: 'fav', name: 'المفضلة', songIds: [], fixed: true });
    }
  }
  function savePlaylists() {
    try { localStorage.setItem(K.pl, JSON.stringify(playlists)); } catch (e) {}
  }
  function saveState() {
    try {
      localStorage.setItem(K.st, JSON.stringify({
        id: currentId, t: audio.currentTime || 0, shuffle: shuffle, repeat: repeat
      }));
    } catch (e) {}
  }
  var saveTimer = null;
  function saveStateSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 1200);
  }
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
  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------- rendering ---------- */
  function songRow(s, opts) {
    opts = opts || {};
    var playing = s.id === currentId;
    var tail = opts.remove
      ? '<button class="iconbtn small" data-remove="' + esc(s.id) + '" aria-label="شيل من القائمة"><svg class="ic"><use href="#i-trash"/></svg></button>'
      : '<button class="iconbtn small" data-add="' + esc(s.id) + '" aria-label="أضف لقائمة"><svg class="ic"><use href="#i-plus"/></svg></button>';
    return '<li class="row' + (playing ? ' playing' : '') + '" data-song="' + esc(s.id) + '">' +
      '<img class="thumb" src="' + esc(s.cover || '') + '" alt="" loading="lazy" width="48" height="48">' +
      '<div class="r-main"><p class="r-title">' + esc(s.title) + '</p><p class="r-artist">' + esc(s.artist) + '</p></div>' +
      '<span class="r-dur">' + fmt(s.duration) + '</span>' +
      tail +
      '<a class="iconbtn small" href="' + esc(s.file) + '" download="' + esc(s.file.split('/').pop()) + '" aria-label="تحميل"><svg class="ic"><use href="#i-download"/></svg></a>' +
      '</li>';
  }

  function filtered() {
    var q = (el.q.value || '').trim().toLowerCase();
    if (!q) return songs.slice();
    return songs.filter(function (s) {
      return (s.title + ' ' + s.artist).toLowerCase().indexOf(q) !== -1;
    });
  }

  function renderSongs() {
    var list = filtered();
    contextIds = list.map(function (s) { return s.id; });
    el.songList.innerHTML = list.map(function (s) { return songRow(s); }).join('');
    el.empty.hidden = list.length > 0;
  }

  function renderPlaylistsView() {
    el.plList.innerHTML = playlists.map(function (p) {
      return '<li class="row" data-pl="' + esc(p.id) + '">' +
        '<div class="pl-cover"><svg class="ic"><use href="#i-list"/></svg></div>' +
        '<div class="r-main"><p class="r-title">' + esc(p.name) + '</p>' +
        '<p class="r-artist">' + p.songIds.length + ' أغنية</p></div>' +
        '<svg class="ic" style="width:18px;height:18px;color:#6f6f7d"><use href="#i-back"/></svg>' +
        '</li>';
    }).join('');
  }

  function renderPlaylistView() {
    var p = pl(openPlId);
    if (!p) { showView('playlists'); return; }
    var items = p.songIds.map(function (id) { return byId[id]; }).filter(Boolean);
    el.plName.textContent = p.name;
    el.plCount.textContent = items.length + ' أغنية';
    contextIds = items.map(function (s) { return s.id; });
    el.plSongs.innerHTML = items.map(function (s) { return songRow(s, { remove: true }); }).join('');
    el.plEmpty.hidden = items.length > 0;
    el.plDelete.style.display = p.fixed ? 'none' : '';
    el.plRename.style.display = p.fixed ? 'none' : '';
  }

  function showView(v, plId) {
    view = v;
    if (v === 'playlist') openPlId = plId || openPlId;
    ['songs', 'playlists', 'playlist'].forEach(function (name) {
      var sec = document.getElementById('view-' + name);
      if (sec) sec.hidden = (name !== v);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('on', t.dataset.view === (v === 'playlist' ? 'playlists' : v));
    });
    renderAll();
    if (v !== 'playlist') window.scrollTo({ top: 0, behavior: 'instant' in document.documentElement.style ? 'auto' : 'auto' });
  }

  function renderAll() {
    if (view === 'songs') renderSongs();
    else if (view === 'playlists') renderPlaylistsView();
    else renderPlaylistView();
    updateNow();
  }

  function updateNow() {
    var s = byId[currentId];
    if (s) {
      el.cover.src = s.cover || '';
      el.npTitle.textContent = s.title;
      el.npArtist.textContent = s.artist;
      el.dlBtn.href = s.file;
      el.dlBtn.setAttribute('download', s.file.split('/').pop());
      el.dlBtn.style.visibility = 'visible';
      el.tDur.textContent = fmt(audio.duration || s.duration);
      var fav = pl('fav');
      el.favBtn.classList.toggle('on', !!(fav && fav.songIds.indexOf(s.id) !== -1));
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

  /* ---------- playback ---------- */
  function setMeta(s) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: s.title,
        artist: s.artist,
        album: 'مكتبة مروان',
        artwork: s.cover ? [{ src: s.cover, sizes: '400x400', type: 'image/jpeg' }] : []
      });
    } catch (e) {}
  }

  function loadSong(id, autoplay, startAt) {
    var s = byId[id];
    if (!s) return;
    currentId = id;
    pendingSeek = (typeof startAt === 'number' && startAt > 0) ? startAt : null;
    audio.src = s.file;
    if (!pendingSeek) { try { audio.currentTime = 0; } catch (e) {} }
    setMeta(s);
    if (autoplay) {
      var p = audio.play();
      if (p && p.catch) p.catch(function () { toast('دوس تشغيل عشان الصوت يبدأ'); });
    }
    renderAll();
    saveState();
  }

  function playFrom(id) {
    var ids = contextIds.slice();
    if (ids.indexOf(id) === -1) ids = [id];
    queue = ids;
    qIndex = Math.max(0, queue.indexOf(id));
    loadSong(id, true);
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
    loadSong(queue[i], true);
  }

  function prev() {
    if (audio.currentTime > 3) { try { audio.currentTime = 0; } catch (e) {} return; }
    if (!queue.length) return;
    var i = qIndex - 1;
    if (i < 0) i = queue.length - 1;
    qIndex = i;
    loadSong(queue[i], true);
  }

  function togglePlay() {
    if (!currentId) {
      if (contextIds.length) playFrom(contextIds[0]);
      else if (songs.length) playFrom(songs[0].id);
      return;
    }
    if (audio.paused) {
      if (!audio.src) loadSong(currentId, true);
      else audio.play().catch(function () {});
    } else {
      audio.pause();
    }
  }

  /* ---------- media session ---------- */
  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    var ms = navigator.mediaSession;
    function safe(action, fn) { try { ms.setActionHandler(action, fn); } catch (e) {} }
    safe('play', function () { audio.play().catch(function () {}); });
    safe('pause', function () { audio.pause(); });
    safe('previoustrack', function () { prev(); });
    safe('nexttrack', function () { next(false); });
    safe('seekbackward', function (d) { audio.currentTime = Math.max(0, audio.currentTime - ((d && d.seekOffset) || 10)); });
    safe('seekforward', function (d) { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + ((d && d.seekOffset) || 10)); });
    safe('seekto', function (d) { if (d && typeof d.seekTime === 'number') audio.currentTime = d.seekTime; });
    safe('stop', function () { audio.pause(); try { audio.currentTime = 0; } catch (e) {} });
  }

  /* ---------- sheet ---------- */
  function closeSheet() { el.sheet.hidden = true; }
  function openAddSheet(songId) {
    sheetMode = 'add';
    pendingAddSong = songId;
    nameCb = null;
    el.sheetTitle.textContent = 'أضف لقائمة';
    el.sheetList.innerHTML = playlists.map(function (p) {
      var has = p.songIds.indexOf(songId) !== -1;
      return '<li class="row" data-pick="' + esc(p.id) + '">' +
        '<div class="pl-cover"><svg class="ic"><use href="#i-list"/></svg></div>' +
        '<div class="r-main"><p class="r-title">' + esc(p.name) + '</p>' +
        '<p class="r-artist">' + (has ? 'الأغنية موجودة بالفعل' : p.songIds.length + ' أغنية') + '</p></div>' +
        (has ? '<svg class="ic" style="width:18px;height:18px;color:#1fdf64"><use href="#i-heart"/></svg>' : '') +
        '</li>';
    }).join('');
    el.newName.value = '';
    el.newAdd.textContent = 'إنشاء وإضافة';
    el.sheet.hidden = false;
  }
  function askName(title, value, cb) {
    sheetMode = 'name';
    pendingAddSong = null;
    nameCb = cb;
    el.sheetTitle.textContent = title;
    el.sheetList.innerHTML = '';
    el.newName.value = value || '';
    el.newAdd.textContent = 'حفظ';
    el.sheet.hidden = false;
    setTimeout(function () { el.newName.focus(); }, 60);
  }

  /* ---------- playlists actions ---------- */
  function addToPlaylist(plId, songId) {
    var p = pl(plId);
    if (!p) return;
    if (p.songIds.indexOf(songId) === -1) {
      p.songIds.push(songId);
      savePlaylists();
      toast('اتضافت في «' + p.name + '»');
    } else {
      toast('موجودة بالفعل في «' + p.name + '»');
    }
  }

  /* ---------- events ---------- */
  el.q.addEventListener('input', function () {
    if (view !== 'songs') showView('songs');
    else renderSongs();
  });

  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });

  el.songList.addEventListener('click', function (e) {
    var add = e.target.closest('[data-add]');
    if (add) { e.preventDefault(); e.stopPropagation(); openAddSheet(add.dataset.add); return; }
    if (e.target.closest('a[download]')) return;
    var row = e.target.closest('[data-song]');
    if (row) playFrom(row.dataset.song);
  });

  el.plList.addEventListener('click', function (e) {
    var row = e.target.closest('[data-pl]');
    if (row) showView('playlist', row.dataset.pl);
  });

  el.plSongs.addEventListener('click', function (e) {
    var rm = e.target.closest('[data-remove]');
    if (rm) {
      e.preventDefault(); e.stopPropagation();
      var p = pl(openPlId);
      if (p) {
        p.songIds = p.songIds.filter(function (id) { return id !== rm.dataset.remove; });
        savePlaylists();
        renderPlaylistView();
        toast('اتشالت من القائمة');
      }
      return;
    }
    if (e.target.closest('a[download]')) return;
    var row = e.target.closest('[data-song]');
    if (row) playFrom(row.dataset.song);
  });

  el.newPlaylist.addEventListener('click', function () {
    askName('اسم قائمة جديدة', '', function (name) {
      if (!name) return;
      var p = { id: newId(), name: name, songIds: [] };
      playlists.push(p);
      savePlaylists();
      renderPlaylistsView();
      showView('playlist', p.id);
    });
  });

  el.plBack.addEventListener('click', function () { showView('playlists'); });
  el.plPlay.addEventListener('click', function () {
    var p = pl(openPlId);
    if (p && p.songIds.length) { queue = p.songIds.slice(); qIndex = 0; loadSong(queue[0], true); }
    else toast('القائمة فاضية');
  });
  el.plRename.addEventListener('click', function () {
    var p = pl(openPlId);
    if (!p) return;
    askName('اسم القائمة', p.name, function (name) {
      if (!name) return;
      p.name = name;
      savePlaylists();
      renderPlaylistView();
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
    addToPlaylist(pick.dataset.pick, pendingAddSong);
    closeSheet();
    if (view === 'playlist') renderPlaylistView();
  });
  el.sheetClose.addEventListener('click', function () { closeSheet(); });
  el.sheet.addEventListener('click', function (e) { if (e.target === el.sheet) closeSheet(); });
  el.newAdd.addEventListener('click', submitSheetName);
  el.newName.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitSheetName(); }
  });
  function submitSheetName() {
    var name = (el.newName.value || '').trim();
    if (sheetMode === 'name') {
      var cb = nameCb; nameCb = null;
      if (!name) { el.newName.focus(); return; }
      closeSheet();
      if (cb) cb(name);
    } else {
      if (!name) { el.newName.focus(); return; }
      var p = { id: newId(), name: name, songIds: [] };
      playlists.push(p);
      if (pendingAddSong) p.songIds.push(pendingAddSong);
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
    shuffle = !shuffle; saveState(); updateNow(); toast(shuffle ? 'عشوائي شغال' : 'عشوائي مقفول');
  });
  el.repeatBtn.addEventListener('click', function () {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    saveState(); updateNow();
    toast(repeat === 'off' ? 'التكرار مقفول' : repeat === 'all' ? 'تكرار القائمة' : 'تكرار الأغنية');
  });
  el.favBtn.addEventListener('click', function () {
    if (!currentId) return;
    var fav = pl('fav');
    if (!fav) return;
    var i = fav.songIds.indexOf(currentId);
    if (i === -1) { fav.songIds.push(currentId); toast('اتضافت في المفضلة'); }
    else { fav.songIds.splice(i, 1); toast('اتشالت من المفضلة'); }
    savePlaylists(); updateNow();
    if (view === 'playlist' && openPlId === 'fav') renderPlaylistView();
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
    if (audio.src) toast('الملف مش بيتحمّل، جرّب تاني');
  });

  /* ---------- boot ---------- */
  function boot() {
    loadPlaylists();
    var st = loadState();
    initMediaSession();
    setPlayIcon(false);

    fetch('songs.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('manifest'); return r.json(); })
      .then(function (data) {
        songs = (data.songs || []).filter(function (s) { return s && s.id && s.file; });
        songs.forEach(function (s) { byId[s.id] = s; });
        var total = songs.reduce(function (a, s) { return a + (Number(s.duration) || 0); }, 0);
        el.count.textContent = songs.length + ' أغنية • ' + Math.round(total / 60) + ' دقيقة • 96kbps';
        if (st.id && byId[st.id]) {
          currentId = st.id;
          pendingSeek = st.t || null;
          audio.src = byId[st.id].file;
          setMeta(byId[st.id]);
        }
        showView('songs');
        if (pendingSeek) el.tCur.textContent = fmt(pendingSeek);
      })
      .catch(function () {
        el.count.textContent = 'مش قادر أحمّل قائمة الأغاني';
        el.songList.innerHTML = '<li class="empty">تعذر تحميل songs.json — اعمل تحديث للصفحة.</li>';
      });
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) saveState(); });
  window.addEventListener('pagehide', saveState);

  boot();
})();
