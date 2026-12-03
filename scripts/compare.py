"""Kampüs için OSM ve uydu karolarını indirir, birleştirir ve 2D karşılaştırma görselleri üretir.

Kullanım: python -I compare.py <osm_raw.json> <tiles_dir> <out_dir>
"""
import json, math, os, sys, time, io, urllib.request
from PIL import Image, ImageDraw, ImageFont

raw, tiles_dir, out_dir = sys.argv[1:4]
Z = 17
UA = {"User-Agent": "campus-map-builder/1.0 (educational, one-off)"}
SOURCES = {
    "osm": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "uydu": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
}

d = json.load(open(raw, encoding="utf-8"))
boundary = next(e for e in d["elements"] if e["type"] == "way" and e["id"] == 666081501)
bpts = [(p["lon"], p["lat"]) for p in boundary["geometry"]]
lons = [p[0] for p in bpts]; lats = [p[1] for p in bpts]
pad = 0.0015
W, S, E, N = min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad

def px(lon, lat):
    n = 2 ** Z * 256
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y

x0, y0 = px(W, N); x1, y1 = px(E, S)
tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
print(f"bbox {W:.4f},{S:.4f},{E:.4f},{N:.4f}  karolar {(tx1-tx0+1)*(ty1-ty0+1)} x {len(SOURCES)}")

def mosaic(name, url):
    os.makedirs(os.path.join(tiles_dir, name), exist_ok=True)
    img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256), "white")
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            fp = os.path.join(tiles_dir, name, f"{Z}_{tx}_{ty}.png")
            if not os.path.exists(fp):
                req = urllib.request.Request(url.format(z=Z, x=tx, y=ty), headers=UA)
                data = urllib.request.urlopen(req, timeout=30).read()
                Image.open(io.BytesIO(data)).convert("RGB").save(fp)
                time.sleep(0.15)
            img.paste(Image.open(fp), ((tx - tx0) * 256, (ty - ty0) * 256))
    ox, oy = tx0 * 256, ty0 * 256
    return img.crop((int(x0 - ox), int(y0 - oy), int(x1 - ox), int(y1 - oy)))

imgs = {k: mosaic(k, u) for k, u in SOURCES.items()}
os.makedirs(out_dir, exist_ok=True)
for k, im in imgs.items():
    im.save(os.path.join(out_dir, f"{k}.jpg"), quality=88)

def loc(lon, lat):
    x, y = px(lon, lat)
    return x - x0, y - y0

# OSM bina sınırlarını uydu görüntüsüne bindir
ov = imgs["uydu"].copy().convert("RGBA")
layer = Image.new("RGBA", ov.size, (0, 0, 0, 0))
dr = ImageDraw.Draw(layer)
nb = 0; area_total = 0.0
for e in d["elements"]:
    t = e.get("tags", {})
    if e["type"] == "way" and "building" in t and e.get("geometry"):
        pts = [loc(p["lon"], p["lat"]) for p in e["geometry"]]
        dr.polygon(pts, fill=(255, 196, 0, 60), outline=(255, 220, 0, 255), width=2)
        nb += 1
        # yaklaşık alan (m²)
        m = 111320
        c = math.cos(math.radians(e["geometry"][0]["lat"]))
        xy = [(p["lon"] * m * c, p["lat"] * m) for p in e["geometry"]]
        area_total += abs(sum(xy[i][0] * xy[i+1][1] - xy[i+1][0] * xy[i][1] for i in range(len(xy) - 1))) / 2
    if e["type"] == "relation" and "building" in t:
        # avlulu binalar (multipolygon): üye halkalarını çiz
        nb += 1
        for m_ in e.get("members", []):
            g = m_.get("geometry")
            if not g:
                continue
            pts = [loc(p["lon"], p["lat"]) for p in g]
            if m_.get("role") == "outer" and g[0] == g[-1]:
                dr.polygon(pts, fill=(255, 196, 0, 60), outline=(255, 220, 0, 255), width=2)
            else:
                dr.line(pts, fill=(255, 220, 0, 255), width=2)
    if e["type"] == "way" and "highway" in t and e.get("geometry"):
        pts = [loc(p["lon"], p["lat"]) for p in e["geometry"]]
        dr.line(pts, fill=(80, 200, 255, 200), width=1)
dr.line([loc(*p) for p in bpts], fill=(255, 60, 60, 255), width=3)
ov = Image.alpha_composite(ov, layer).convert("RGB")
ov.save(os.path.join(out_dir, "uydu_osm_bindirme.jpg"), quality=88)

# Yan yana karşılaştırma
w, h = imgs["osm"].size
side = Image.new("RGB", (w * 3 + 40, h + 50), "white")
labels = ["OpenStreetMap", "Esri uydu", "Uydu + OSM binaları"]
for i, im in enumerate([imgs["osm"], imgs["uydu"], ov]):
    side.paste(im, (10 + i * (w + 10), 40))
    ImageDraw.Draw(side).text((10 + i * (w + 10), 12), labels[i], fill="black", font=ImageFont.load_default(size=22))
side.save(os.path.join(out_dir, "yan_yana.jpg"), quality=85)

print(f"görüntü {w}x{h}px, OSM bina {nb}, toplam taban alanı ~ {area_total/1000:.1f} bin m²")
