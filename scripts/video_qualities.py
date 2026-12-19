#!/usr/bin/env python3
"""Videos ki asli quality copies (144p/240p/360p/480p/720p/1080p) banata hai — YouTube jaisa.

Har naye/purane video ke liye (jiska quality_urls abhi khali hai):
  original download -> ffmpeg se chhoti quality copies -> B2 par upload -> videos.quality_urls update.
Original video ko kabhi chhuta nahi. GitHub Actions (video-qualities.yml) har ~10 min chalata hai.
"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"].strip()
MEDIA_CDN = "https://media.pixelgram.cv/"
TARGETS = [1080, 720, 480, 360, 240, 144]
LIMIT = int(os.environ.get("VIDEO_LIMIT", "20"))


def req(method, url, body=None, headers=None, timeout=120):
    h = {"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"}
    h.update(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    r = urllib.request.Request(url, data=data, method=method, headers=h)
    with urllib.request.urlopen(r, timeout=timeout) as resp:
        raw = resp.read()
        return json.loads(raw) if raw else None


def media_key(video_url):
    for marker in ("/functions/v1/b2-media/", MEDIA_CDN):
        if marker in video_url:
            return video_url.split(marker, 1)[1].split("?", 1)[0]
    return None


def download(key, dest):
    r = urllib.request.Request(MEDIA_CDN + key, headers={"User-Agent": "pixelgram-qualities/1"})
    with urllib.request.urlopen(r, timeout=600) as resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "json", path],
        capture_output=True, text=True, check=True).stdout
    s = json.loads(out)["streams"][0]
    return int(s["width"]), int(s["height"])


def encode(src, dst, short_side):
    # Chhoti side = target (YouTube label), doosri side aspect ke hisaab se (even).
    # Expression autorotate ke baad lagta hai, isliye phone ki rotated videos bhi sahi.
    t = short_side
    vf = f"scale='if(gt(iw,ih),-2,{t})':'if(gt(iw,ih),{t},-2)'"
    maxrate = {1080: "4500k", 720: "2500k", 480: "1200k", 360: "700k", 240: "400k", 144: "200k"}[short_side]
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", src, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast",
         "-crf", "24", "-maxrate", maxrate, "-bufsize", f"{int(maxrate[:-1]) * 2}k",
         "-profile:v", "main", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ac", "2",
         "-movflags", "+faststart", dst], check=True)


def upload(key, path):
    signed = req("POST", f"{SUPABASE_URL}/functions/v1/b2-media", {"action": "rendition", "key": key})
    with open(path, "rb") as f:
        data = f.read()
    r = urllib.request.Request(signed["url"], data=data, method="PUT", headers={"Content-Type": "video/mp4"})
    with urllib.request.urlopen(r, timeout=900) as resp:
        if resp.status >= 300:
            raise RuntimeError(f"upload failed {resp.status}")
    return signed["publicUrl"]


def cdn_ok(key):
    r = urllib.request.Request(MEDIA_CDN + key, headers={"User-Agent": "pixelgram-qualities/1", "Range": "bytes=0-1023"})
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            return resp.status in (200, 206)
    except Exception:
        return False


def upload_checked(key, path):
    """Upload karke CDN se khol ke dekhta hai; na khule to naye naam se dobara (max 3 baar)."""
    stem = key[:-4]
    for i in range(3):
        k = key if i == 0 else f"{stem}-v{i + 1}.mp4"
        url = upload(k, path)
        time.sleep(2)
        if cdn_ok(k):
            return url
        print(f"  CDN could not open {k}, retrying with a new name")
    raise RuntimeError(f"copy not reachable via CDN: {key}")


def save(video_id, qualities):
    req("PATCH", f"{SUPABASE_URL}/rest/v1/videos?id=eq.{video_id}", {"quality_urls": qualities},
        {"Prefer": "return=minimal"})


def process(v):
    key = media_key(v["video_url"] or "")
    if not key or not key.startswith("videos/"):
        print(f"skip {v['id']}: unknown url"); save(v["id"], {}); return
    folder, name = key.rsplit("/", 1)
    base = name.rsplit(".", 1)[0]
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "src")
        try:
            download(key, src)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                print(f"skip {v['id']}: original missing"); save(v["id"], {}); return
            raise
        w, h = probe(src)
        short = min(w, h)
        out = {}
        for t in TARGETS:
            if t >= short * 0.95:  # original se badi/barabar copy bekaar hai
                continue
            dst = os.path.join(tmp, f"q{t}.mp4")
            encode(src, dst, t)
            out[str(t)] = upload_checked(f"{folder}/q{t}_{base}.mp4", dst)
            print(f"  {v['id']}: {t}p ok ({os.path.getsize(dst) // 1024} KB)")
        save(v["id"], out)
        print(f"done {v['id']} original {w}x{h} -> {sorted(out, key=int)}")


def main():
    rows = req("GET", f"{SUPABASE_URL}/rest/v1/videos?select=id,video_url&quality_urls=is.null&order=created_at.asc&limit={LIMIT}")
    print(f"{len(rows)} video(s) pending")
    if os.environ.get("CHECK_ONLY"):
        with open(os.environ.get("GITHUB_OUTPUT", "/dev/null"), "a") as f:
            f.write(f"pending={len(rows)}\n")
        return
    failed = 0
    for v in rows:
        try:
            process(v)
        except Exception as e:  # ek video fail ho to baaki chalte rahein; agle run me dobara try
            failed += 1
            print(f"FAILED {v['id']}: {e}", file=sys.stderr)
    sys.exit(1 if failed and failed == len(rows) else 0)


if __name__ == "__main__":
    main()
