# Colab-side downloader: reads the live library, fills missing audio, uploads to the worker.
# Run with:  KEY=<upload key> BATCH=25 python sync_colab.py
import json, subprocess, urllib.request, urllib.error, os, re, unicodedata, time
KEY = os.environ.get("KEY", "")
BATCH = int(os.environ.get("BATCH", "25"))
BASE = "https://mb-audio.amrmrwan17.workers.dev"
LIB = "https://amrmrwan17.github.io/mb-rit90hjtac/library.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
DONE = "/content/done.json"

def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = re.sub("[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]", "", s)
    s = s.translate(str.maketrans({"\u0623": "\u0627", "\u0625": "\u0627", "\u0622": "\u0627",
                                   "\u0671": "\u0627", "\u0649": "\u064a", "\u0626": "\u064a",
                                   "\u0624": "\u0648", "\u0629": "\u0647"}))
    s = re.sub(r"[^\w\u0600-\u06ff]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())

def yt(args, to=200):
    try:
        r = subprocess.run(["python", "-m", "yt_dlp", "--no-warnings", "--no-playlist"] + args,
                           capture_output=True, text=True, timeout=to)
        return r.stdout.strip(), r.stderr.strip()
    except Exception:
        return "", "timeout"

def probe(p):
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                            "-of", "default=nw=1:nk=1", p], capture_output=True, text=True, timeout=60)
        return float(r.stdout.strip())
    except Exception:
        return 0.0

def upload(slug, path):
    data = open(path, "rb").read()
    req = urllib.request.Request(BASE + "/u/" + KEY + "/" + slug, data=data, method="POST",
                                 headers={"Content-Type": "audio/mpeg", "User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0

d = json.load(urllib.request.urlopen(LIB))
todo = [t for t in d["tracks"] if not t.get("file")]
todo.sort(key=lambda t: -(t.get("plays") or 0))
_raw = json.load(open(DONE)) if os.path.exists(DONE) else {}
done = {k: "old" for k in _raw} if isinstance(_raw, list) else _raw
SKIP = ("ok", "verify_fail", "dlfail")
todo = [t for t in todo if done.get(t["id"]) not in SKIP]
print("missing", len(todo), "batch", BATCH)
ok = bad = 0
t0 = time.time()
for t in todo[:BATCH]:
    want = float(t.get("duration") or 0)
    q = (t.get("artist") or "") + " " + (t.get("title") or "")
    out, err = yt(["--flat-playlist", "--print", "%(id)s\t%(title)s\t%(duration)s", "ytsearch5:" + q], 90)
    c = []
    for line in out.splitlines():
        f = line.split("\t")
        if len(f) < 3:
            continue
        try:
            dd = float(f[2])
        except Exception:
            dd = 0
        c.append((f[0], f[1], dd))
    if not c:
        done[t["id"]] = "nosrch"; bad += 1; print("NOSRCH", t["title"][:30]); continue
    def sc(x):
        s = 0
        if want and x[2]:
            s -= abs(x[2] - want) / max(4.0, want * 0.03)
        nt = norm(x[1]); tt = norm(t["title"])
        if tt and tt in nt:
            s += 3
        elif tt and any(w in nt for w in tt.split() if len(w) > 3):
            s += 1
        na = norm((t.get("artist") or "").split(",")[0])
        if na and na in nt:
            s += 1.5
        return s
    c.sort(key=sc, reverse=True)
    vid, vt, vd = c[0]
    fixed = False
    if want and (not vd or abs(vd - want) > 5.0):
        tt = norm(t["title"]); na = norm((t.get("artist") or "").split(",")[0])
        # stored durations can come from a partial play, so a real track is never shorter:
        # only accept a longer (or equal) candidate with an exact title + artist match.
        exact = [x for x in c if (norm(x[1]) == tt or (tt and tt in norm(x[1])))
                 and (not na or na in norm(x[1])) and (not want or (x[2] and x[2] >= want - 5.0))]
        if exact:
            vid, vt, vd = exact[0]; fixed = True
            print("FIXLEN", t["title"][:26], vd, want)
        else:
            done[t["id"]] = "len"; bad += 1; print("LEN", t["title"][:26], vd, want); continue
    for f in os.listdir("/content"):
        if f.endswith(".mp3"):
            os.remove("/content/" + f)
    out, err = yt(["-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "160k",
                   "-o", "/content/o.%(ext)s", "https://youtu.be/" + vid], 300)
    if not os.path.exists("/content/o.mp3"):
        done[t["id"]] = "dlfail"; bad += 1; print("DLFAIL", t["title"][:30], err[-70:]); continue
    dur = probe("/content/o.mp3")
    if want and dur and abs(dur - want) > 5.0 and not fixed:
        os.remove("/content/o.mp3"); done[t["id"]] = "verify_fail"; bad += 1
        print("VERIFY", t["title"][:26], dur, want); continue
    slug = t["id"][3:] if t["id"].startswith("sp:") else t["id"]
    code = upload(slug, "/content/o.mp3")
    if code in (200, 409):
        done[t["id"]] = "ok"; ok += 1; print("OK", code, t["title"][:34])
    else:
        done[t["id"]] = "upload_fail"; bad += 1; print("UPFAIL", code, t["title"][:30])
    json.dump(done, open(DONE, "w"))
print("BATCH DONE ok", ok, "bad", bad, "secs", int(time.time() - t0))
