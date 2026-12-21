/* MRWAN.AI — local audio files kept in this browser (IndexedDB).
   Files never leave the device: no upload, no server. */
(function () {
  'use strict';
  var NAME = 'mb_files', STORE = 'files', dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('no-idb')); return; }
      var r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('idb-open')); };
    });
    return dbp;
  }
  function store(mode) {
    return open().then(function (d) { return d.transaction(STORE, mode).objectStore(STORE); });
  }
  function req(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function newId() {
    return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function put(file) {
    var id = newId();
    return store('readwrite').then(function (s) {
      return req(s.put({ id: id, name: file.name, type: file.type || '', size: file.size || 0, blob: file }));
    }).then(function () { return { id: id, name: file.name, size: file.size || 0 }; });
  }

  var urls = {};
  function url(id) {
    if (urls[id]) return Promise.resolve(urls[id]);
    return store('readonly').then(function (s) { return req(s.get(id)); }).then(function (rec) {
      if (!rec || !rec.blob) return '';
      urls[id] = URL.createObjectURL(rec.blob);
      return urls[id];
    });
  }

  function all() {
    return store('readonly').then(function (s) { return req(s.getAll()); }).then(function (list) {
      return (list || []).map(function (r) { return { id: r.id, name: r.name, size: r.size, type: r.type }; });
    });
  }
  function remove(id) {
    delete urls[id];
    return store('readwrite').then(function (s) { return req(s.delete(id)); });
  }
  function clear() {
    urls = {};
    return store('readwrite').then(function (s) { return req(s.clear()); });
  }
  function total() {
    return all().then(function (l) { return l.reduce(function (a, x) { return a + (x.size || 0); }, 0); });
  }

  window.Files = {
    supported: !!window.indexedDB,
    put: put, url: url, all: all, remove: remove, clear: clear, total: total
  };
})();
