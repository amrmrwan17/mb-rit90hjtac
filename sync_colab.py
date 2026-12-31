# Colab-side downloader: reads the live library, fills missing audio, uploads to the worker.
# Run with:  KEY=<upload key> BATCH=25 python sync_colab.py
import json, subprocess, urllib.request, urllib.error, urllib.parse, os, re, unicodedata, time, random
KEY = os.environ.get("KEY", "")
BATCH = int(os.environ.get("BATCH", "25"))
YT_CL = os.environ.get("YT_CL", "tv_embedded")   # embedded-player client passes YouTube's bot check
PACE = os.environ.get("PACE", "0") == "1"
YT_POT = os.environ.get("YT_POT", "0") == "1"   # ask yt-dlp for a PO token (needs a provider on the VM)
PACE_MIN = float(os.environ.get("PACE_MIN", "5"))
PACE_MAX = float(os.environ.get("PACE_MAX", "15"))
try:
    import hashlib as _hl
    SC_VER = _hl.sha256(open(__file__, "rb").read()).hexdigest()[:10]
except Exception:
    SC_VER = "?"
print("sync_colab version", SC_VER)
try:
    _cq = urllib.request.Request("https://amrmrwan17.github.io/mb-rit90hjtac/sync_config.json?cb=" + str(int(time.time())),
                                 headers={"Cache-Control": "no-cache", "User-Agent": "Mozilla/5.0"})
    _cfg = json.load(urllib.request.urlopen(_cq))
    if _cfg.get("batch"):
        BATCH = int(_cfg["batch"])
except Exception:
    pass
BASE = "https://mb-audio.amrmrwan17.workers.dev"
LIB = os.environ.get("LIB_PATH") or "https://amrmrwan17.github.io/mb-rit90hjtac/library.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
CONTENT = os.environ.get("CONTENT_DIR", "/content")
DONE = os.environ.get("DONE_PATH", "/content/done.json")
FX_API = "https://mb-audio.amrmrwan17.workers.dev/fx"

def fx_load():
    try:
        req = urllib.request.Request(FX_API + "/get?cb=" + str(int(time.time())), headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
        return d if isinstance(d, dict) else {}
    except Exception:
        return None

_LAST_PUT = ""
# two sessions may run at once (two notebooks, or a notebook plus a local run). Each keeps its
# own copy of the map and writes the whole thing back, so the newer copy silently erased the
# other's finished tracks. Merge with the live map first and keep the better state per track.
_RANK = {"ok": 6, "ok_wide": 6, "ok_sc": 6, "ok_yt": 6, "unavailable": 5,
         "needs_review": 4, "verify_fail": 3, "dlfail": 2, "len": 1}
def _rank(v):
    base = re.sub(r"\d+$", "", str(v or "")) or str(v or "")
    return _RANK.get(base, 0)
def fx_save(d):
    try:
        _cur = fx_load()
        if isinstance(_cur, dict):
            for _k, _v in _cur.items():
                if _k == "_last":
                    continue
                if _k not in d or _rank(_v) > _rank(d.get(_k)):
                    d[_k] = _v
    except Exception:
        pass
    # the edge turns away POSTs from runner IPs, so the map goes up as a gzipped GET
    raw = json.dumps(d).encode()
    try:
        import gzip, base64
        enc = base64.urlsafe_b64encode(gzip.compress(raw, 9)).decode().rstrip("=")
        req = urllib.request.Request(FX_API + "/put?d=" + enc, headers={"User-Agent": UA})
        global _LAST_PUT
        _LAST_PUT = urllib.request.urlopen(req, timeout=20).read()[:80].decode("utf-8", "replace")
        if os.environ.get('DBG_FX') == '1':
            print('FXSAVE ok', len(enc), _LAST_PUT[:60])
        return
    except Exception as _e:
        if os.environ.get('DBG_FX') == '1':
            print('FXSAVE FAIL', type(_e).__name__, str(_e)[:120], 'urllen', len(enc))
        pass
    try:
        req = urllib.request.Request(FX_API + "/set", data=raw, method="POST",
                                     headers={"Content-Type": "text/plain", "User-Agent": UA})
        urllib.request.urlopen(req, timeout=20).read()
    except Exception:
        pass

def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = re.sub("[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]", "", s)
    s = s.translate(str.maketrans({"\u0623": "\u0627", "\u0625": "\u0627", "\u0622": "\u0627",
                                   "\u0671": "\u0627", "\u0649": "\u064a", "\u0626": "\u064a",
                                   "\u0624": "\u0648", "\u0629": "\u0647"}))
    s = re.sub(r"[^\w\u0600-\u06ff]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())

COOKIES = os.environ.get("COOKIES_FILE", "")

def yt(args, to=200):
    if COOKIES and os.path.exists(COOKIES) and "--cookies" not in args:
        args = ["--cookies", COOKIES] + list(args)
    try:
        r = subprocess.run(["python", "-m", "yt_dlp", "--no-warnings", "--no-playlist"] + args,
                           capture_output=True, text=True, timeout=to)
        return r.stdout.strip(), r.stderr.strip()
    except Exception:
        return "", "timeout"

def ytdl(args, to=300):
    """download with the embedded player client, which YouTube does not rate-limit as a bot"""
    pre = []
    if YT_CL:
        pre += ["--extractor-args", "youtube:player_client=" + YT_CL]
    if YT_POT:
        pre += ["--extractor-args", "youtube:fetch_pot=always"]
    if pre:
        return yt(pre + list(args), to)
    return yt(args, to)


def audius_cand(title, artist, want, bare="", clean=""):
    """Audius hosts full-length streams with no account. It is the last source tried,
    after SoundCloud answers DRM and YouTube refuses the network."""
    qs = [artist + " " + title, title, bare, clean]
    seen = set(); out = []
    for q in qs:
        q = (q or "").strip()
        if not q or q in seen:
            continue
        seen.add(q)
        try:
            u = ("https://api.audius.co/v1/tracks/search?" +
                 urllib.parse.urlencode({"query": q, "limit": "10", "app_name": "ORBIT"}))
            j = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": UA}), timeout=15))
        except Exception:
            continue
        for it in (j.get("data") or []):
            tt = it.get("title") or ""
            aa = ((it.get("user") or {}).get("name") or "")
            d = float(it.get("duration") or 0)
            if not d or (want and abs(d - want) > 5.0):
                continue
            if not (same_name(tt, title) or (bare and same_name(tt, bare))):
                continue
            if artist and norm(artist) and norm(artist) not in norm(tt + " " + aa):
                continue
            tid = it.get("id")
            if tid:
                out.append("https://api.audius.co/v1/tracks/%s/stream?app_name=ORBIT" % tid)
        if out:
            break
    return out[:3]

def probe(p):
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                            "-of", "default=nw=1:nk=1", p], capture_output=True, text=True, timeout=60)
        return float(r.stdout.strip())
    except Exception:
        return 0.0

