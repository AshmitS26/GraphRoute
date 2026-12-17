"""Download facilities for the selected graph and attach them to real road nodes."""
import json
import argparse
import geopandas as gpd
from shapely.geometry import Point, Polygon
from pathlib import Path

import osmnx as ox
import numpy as np
from sklearn.neighbors import BallTree

config = json.loads(Path("dataset.json").read_text(encoding="utf-8-sig"))
graph = json.loads(Path(config["file"]).read_bytes())
nodes = graph["nodes"]
tree = BallTree(np.radians([[n["lat"], n["lon"]] for n in nodes]), metric="haversine")
bounds = graph["metadata"]["bounds"]
(south, west), (north, east) = bounds
tags = {"amenity":["hospital","clinic","school","university","bus_station","fuel"],"railway":"station"}
parser = argparse.ArgumentParser()
parser.add_argument("--osm-json", type=Path, help="Use a local OSM map API extract (partial coverage)")
args = parser.parse_args()
if args.osm_json:
    elements = json.loads(args.osm_json.read_bytes())["elements"]
    locations = {e["id"]:(e["lon"], e["lat"]) for e in elements if e["type"]=="node"}
    rows = []
    for e in elements:
        attrs = e.get("tags", {})
        if attrs.get("amenity") not in tags["amenity"] and attrs.get("railway") != "station": continue
        if e["type"] == "node": shape = Point(locations[e["id"]])
        elif e["type"] == "way" and e["nodes"][0] == e["nodes"][-1]:
            shape = Polygon([locations[i] for i in e["nodes"]])
        else: continue
        rows.append(dict(attrs, kind=e["type"], osm_id=e["id"], geometry=shape))
    pois = gpd.GeoDataFrame(rows,geometry="geometry",crs=4326).set_index(["kind","osm_id"])
else:
    pois = ox.features_from_bbox((west,south,east,north), tags)
points = pois.geometry.representative_point()
records = []
for ((kind, osm_id), row), point in zip(pois.iterrows(), points):
    category = row.get("amenity")
    if category not in tags["amenity"]:
        if row.get("railway") != "station": continue
        category = "railway station"
    _, indices = tree.query(np.radians([[point.y,point.x]]))
    name = row.get("name")
    records.append(dict(id=f"{kind}/{osm_id}", category=category, name=name if isinstance(name,str) else None,
                        lat=point.y,lon=point.x,node=nodes[indices[0,0]]["id"]))
out = Path(config["file"]).with_name("facilities.json")
temp = out.with_suffix(".tmp")
temp.write_text(json.dumps(dict(dataset_id=config["dataset_id"], facilities=records, coverage="Local OSM extract; partial city coverage" if args.osm_json else "OSM facilities within dataset bounds")),encoding="utf-8")
temp.replace(out)
print("Saved", len(records), "facilities")
