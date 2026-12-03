"""Kampüs kutusu için tek bir karo kaynağından mozaik resim üretir.

Kullanım: python -I mosaic.py <osm_raw.json> <uydu|osm> <zoom> <tiles_dir> <out.jpg>
Kutunun sınırlarını (S,W,N,E) yazdırır; site imageOverlay için kullanır.
"""
import json, math, os, sys, time, io, urllib.request
from PIL import Image

raw, src, Z, tiles_dir, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4], sys.argv[5]
URLS = {
    "osm": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "uydu": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
}
UA = {"User-Agent": "campus-map-builder/1.0 (educational, one-off)"}
d = json.load(open(raw, encoding="utf-8"))
b = next(e for e in d["elements"] if e["type"] == "way" and e["id"] == 666081501)
lons = [p["lon"] for p in b["geometry"]]; lats = [p["lat"] for p in b["geometry"]]
pad = 0.0015
W, S, E, N = min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad

def px(lon, lat):
    n = 2 ** Z * 256
    return ((lon + 180) / 360 * n,
            (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)

x0, y0 = px(W, N); x1, y1 = px(E, S)
tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256), "white")
os.makedirs(os.path.join(tiles_dir, src), exist_ok=True)
for tx in range(tx0, tx1 + 1):
    for ty in range(ty0, ty1 + 1):
        fp = os.path.join(tiles_dir, src, f"{Z}_{tx}_{ty}.png")
        if not os.path.exists(fp):
            req = urllib.request.Request(URLS[src].format(z=Z, x=tx, y=ty), headers=UA)
            Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert("RGB").save(fp)
            time.sleep(0.1)
        img.paste(Image.open(fp), ((tx - tx0) * 256, (ty - ty0) * 256))
img = img.crop((int(x0 - tx0 * 256), int(y0 - ty0 * 256), int(x1 - tx0 * 256), int(y1 - ty0 * 256)))
img.save(out, quality=80, optimize=True, progressive=True)
print(json.dumps({"bounds": [[S, W], [N, E]], "size": img.size, "bytes": os.path.getsize(out)}))