def same_name(vt, tt):
    """the candidate is the same song title, allowing an artist prefix and a suffix"""
    n = norm(vt or "")
    if not tt or not n:
        return False
    return tt == strict_title(vt or "") or tt in n or (len(tt) > 4 and n in tt)

def strict_title(vt):
    x = re.sub(r"(?i)[\(\[]?\s*(official\s*(music\s*)?(video|audio|lyrics?|visualizer)|lyrics?|audio|visualizer|hq|hd)\s*[\)\]]?\s*$", "", vt or "").strip(" -\u2013|")
    return norm(x)

def strict_artist(ch):
    c = re.sub(r"(?i)\s*-\s*topic\s*$", "", ch or "").strip()
    c = re.sub(r"(?i)\s*(vevo|official)\s*$", "", c).strip()
    return norm(c)

def fails_of(rec):
    m = re.search(r"(\d+)$", rec or "")
    return int(m.group(1)) if m else 0

def bump(rec):
    return re.sub(r"\d+$", "", rec or "fail") + str(fails_of(rec) + 1)

WIDE = os.environ.get("WIDE_PATH", "/content/wide.json")
def log_wide(entry):
    try:
        cur = json.load(open(WIDE)) if os.path.exists(WIDE) else []
    except Exception:
        cur = []
    cur.append(entry)
    try:
        json.dump(cur, open(WIDE, "w"))
        upload("wide.json", WIDE)
    except Exception:
        pass

PRIO_ALIAS = {'cairokee': ['cairokee', 'كايروكي', 'كايروكى'],
              'amir eid': ['amir eid', 'amir eed', 'امير عيد', 'أمير عيد']}
def _aliases(artist):
    na = norm(artist)
    for k, v in PRIO_ALIAS.items():
        if k in na:
            return [norm(x) for x in v]
    return [na] if na else []
def _official(artist, ch):
    nch = norm(ch).replace(' ', '')
    for a in _aliases(artist):
        if a and (a.replace(' ', '') in nch):
            return True
    return False
def _named(artist, title, ch):
    nt = norm(title).replace(' ', '')
    nch = norm(ch).replace(' ', '')
    for a in _aliases(artist):
        a2 = a.replace(' ', '')
        if a2 and (a2 in nt or a2 in nch):
            return True
    return False

