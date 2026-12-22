/* Parses a Spotify export in a worker so the page never freezes. */
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function tid(artist, title) { return 't:' + norm(artist) + '|' + norm(title); }
/* one record per song: the Spotify track id when we have it, else title+artist.
   Two playlists holding the same song point at the same track record. */
function tidOf(t, artist, title) {
  var uri = t && (t.uri || t.spotifyUri || '');
  var id = t && t.id;
  var m = uri ? String(uri).match(/track[:\/]([A-Za-z0-9]{22})/) : null;
  if (m) return 'sp:' + m[1];
  if (id && /^[A-Za-z0-9]{22}$/.test(String(id))) return 'sp:' + id;
  return tid(artist, title);
}

self.onmessage = function (e) {
  var files = e.data || [];
  var out = { tracks: [], likes: [], playlists: [], history: [], plays: [], artists: [], albums: [], files: 0 };
  var seen = {};

  function pushTrack(artist, title, album, src) {
    if (!title) return null;
    var id = tidOf(src, artist, title);
    if (!seen[id]) {
      seen[id] = 1;
      out.tracks.push({ id: id, title: String(title), artist: String(artist || ''), album: String(album || '') });
    }
    return id;
  }

  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var name = (f.name || '').toLowerCase();
    var text;
    try {
      text = new FileReaderSync().readAsText(f);
    } catch (err) { continue; }
    var data;
    try { data = JSON.parse(text); } catch (err) { continue; }
    out.files++;
    self.postMessage({ progress: true, file: f.name, pct: Math.round((i + 1) / files.length * 100) });

    // a playlist file we scraped (or he exported): {name, tracks:[{title,artist,album,dur}]}
    if (data && data.tracks && data.name && !data.playlists) {
      var ids = [];
      (data.tracks || []).forEach(function (t) {
        var id = pushTrack(t.artist, t.title, t.album, t);
        if (id) ids.push(id);
      });
      out.playlists.push({
        id: 'p:' + norm(data.name), name: data.name, desc: data.description || '',
        trackIds: ids, externalId: data.externalId || '', source: 'scrape', spotifyMade: false
      });
      continue;
    }

    if (name.indexOf('yourlibrary') > -1) {
      (data.tracks || []).forEach(function (t) {
        var id = pushTrack(t.artist, t.name, t.album, t);
        if (id) out.likes.push(id);
      });
      (data.albums || []).forEach(function (a) {
        out.albums.push({ name: a.name, artist: a.artist, id: norm(a.name) });
      });
      (data.artists || []).forEach(function (a) {
        out.artists.push({ name: a.name, id: norm(a.name) });
      });
    } else if (name.indexOf('playlist') > -1) {
      (data.playlists || []).forEach(function (p) {
        var ids = [];
        (p.items || []).forEach(function (it) {
          var tr = it.track || it.episode || it || {};
          var title = tr.trackName || tr.episodeName || tr.title || '';
          var artist = tr.artistName || tr.artist || '';
          var album = tr.albumName || tr.album || '';
          var id = pushTrack(artist, title, album, { uri: tr.trackUri || tr.uri, id: tr.id });
          if (id && tr.duration_ms) { var k = id; out.durations = out.durations || {}; out.durations[k] = Math.round(tr.duration_ms / 1000); }
          if (id) ids.push(id);
        });
        out.playlists.push({
          id: 'p:' + norm(p.name), name: p.name, desc: p.description || '',
          trackIds: ids, externalId: p.externalId || p.id || '',
          source: p.source || (/^37i9dQZF1E/.test(p.externalId || p.id || '') ? 'spotify-made' : 'spotify'),
          spotifyMade: /^37i9dQZF1E/.test(p.externalId || p.id || '')
        });
      });
    } else if ((name.indexOf('streaminghistory') > -1 || name.indexOf('streaming_history') > -1) && name.indexOf('podcast') === -1) {
      (data || []).forEach(function (h) {
        // old export: endTime / artistName / trackName / msPlayed
        // new export: ts / master_metadata_* / reason_start / reason_end / skipped / offline / platform
        var title = h.master_metadata_track_name || h.trackName || '';
        var artist = h.master_metadata_album_artist_name || h.artistName || '';
        if (!title) return;
        var id = pushTrack(artist, title, h.master_metadata_album_album_name || '', { uri: h.spotify_track_uri });
        var ts = Date.parse(h.ts || h.endTime || '') || 0;
        if (!id || !ts) return;
        out.plays.push({
          t: id, ts: ts, ms: h.ms_played || h.msPlayed || 0,
          skipped: !!h.skipped, reasonStart: h.reason_start || 'unknown',
          reasonEnd: h.reason_end || 'unknown', offline: !!h.offline,
          platform: h.platform || '', source: 'spotify', session: '',
          incognito: !!h.incognito_mode, country: h.conn_country || ''
        });
      });
    }
  }
  self.postMessage({ done: true, payload: out });
};
