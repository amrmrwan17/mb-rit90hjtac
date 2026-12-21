/* Parses a Spotify export in a worker so the page never freezes. */
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function tid(artist, title) { return 't:' + norm(artist) + '|' + norm(title); }

self.onmessage = function (e) {
  var files = e.data || [];
  var out = { tracks: [], likes: [], playlists: [], history: [], artists: [], albums: [], files: 0 };
  var seen = {};

  function pushTrack(artist, title, album) {
    if (!title) return null;
    var id = tid(artist, title);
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

    if (name.indexOf('yourlibrary') > -1) {
      (data.tracks || []).forEach(function (t) {
        var id = pushTrack(t.artist, t.name, t.album);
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
          var tr = it.track || it.episode || {};
          var title = tr.trackName || tr.episodeName || '';
          var artist = tr.artistName || '';
          var id = pushTrack(artist, title, tr.albumName);
          if (id) ids.push(id);
        });
        out.playlists.push({ id: 'p:' + norm(p.name), name: p.name, desc: '', trackIds: ids });
      });
    } else if (name.indexOf('streaminghistory') > -1 && name.indexOf('podcast') === -1) {
      data.forEach(function (h) {
        var title = h.master_metadata_track_name;
        var artist = h.master_metadata_album_artist_name;
        if (!title) return;
        var id = pushTrack(artist, title, h.master_metadata_album_album_name);
        var ts = Date.parse(h.ts || '') || 0;
        if (id && ts) out.history.push({ t: id, ts: ts, ms: h.ms_played || 0 });
      });
    }
  }
  self.postMessage({ done: true, payload: out });
};