def slug_of(tid):
    """worker slug: no ':' or other unsafe chars. dz:/t:/sp: ids all map to a safe token."""
    s = tid.split(":", 1)[-1] if ":" in tid else tid
    s = re.sub(r"[^A-Za-z0-9_-]+", "_", s).strip("_")
    if not s:
        import hashlib
        s = "h" + hashlib.md5(tid.encode("utf-8")).hexdigest()[:16]
    return s

def upload(slug, path, replace=False):
    data = open(path, "rb").read()
    url = BASE + "/u/" + KEY + "/" + slug + ("?replace=1" if replace else "")
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "audio/mpeg", "User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0

def it_dur(artist, title):
    """Reference length from the public iTunes search API - used when Deezer has no match."""
    try:
        time.sleep(1.1)
        q = urllib.parse.urlencode({"term": (artist + " " + title).strip(), "entity": "song", "limit": "5"})
        req = urllib.request.Request("https://itunes.apple.com/search?" + q, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=12) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
        ta = norm(artist); tt = norm(title)
        for r0 in (j.get("results") or []):
            ms = r0.get("trackTimeMillis") or 0
            if not ms:
                continue
            ra = norm(r0.get("artistName")); rt = norm(r0.get("trackName"))
            if (ta and (ta in ra or ra in ta)) and (rt == tt or (len(tt) > 4 and (tt in rt or rt in tt))):
                return round(float(ms) / 1000.0, 1)
    except Exception:
        return None
    return None

def dz_dur(artist, title):
    """Authoritative track length from Deezer (no key). None when unmatched."""
    try:
        q = urllib.parse.urlencode({"q": artist + " " + title, "limit": "5"})
        req = urllib.request.Request("https://api.deezer.com/search?" + q, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=12) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
        ta = norm(artist); tt = norm(title)
        for r0 in (j.get("data") or []):
            ra = norm((r0.get("artist") or {}).get("name")); rt = norm(r0.get("title"))
            if (ta and (ta in ra or ra in ta)) and (rt == tt or (len(tt) > 4 and (tt in rt or rt in tt))):
                return float(r0.get("duration") or 0)
        q2 = urllib.parse.urlencode({"q": title, "limit": "8"})
        req2 = urllib.request.Request("https://api.deezer.com/search?" + q2, headers={"User-Agent": UA})
        with urllib.request.urlopen(req2, timeout=12) as r2:
            j2 = json.loads(r2.read().decode("utf-8", "replace"))
        for r0 in (j2.get("data") or []):
            rt = norm(r0.get("title"))
            if rt == tt and tt:
                return float(r0.get("duration") or 0) or None
    except Exception:
        return None
    return None

if os.environ.get("LIB_PATH"):
    d = json.load(open(LIB, encoding="utf-8"))
else:
    _r = urllib.request.Request(LIB + "?cb=" + str(int(time.time())),
                                headers={"Cache-Control": "no-cache", "Pragma": "no-cache", "User-Agent": UA})
    d = json.load(urllib.request.urlopen(_r))
todo = [t for t in d["tracks"] if not t.get("file")]
PRIO_KEYS=("cairokee","amir eid","امير عيد")
def _prio(t):
    a=norm(((t.get("artist") or "").split(",")[0]))
    return 0 if any(k in a for k in PRIO_KEYS) else 1
_raw = fx_load()
if _raw is None:
    _raw = json.load(open(DONE)) if os.path.exists(DONE) else {}
done = {k: "old" for k in _raw} if isinstance(_raw, list) else _raw
if not isinstance(done, dict):
    done = {}
SKIP = ("ok", "ok_wide", "ok_sc", "ok_yt", "needs_review", "verify_fail", "dlfail", "unavailable")
if os.environ.get("RETRY") != "1":
    todo = [t for t in todo if done.get(t["id"]) not in SKIP]
def _tries(t):
    m = re.search(r"(\d+)$", str(done.get(t["id"]) or ""))
    return int(m.group(1)) if m else 0
# never-tried tracks first: sorting by artist alone kept the same 50 Cairokee tracks at the
# head of every batch, so the notebook spent hours retrying them and never reached the rest
todo.sort(key=lambda t: (_tries(t), _prio(t), -(t.get("plays") or 0)))
# debugging hook: ONLY_IDS=id1,id2 runs just those tracks
_only = os.environ.get("ONLY_IDS")
if _only:
    _ids = set(x.strip() for x in _only.split(",") if x.strip())
    todo = [t for t in todo if t["id"] in _ids]
    print("only-ids", len(todo))
FIX = "https://amrmrwan17.github.io/mb-rit90hjtac/fix.json"
try:
    _fq = urllib.request.Request(FIX + "?cb=" + str(int(time.time())), headers={"Cache-Control": "no-cache", "User-Agent": UA})
    FIXES = json.load(urllib.request.urlopen(_fq))
