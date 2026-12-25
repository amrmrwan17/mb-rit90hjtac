import subprocess, os, json
res = []
for vid in ["icgvZiPJMm8", "dQw4w9WgXcQ"]:
    p = "/tmp/a.mp3"
    if os.path.exists(p): os.remove(p)
    r = subprocess.run(["yt-dlp","--no-warnings","-f","bestaudio","-x","--audio-format","mp3",
                        "-o","/tmp/a.%(ext)s","https://youtu.be/"+vid], capture_output=True, text=True, timeout=240)
    ok = os.path.exists(p)
    res.append("%s:%s%s" % (vid, "OK" if ok else "FAIL", str(os.path.getsize(p)) if ok else "-"))
out = subprocess.run(["yt-dlp","--no-warnings","--flat-playlist","--print","%(duration)s",
                      "ytsearch5:Mared Nubi Big Moe 3la Wara2a"], capture_output=True, text=True, timeout=120)
durs = [x for x in out.stdout.split() if x]
print("SUMMARY " + " ".join(res) + " search=" + ",".join(durs[:5]))
