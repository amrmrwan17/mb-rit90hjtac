/* MRWAN.AI audio — app shell cache.
   Rules that keep the existing update flow intact:
   - version.json is never touched here: the page reads it with no-store.
   - navigations go network-first, so a fresh HTML always wins when online and
     the cached shell is only used offline.
   - versioned assets (?v=N) are cache-first; old shells are deleted on activate.
   - audio from the worker is passed through; a full (non-Range) fetch such as a
     download is copied into the media cache, and later Range requests are served
     from that copy so a downloaded track plays offline. */
var VERSION = '481';
var SHELL = 'mb-shell-' + VERSION;
var STATIC = 'mb-static-' + VERSION;
var MEDIA = 'mb-media-v1';
var MEDIA_MAX = 40;

var SHELL_ASSETS = ['./', './index.html', './manifest.webmanifest',
                    './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

/* Precache the whole app shell, including every versioned asset index.html points at,
   so a reload with no network still paints the real design instead of a white page. */
self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    try {
      var cache = await caches.open(SHELL);
      await Promise.all(SHELL_ASSETS.map(function (u) {
        return cache.add(u).catch(function () {});
      }));
      try {
        var res = await fetch('./index.html', { cache: 'no-store' });
        var html = await res.text();
        var urls = [], re = /(?:src|href)="([^"]+)"/g, m;
        while ((m = re.exec(html))) {
          var u = m[1];
          if (!u || /^(data:|https?:|\/\/|#|mailto:)/.test(u)) continue;
          urls.push(new URL(u, self.location.href).href);
        }
        ['app.js', 'data.js', 'taste.js', 'i18n.js', 'styles.css'].forEach(function (f) {
          urls.push(new URL('./' + f, self.location.href).href);
        });
        await Promise.all(urls.map(function (u) {
          return cache.add(u).catch(function () {});
        }));
      } catch (e) {}
    } catch (e) {}
    /* v481: the new worker waits instead of taking over. A worker that activates
       under a playing page fires controllerchange, and that used to be a reload in
       the middle of a song. It takes over on the next cold open, or when he taps
       the update pill (SKIP_WAITING). */
  })());
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (k) {
      if (k !== SHELL && k !== STATIC && k !== MEDIA) return caches.delete(k);
      return null;
    }));
    await self.clients.claim();
  })());
});

function isVersionFile(url) { return /\/version\.json$/.test(url.pathname); }
function isWorker(url) { return /(^|\.)workers\.dev$/.test(url.hostname); }

async function trimMedia(cache) {
  var keys = await cache.keys();
  if (keys.length <= MEDIA_MAX) return;
  var extra = keys.length - MEDIA_MAX;
  for (var i = 0; i < extra; i++) await cache.delete(keys[i]);
}

async function rangeFrom(cached, request) {
  var range = request.headers.get('range');
  /* v481: slice the cached body as a Blob. arrayBuffer() copied the whole track
     into memory on every range request, which on a phone meant stalls, memory
     churn and a tab Chrome could freeze mid-song. */
  var blob = await cached.blob();
  if (!range) return new Response(blob, { status: 200, headers: cached.headers });
  var m = /bytes=(\d*)-(\d*)/.exec(range);
  var start = m && m[1] ? parseInt(m[1], 10) : 0;
  var end = m && m[2] ? parseInt(m[2], 10) : buf.byteLength - 1;
  if (!isFinite(start) || start < 0) start = 0;
  if (!isFinite(end) || end >= blob.size) end = blob.size - 1;
  var chunk = blob.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + blob.size,
      'Content-Length': String(chunk.size),
      'Accept-Ranges': 'bytes'
    }
  });
}

async function audioFetch(request) {
  var cache = await caches.open(MEDIA);
  var hit = await cache.match(request.url, { ignoreVary: true });
  if (hit) return rangeFrom(hit, request);
  var res = await fetch(request);
  if (res.ok && !request.headers.get('range')) {
    try { await cache.put(request.url, res.clone()); await trimMedia(cache); } catch (e) {}
  }
  return res;
}

/* A plain fetch() inside a service worker still obeys the browser's HTTP cache,
   and GitHub Pages serves HTML with max-age=600. That is how an installed app
   could keep reloading into the same old index.html after an update. So a
   navigation asks the network with cache:'no-store', and only falls back to the
   cached shell when the network is slow or gone. */
async function networkFirst(request) {
  var cache = null;
  var cached = function () {
    return caches.open(SHELL).then(function (c) {
      cache = c;
      return c.match(request, { ignoreSearch: true });
    }).then(function (hit) {
      return hit || cache.match('./index.html', { ignoreSearch: true }) || cache.match('./');
    });
  };
  try {
    var res = await Promise.race([
      fetch(request, { cache: 'no-store' }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, 12000); })
    ]);
    if (res && res.ok) {
      try {
        var dc = await caches.open(STATIC);
        await dc.put(request, res.clone());
      } catch (e) {}
      return res;
    }
    throw new Error('bad response');
  } catch (e) {
    var hit = await cached();
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(request) {
  var cache = await caches.open(STATIC);
  var hit = await cache.match(request);
  if (hit) return hit;
  var res = await fetch(request);
  if (res.ok) { try { await cache.put(request, res.clone()); } catch (e) {} }
  return res;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (isVersionFile(url)) return;                 // the build check owns this
  if (isWorker(url)) {                            // audio + covers from the worker
    if (/^\/a\//.test(url.pathname)) { event.respondWith(audioFetch(req).catch(function () { return fetch(req); })); }
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') { event.respondWith(networkFirst(req)); return; }
  // library data changes without a version bump: never freeze it in the cache
  if (/\/(library|songs|playlists|albums-batch|manual-batch|next-batch|probe-batch)\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }
  event.respondWith(cacheFirst(req));
});