except Exception:
    FIXES = []
if FIXES and os.environ.get('SKIP_FIX') != '1':
    BADF = re.compile(r"(remix|re-?mix|live|cover|slowed|nightcore|sped\s*up|instrumental|karaoke)", re.I)
    for fx in FIXES:
        q = fx.get("q") or ""
        want = float(fx.get("dur") or 0)
        tol = float(fx.get("tol") or 2.0)
        slug = fx.get("slug") or ("fix-" + fx.get("id", "").replace("sp:", ""))
        direct = str(fx.get("url") or "")
        if direct:
            # a link the owner sent himself: download this exact video, no searching
            pick = (direct, want, q)
            print("FIXURL", slug, direct)
        else:
            out, err = yt(["--flat-playlist", "--print", "%(id)s\t%(duration)s\t%(title)s",
                           "ytsearch12:" + q], 90)
            pick = None
            for line in out.splitlines():
                f2 = line.split("\t")
                if len(f2) < 3:
                    continue
                try:
                    dd = float(f2[1] or 0)
                except Exception:
                    dd = 0
                if dd and abs(dd - want) <= tol and not BADF.search(f2[2]):
                    pick = (f2[0], dd, f2[2]); break
        if not pick:
            print("FIXFAIL", fx.get("id"), "no candidate within 2s"); continue
        for fn in os.listdir(CONTENT):
            if fn.endswith(".mp3"):
                os.remove(CONTENT + "/" + fn)
        _fu = pick[0] if str(pick[0]).startswith("http") else "https://youtu.be/" + pick[0]
        yt(["-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
            "-o", CONTENT + "/o.%(ext)s", _fu], 300)
        if not os.path.exists(CONTENT + "/o.mp3"):
            print("FIXFAIL", fx.get("id"), "download"); continue
        got = probe(CONTENT + "/o.mp3")
        if not got or abs(got - want) > tol:
            print("FIXFAIL", fx.get("id"), "len", got, want); continue
        code = upload(slug, CONTENT + "/o.mp3", bool(fx.get("replace")))
        print("FIXOK" if code == 200 else "FIXFAIL", fx.get("id"), slug, round(got, 1), code)
if os.environ.get('NORMAL_ONLY', '1') == '1':
    _v = re.compile(r'(slow|sped|speed|nightcore|reverb|8d|bass boost|tiktok|funk|montagem|phonk)', re.I)
    todo = [x for x in todo if (x.get('duration') or 0)
            and not _v.search(((x.get('title') or '') + ' ' + (x.get('album') or '') + ' ' + (x.get('artist') or '')))]
    print('normal-only', len(todo))
if os.environ.get('NODUR_ONLY') == '1':
    todo = [x for x in todo if not (x.get('duration') or 0)]
    print('nodur-only', len(todo))
