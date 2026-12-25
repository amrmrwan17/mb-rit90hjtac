import json, os, random, re, subprocess, sys, time, unicodedata, urllib.request, urllib.parse
KEY = os.environ.get("UPLOAD_KEY", "")
BATCH = int(os.environ.get("BATCH", "20"))
BASE = "https://mb-audio.amrmrwan17.workers.dev"
LIB = "https://amrmrwan17.github.io/mb-rit90hjtac/library.json"
CK = ""
if os.environ.get("COOKIES_B64"):
    import base64
    open("/tmp/cookies.txt","wb").write(base64.b64decode(os.environ["COOKIES_B64"]))
    CK = "/tmp/cookies.txt"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
TR = {"\u0623":"\u0627","\u0625":"\u0627","\u0622":"\u0627","\u0649":"\u064a","\u0626":"\u064a","\u0624":"\u0648","\u0629":"\u0647"}
BAD = re.compile(r"(remix|re-?mix|live|cover|slowed|nightcore|sped\s*up|instrumental|karaoke|8d|mashup|reaction)", re.I)

def norm(s):
    s = unicodedata.normalize("NFKC", s or "").lower()
    s = re.sub("[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]", "", s)
    s = s.translate(str.maketrans(TR))
    s = re.sub(r"[^\w\u0600-\u06ff]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())

def get(url):
    r = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(r, timeout=20) as x:
        return json.loads(x.read().decode("utf-8", "replace"))

def dz_dur(artist, title):
    try:
        q = urllib.parse.urlencode({"q": artist + " " + title, "limit": "5"})
        j = get("https://api.deezer.com/search?" + q)
        ta, tt = norm(artist), norm(title)
        for x in (j.get("data") or []):
            ra, rt = norm(x["artist"]["name"]), norm(x["title"])
            if (ta and (ta in ra or ra in ta)) and (rt == tt or (len(tt) > 4 and (tt in rt or rt in tt))):
                return float(x["duration"] or 0)
    except Exception:
        pass
    return 0

def probe(p):
    r = subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",p], capture_output=True, text=True)
    try: return float(r.stdout.strip())
    except Exception: return 0.0

def search(q):
    r = subprocess.run(["yt-dlp","--no-warnings","--flat-playlist","--print","%(id)s\t%(duration)s\t%(title)s\t%(channel)s",
                        "ytsearch12:" + q] + (["--cookies", CK] if CK else []), capture_output=True, text=True, timeout=120)
    out = []
    for line in r.stdout.splitlines():
        f = line.split("\t")
        if len(f) < 3: continue
        try: d = float(f[1] or 0)
        except Exception: d = 0
        out.append({"id": f[0], "dur": d, "title": f[2], "ch": f[3] if len(f) > 3 else ""})
    return out

def upload(slug, path):
    data = open(path, "rb").read()
    req = urllib.request.Request(BASE + "/u/" + KEY + "/" + slug, data=data, method="POST",
                                 headers={"Content-Type": "audio/mpeg", "User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
    except Exception: return 0

DONE = set()
if os.path.exists("gha-done.txt"):
    DONE = set(x.strip() for x in open("gha-done.txt") if x.strip())

d = get(LIB + "?cb=1")
todo = [t for t in d["tracks"] if not t.get("file") and t["id"] not in DONE]
todo.sort(key=lambda t: -(t.get("plays") or 0))
ok = bad = dlok = 0
for t in todo[:BATCH]:
    artist = (t.get("artist") or "").split(",")[0].strip()
    title = t.get("title") or ""
    want = dz_dur(artist, title) or float(t.get("duration") or 0)
    reqbad = bool(BAD.search(title))
    nac = norm(artist).replace(" ", "")
    good = []
    for q in (artist + " " + title, title + " " + artist + " audio"):
        for c in search(q):
            if not c["dur"]: continue
            if not reqbad and BAD.search(c["title"]): continue
            blob = norm(c["title"] + " " + c["ch"]).replace(" ", "")
            art_ok = bool(nac) and nac in blob
            nct = norm(c["title"])
            ntt = norm(title)
            title_ok = bool(ntt) and (ntt == nct or (len(ntt) > 6 and ntt in nct))
            d = abs(c["dur"] - want)
            if (d <= 2.0 and title_ok) or (d <= 5.0 and art_ok):
                good.append(c)
        if good: break
    if not good:
        print("NOMATCH", title[:30], want); bad += 1; continue
    good.sort(key=lambda c: abs(c["dur"] - want))
    best = good[0]
    p = "/tmp/o.mp3"
    if os.path.exists(p): os.remove(p)
    dl = ["yt-dlp","--no-warnings","-f","bestaudio","-x","--audio-format","mp3","--audio-quality","160k",
          "-o","/tmp/o.%(ext)s","https://youtu.be/" + best["id"]] + (["--cookies", CK] if CK else [])
    r = subprocess.run(dl, capture_output=True, text=True, timeout=300)
    if not os.path.exists(p) and "bot" in (r.stderr or "").lower():
        time.sleep(30)
        subprocess.run(dl + ["--extractor-args","youtube:player_client=web_creator,tv"],
                       capture_output=True, text=True, timeout=300)
    time.sleep(random.uniform(3, 8))
    if not os.path.exists(p):
        print("DLFAIL", title[:30]); bad += 1; continue
    got = probe(p)
    if not got or abs(got - want) > 5.0:
        print("LEN", title[:26], got, want); bad += 1; continue
    dlok += 1
    slug = t["id"][3:] if t["id"].startswith("sp:") else t["id"]
    code = upload(slug, p)
    print("OK" if code == 200 else ("EXISTS" if code == 409 else "UPFAIL"), code, title[:34])
    if code in (200, 409):
        ok += 1
        with open("gha-done.txt", "a") as fh:
            fh.write(t["id"] + "\n")
    else:
        bad += 1
print("BATCH DONE ok", ok, "bad", bad)
print("SUMMARY dl=%d up=%d bad=%d" % (dlok, ok, bad))
