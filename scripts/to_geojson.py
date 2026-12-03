"""OSM Overpass JSON -> sadeleştirilmiş GeoJSON (site/campus.js)."""
import json, sys

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding="utf-8"))

def kind(t):
    if t.get("amenity") == "university" and "building" not in t:
        return "campus"
    if "building" in t:
        return "building"
    if "highway" in t:
        return "road"
    if t.get("leisure") in ("pitch", "sports_centre", "stadium", "track"):
        return "sport"
    if t.get("amenity") == "parking":
        return "parking"
    if t.get("leisure") in ("park", "garden") or t.get("landuse") in ("grass", "forest", "meadow", "recreation_ground", "village_green") or t.get("natural") in ("wood", "scrub", "grassland", "tree_row"):
        return "green"
    if t.get("natural") == "water":
        return "water"
    if "amenity" in t:
        return "poi"
    return None

KEEP = ("name", "name:en", "building", "building:levels", "amenity", "highway", "leisure", "landuse", "natural", "cuisine", "opening_hours")
feats = []
for e in d["elements"]:
    t = e.get("tags", {})
    k = kind(t)
    if not k:
        continue
    props = {key: t[key] for key in KEEP if key in t}
    props["kind"] = k
    props["osm"] = f"{e['type']}/{e['id']}"
    if e["type"] == "node":
        geom = {"type": "Point", "coordinates": [e["lon"], e["lat"]]}
    elif e["type"] == "way":
        cs = [[round(p["lon"], 6), round(p["lat"], 6)] for p in e.get("geometry", [])]
        if len(cs) < 2:
            continue
        closed = cs[0] == cs[-1] and len(cs) > 3
        if closed and k != "road":
            geom = {"type": "Polygon", "coordinates": [cs]}
        else:
            geom = {"type": "LineString", "coordinates": cs}
    else:  # relation: dış halkaları al
        rings = []
        for m in e.get("members", []):
            if m.get("role") == "outer" and m.get("geometry"):
                cs = [[round(p["lon"], 6), round(p["lat"], 6)] for p in m["geometry"]]
                if cs[0] == cs[-1]:
                    rings.append([cs])
        if not rings:
            continue
        geom = {"type": "MultiPolygon", "coordinates": rings}
    feats.append({"type": "Feature", "properties": props, "geometry": geom})

gj = {"type": "FeatureCollection", "features": feats}
with open(out, "w", encoding="utf-8") as f:
    f.write("// Kaynak: OpenStreetMap katkıcıları (ODbL). Otomatik üretildi.\n")
    f.write("window.CAMPUS = ")
    json.dump(gj, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")
from collections import Counter
print(len(feats), Counter(x["properties"]["kind"] for x in feats))