print("missing", len(todo), "batch", BATCH)
ok = bad = 0
ok_sc = ok_yt = review = 0
DIAG = []
t0 = time.time()
for t in todo[:BATCH]:
    if PACE:
        _s = random.uniform(PACE_MIN, PACE_MAX); print("PACE", round(_s, 1)); time.sleep(_s)
    artist = (t.get("artist") or "").split(",")[0].strip()
    title = (t.get("title") or "").strip()
    dz = dz_dur(artist, title)
    it = it_dur(artist, title) if dz is None else None
    if it:
        print("ITUNES", title[:26], it)
    def _ok_len(x):
        return 30.0 <= float(x or 0) <= 600.0
    libdur = float(t.get("duration") or 0)
    ref = dz or it or 0
    # a stored length of 4 hours, or 47s for a full song, is a bad value, not a real one:
    # comparing candidates against it rejected every correct file
    if libdur and not _ok_len(libdur):
        print("BADLEN", title[:26], libdur)
        libdur = 0.0
    if ref and not _ok_len(ref):
        ref = 0.0
    # the library length is the one the site shows and the one Marwan knows. Deezer often
    # has a different cut (344s album version for a 197s single, 192s for a 66s track), and
    # that single wrong reference made every candidate fail. When the two disagree, a
    # candidate matching EITHER length is the same song.
    want = libdur or ref
    alt = ref if (ref and libdur and abs(ref - libdur) > 5.0) else 0
    if alt:
        print("REF", title[:26], "lib", round(libdur, 1), "vs ref", round(ref, 1))
    tt = norm(title); na = norm(artist); nac = na.replace(" ", "")
    unreliable = (dz is None and it is None) or want < 45
    CONSENSUS = None
    BAD = re.compile(r"(remix|re-?mix|live|cover|slowed|nightcore|sped\s*up|speed\s*up|instrumental|karaoke|8d audio|mashup|reaction|\u0631\u064a\u0645\u0643\u0633|\u0644\u0627\u064a\u0641|\u0643\u0648\u0641\u0631|\u0643\u0627\u0631\u064a\u0648\u0643\u064a)", re.I)
    BADCH = re.compile(r"(cover|karaoke|instrumental)", re.I)
    reqbad = bool(BAD.search(title))
    fails = fails_of(done.get(t["id"]))
    wide = fails >= 2 and dz is not None
    prio = _prio(t) == 0
    # Marwan (2026-12-26): the Deezer studio-session cuts have no YouTube upload - record and move on
    if re.search(r'a3det mazika|deezer sessions', (t.get('title') or '').lower()):
        done[t['id']] = 'unavailable'
        fx_save(done)
        print('UNAVAIL', title[:30])
        continue

    def fetch(qs):
        out, err = yt(["--flat-playlist", "--print",
                       "%(id)s\t%(title)s\t%(duration)s\t%(channel)s\t%(uploader)s", "ytsearch12:" + qs], 35)
        res = []
        for line in out.splitlines():
            f = line.split("\t")
            if len(f) < 3:
                continue
            try:
                dd = float(f[2])
            except Exception:
                dd = 0
            ch = ((f[3] if len(f) > 3 else "") + " " + (f[4] if len(f) > 4 else "")).strip()
            res.append((f[0], f[1], dd, ch))
        return res

    def fetch_sc(qs):
        out, err = yt(["--flat-playlist", "--print",
                       "%(webpage_url)s\t%(title)s\t%(duration)s\t%(uploader)s", "scsearch10:" + qs], 30)
        res = []
        for line in out.splitlines():
            f = line.split("\t")
            if len(f) < 4 or not f[0].startswith("http"):
                continue
            try:
                dd = float(f[2])
            except Exception:
                dd = 0
            res.append((f[0], f[1], dd, f[3]))
        return res

    def ok_cand(x):
        vid_, vt_, vd_, ch_ = x
        _dbg = os.environ.get('DBG_CAND') == '1'
        if _dbg:
            _n0 = norm(vt_ or "")
            print("  CAND", round(vd_ or 0, 1), "|", (vt_ or "")[:40], "|", (ch_ or "")[:22],
                  "| tt=", tt, "| nac=", nac, "| ident=", same_name(vt_, tt) and bool(nac) and nac.replace(" ", "") in (_n0 + " " + norm(ch_ or "")).replace(" ", ""))
        if vd_ and (vd_ < 30.0 or vd_ > 600.0):
            vd_ = 0            # a 4-hour or 3-second "duration" is a bad value, not a length
        nvt = norm(vt_); nch = norm(ch_)
        # ALT_OK: a track whose normal candidates are all gone (DRM / no upload) may take a
        # live/remix/cover version of the same name - the owner asked for this explicitly.
        # It still has to pass the name+artist identity test below, so a random cover cannot slip in.
        _altok = os.environ.get('ALT_OK') == '1' and fails >= 1
        if not reqbad and BAD.search(vt_) and not _altok:
            return False
        if BADCH.search(ch_):
            return False
        blob = (nvt + " " + nch).replace(" ", "")
        art_ok = bool(nac) and nac.replace(" ", "") in blob
        title_ok = bool(tt) and tt == nvt
        if not (art_ok or title_ok):
            return False
        # this library's stored lengths are often wrong, so a candidate whose name and
        # artist both match exactly is accepted on identity alone (warned, not silent)
        if same_name(vt_, tt) and art_ok:
            return True
        if unreliable:
            return bool(tt) and (tt in nvt or title_ok)
        if prio:
            if not vd_:
                return False
            d = abs(vd_ - want)
            if d <= 5.0 or (alt and abs(vd_ - alt) <= 5.0):
                return True
            # Marwan (2026-12-26 10:54 PM): official channel + the artist named in the title or
            # the channel + a real full-song length. Exact title match is NOT required when the
            # name is Arabic on YouTube and Latin in the library (a translation, not a wrong track).
            if vd_ >= 100.0 and _official(artist, ch_) and _named(artist, vt_, ch_) and (d <= 90.0 or (want and want < 100.0)):
                return True
            return d <= 90.0 and strict_title(vt_) == tt and strict_artist(ch_) == nac
        if wide:
            if not vd_:
                return False
            d = abs(vd_ - want)
            if d <= 5.0 or (alt and abs(vd_ - alt) <= 5.0):
                return True
            return d <= 8.0 and strict_title(vt_) == tt and strict_artist(ch_) == nac
        return bool(vd_) and (abs(vd_ - want) <= 5.0 or (bool(alt) and abs(vd_ - alt) <= 5.0))

    def sc_ok(x):
        # SoundCloud is tried first: full length only (no 30s previews), and the length must
        # land within 5s of the reference, otherwise it is a remix or a cut -> skip it
        u, vt_, vd_, ch_ = x
        if vd_ and vd_ > 600.0:
            vd_ = 0
        if not vd_ or vd_ < 60:
            return False
        if not reqbad and BAD.search(vt_ or ""):
            return False
        nvt0 = norm(vt_ or ""); nch0 = norm(ch_ or "")
        _ident0 = same_name(vt_, tt) and bool(nac) and nac.replace(" ", "") in (nvt0 + " " + nch0).replace(" ", "")
        if not _ident0:
            if not want and not alt:
                return False
            if abs(vd_ - want) > 5.0 and not (alt and abs(vd_ - alt) <= 5.0):
                return False
        nvt = norm(vt_ or ""); nch = norm(ch_ or "")
        blob = (nvt + " " + nch).replace(" ", "")
        art_ok = bool(nac) and nac.replace(" ", "") in blob
        title_ok = bool(tt) and (tt in nvt or nvt in tt)
        return art_ok or title_ok

    good = []
    bare = re.sub(r"\(.*?\)|\[.*?\]", " ", title).strip()
    clean = re.sub(r"(?i)\b(slowed|reverb|sped up|speed up|nightcore|remix|instrumental|edit)\b", " ", bare)
    clean = re.sub(r"\s+", " ", clean).strip()
    qlist = [artist + " " + title, title + " " + artist + " audio",
             artist + " " + bare + " official"]
    if clean and clean != bare:
        qlist.append(artist + " " + clean)
        qlist.append(clean + " " + artist)
    # SoundCloud indexes Arabic titles badly: the query "latin artist + arabic title" comes
    # back empty even when the track is there (checked 2026-12-29: "Amir Eid جمالك غير" -> 0
    # results, "جمالك غير" -> the track at 196.7s). So SoundCloud is also asked by title only;
    # the length check still decides.
    sc_qlist = []
    for qs in [title, bare, clean] + qlist:
        qs = (qs or "").strip()
        if qs and qs not in sc_qlist:
            sc_qlist.append(qs)
    SRC = "yt"
    sc_cand = []
    sc_good = []
    if want and want >= 60 and os.environ.get("YT_FIRST", "0") != "1":
        for qs in sc_qlist:
            try:
                sc_cand += fetch_sc(qs)
            except Exception:
                pass
            sc_good = [x for x in sc_cand if sc_ok(x)]
            if sc_good:
                break
    cand = []
    good = []
    if sc_good:
        good = sc_good
        SRC = "sc"
        print("SOURCE soundcloud", title[:26], round(good[0][2], 1), "vs", round(want, 1))
    else:
        for qs in qlist:
            cand = fetch(qs)
            good = [x for x in cand if ok_cand(x)]
            if good:
                break
    if not good:
        # YouTube refuses this network ("confirm you're not a bot"); SoundCloud still answers
        for qs in sc_qlist:
            try:
                sc = fetch_sc(qs)
            except Exception:
                sc = []
            good = [x for x in sc if ok_cand(x)]
            if good:
                print("SOURCE soundcloud", title[:26])
                break
    if not good and not want and os.environ.get('RELAX_NODUR', '1') == '1':
        # no reference length anywhere (library duration 0 and Deezer has no match):
        # accept only a candidate whose title matches, whose channel/title names the
        # artist, that is at least 100s, and where the top candidates do not disagree
        # about the length (a conflict means two different versions -> skip).
        strict = []
        for c in cand:
            nct = norm(c[1])
            if not c[2] or c[2] < 100:
                continue
            if BADCH.search(c[3] or ''):
                continue
            if not tt or not (nct == tt or tt in nct or (len(nct) > 6 and nct in tt)):
                continue
            blob = norm((c[3] or '') + ' ' + (c[1] or '')).replace(' ', '')
            officialish = bool(re.search(r'(topic|official|records|music|channel)', (c[3] or ''), re.I))
            if not (nac and nac.replace(' ', '') in blob) and not officialish:
                continue
            strict.append(c)
        durs = sorted(set(int(round(c[2])) for c in strict[:4]))
        if strict and (len(durs) < 2 or durs[-1] - durs[0] <= 20):
            good = strict
            print('RELAX', title[:26], '|', (strict[0][3] or '')[:24], '|', strict[0][2])
        elif strict:
            print('RELAX-AMBIG', title[:26], durs[:4])
    if not good and dz is None:
        # no reference length: use a duration that at least two title-matching candidates agree on
        import collections
        votes = collections.Counter()
        for c in cand:
            nct = norm(c[1])
            if tt and (tt in nct or (len(nct) > 6 and nct in tt)):
                votes[int(round(c[2] / 3.0))] += 1
        for bucket, n in votes.most_common(1):
            if n >= 2:
                CONSENSUS = bucket * 3.0
                good = [c for c in cand if c[2] and abs(c[2] - CONSENSUS) <= 3]
                if good:
                    print("CONSENSUS", title[:24], CONSENSUS)
    if len(DIAG) < 6:
        DIAG.append({"t": title[:28], "want": round(want or 0, 1), "sc": len(sc_cand),
                     "sc_ok": len(sc_good), "yt": len(cand), "yt_ok": len(good)})
    if not good:
        if not cand and sc_cand:
            done[t["id"]] = "needs_review"; review += 1; bad += 1; fx_save(done)
            print("REVIEW", title[:30], "| soundcloud candidates:", len(sc_cand)); continue
        if not cand:
            done[t["id"]] = "unavailable"; bad += 1; fx_save(done); print("UNAVAIL", title[:30]); continue
        done[t["id"]] = bump("len"); bad += 1; fx_save(done)
        print("LEN", title[:26], (cand[0][2] if cand else 0), want); continue
    good.sort(key=lambda x: abs((x[2] or 0) - (want or (x[2] or 0))))
    # a candidate that is DRM-protected, blocked or the wrong length must not sink the track:
    # walk down the list (SoundCloud first, then whatever YouTube offered) before giving up
    fixed = unreliable
    src_url = None
    dur = None
    vt = ""
    _ch = ""
    dl_err = ""
    for _cand in good[:3]:
        vid, vt, vd, _ch = _cand
        if fixed:
            print("FIXLEN", title[:26], vd, want)
        for f in os.listdir(CONTENT):
            if f.endswith(".mp3"):
                os.remove(CONTENT + "/" + f)
        _u = vid if str(vid).startswith("http") else "https://youtu.be/" + vid
        out, err = ytdl(["-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                       "-o", CONTENT + "/o.%(ext)s", _u], 300)
        if not os.path.exists(CONTENT + "/o.mp3") and "youtu" in _u and re.search(r"confirm you|not a bot|sign in to", (err or ""), re.I):
            # the search answered but the media fetch is refused as a bot: present the
            # extractor as an embedded player, which the check lets through more often
            print("BOTRETRY", title[:24])
            for _cl in ("tv_embedded", "web_embedded", "tv", "ios"):
                out, err = yt(["--extractor-args", "youtube:player_client=" + _cl,
                               "-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                               "-o", CONTENT + "/o.%(ext)s", _u], 300)
                if os.path.exists(CONTENT + "/o.mp3"):
                    break
        if not os.path.exists(CONTENT + "/o.mp3"):
            dl_err = (err or "").strip().splitlines()[-1] if (err or "").strip() else "no file"
            print("TRYFAIL", title[:24], dl_err[:60])
            continue
        _d = probe(CONTENT + "/o.mp3")
        if want and _d and abs(_d - want) > 5.0 and not fixed:
            os.remove(CONTENT + "/o.mp3")
            print("TRYVERIFY", title[:24], _d, want)
            continue
        src_url = _u
        dur = _d
        break
    # every SoundCloud candidate can be DRM-protected (a growing share of them are).
    # The track is not lost: fall back to YouTube and try its best three.
    if not src_url and SRC == "sc":
        yt_try = []
        for qs in qlist:
            cand2 = fetch(qs)
            yt_try = [x for x in cand2 if ok_cand(x)]
            if yt_try:
                break
        yt_try.sort(key=lambda x: abs((x[2] or 0) - (want or (x[2] or 0))))
        for _cand in yt_try[:3]:
            vid, vt, vd, _ch = _cand
            for f in os.listdir(CONTENT):
                if f.endswith(".mp3"):
                    os.remove(CONTENT + "/" + f)
            _u = vid if str(vid).startswith("http") else "https://youtu.be/" + vid
            print("SCFAIL-YT", title[:24], round(vd or 0, 1))
            out, err = ytdl(["-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                           "-o", CONTENT + "/o.%(ext)s", _u], 300)
            if not os.path.exists(CONTENT + "/o.mp3") and re.search(r"confirm you|not a bot|sign in to", (err or ""), re.I):
                for _cl in ("tv_embedded", "web_embedded", "tv", "ios"):
                    out, err = yt(["--extractor-args", "youtube:player_client=" + _cl,
                                   "-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                                   "-o", CONTENT + "/o.%(ext)s", _u], 300)
                    if os.path.exists(CONTENT + "/o.mp3"):
                        break
            if not os.path.exists(CONTENT + "/o.mp3"):
                dl_err = (err or "").strip().splitlines()[-1] if (err or "").strip() else "no file"
                print("TRYFAIL-YT", title[:24], dl_err[:60])
                continue
            _d = probe(CONTENT + "/o.mp3")
            if want and _d and abs(_d - want) > 5.0 and not fixed:
                os.remove(CONTENT + "/o.mp3")
                print("TRYVERIFY-YT", title[:24], _d, want)
                continue
            src_url = _u; dur = _d; SRC = "yt"; break
    if not src_url:
        # last source: Audius (full-length streams, no account)
        for _au in audius_cand(title, artist, want, bare, clean):
            for _f in os.listdir(CONTENT):
                if _f.endswith(".mp3"):
                    os.remove(CONTENT + "/" + _f)
            print("AUDIUS", title[:24])
            out, err = yt(["-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                           "-o", CONTENT + "/o.%(ext)s", _au], 240)
            if not os.path.exists(CONTENT + "/o.mp3"):
                continue
            _d = probe(CONTENT + "/o.mp3")
            if want and _d and abs(_d - want) > 5.0:
                os.remove(CONTENT + "/o.mp3")
                print("AUDIUS-VERIFY", title[:22], _d, want)
                continue
            src_url = _au; dur = _d; SRC = "yt"; break
    if not src_url:
        done[t["id"]] = bump("dlfail"); bad += 1; fx_save(done)
        print("DLFAIL", t["title"][:30], dl_err[:60])
        continue
    _prio_ok = bool(prio and dur and dur >= 100.0 and _official(artist, _ch) and _named(artist, vt, _ch)
                    and (not want or abs(dur - want) <= 90.0 or want < 100.0))
    if _prio_ok:
        print("PRIO90", title[:30], "|", artist[:20], "|", round(dur, 1), "vs", round(want, 1), "|", vid)
        log_wide({"id": t["id"], "title": title, "artist": artist, "dur": round(dur, 1),
                  "want": round(want, 1), "src": src_url, "ref": "deezer", "rule": "prio90"})
        done[t["id"]] = "ok_wide"
    if wide and dur and want and abs(dur - want) > 5.0 and abs(dur - want) <= 8.0:
        print("WIDE", title[:30], "|", artist[:20], "|", round(dur, 1), "vs", round(want, 1), "|", vid)
        log_wide({"id": t["id"], "title": title, "artist": artist, "dur": round(dur, 1),
                  "want": round(want, 1), "src": src_url, "ref": "deezer"})
        done[t["id"]] = "ok_wide"
    _ident = same_name(vt, tt) and strict_artist(_ch) == nac
    if _ident and want and dur and abs(dur - want) > 5.0:
        print("NAMEOK", title[:26], round(dur, 1), "vs stored", round(want, 1))
    if (want and dur and abs(dur - want) > 5.0 and not (alt and abs(dur - alt) <= 5.0)
            and not _ident and not fixed and not _prio_ok and not (wide and abs(dur - want) <= 8.0)):
        os.remove(CONTENT + "/o.mp3"); done[t["id"]] = bump("verify_fail"); bad += 1; fx_save(done)
        print("VERIFY", t["title"][:26], dur, want); continue
    slug = slug_of(t["id"])
    # a track the owner marked as the wrong file is replaced, not skipped: the worker
    # refuses to overwrite by default, so a re-download would otherwise keep the old audio
    _rep = bool(t.get("redo"))
    code = upload(slug, CONTENT + "/o.mp3", _rep)
    if code not in (200, 409):
        # the worker pushes to object storage and occasionally answers 502 under load
        time.sleep(3)
        code = upload(slug, CONTENT + "/o.mp3", _rep)
    if code in (200, 409):
        done[t["id"]] = "ok_sc" if SRC == "sc" else "ok_yt"
        ok += 1
        if SRC == "sc":
            ok_sc += 1
        else:
            ok_yt += 1
        print("OK", code, t["title"][:34])
    else:
        done[t["id"]] = bump("upload_fail"); bad += 1; fx_save(done); print("UPFAIL", code, t["title"][:30])
    try:
        json.dump(done, open(DONE, "w"))
    except Exception:
        pass
    fx_save(done)
print("BATCH DONE ok", ok, "bad", bad, "secs", int(time.time() - t0))
# a small heartbeat so the run can be inspected from outside without the Actions log
try:
    done["_last"] = {"at": int(time.time()), "missing": len(todo), "batch": BATCH, "ver": SC_VER,
                     "ok": ok, "bad": bad, "sc": ok_sc, "yt": ok_yt, "review": review,
                     "key": bool(KEY), "put": _LAST_PUT, "diag": DIAG}
    fx_save(done)
except Exception:
    pass
