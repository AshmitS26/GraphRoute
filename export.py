import argparse
import hashlib
import json
import math
from pathlib import Path
import osmnx as ox

parser = argparse.ArgumentParser(description="Export a road graph and select it in the explorer.")
parser.add_argument("--input", type=Path, default=Path("data/city.graphml"))
parser.add_argument("--city", help="Display name for an older GraphML without place metadata")
args = parser.parse_args()
graph = ox.load_graphml(args.input)
projected = ox.project_graph(graph)
nodes = []
edges = []
for node, point in graph.nodes(data=True):
    xy = projected.nodes[node]
    nodes.append(dict(id=str(node), lat=point["y"], lon=point["x"], x=xy["x"], y=xy["y"]))

for u, v, key, road in graph.edges(keys=True, data=True):
    length = float(road["length"])
    if not math.isfinite(length) or length < 0:
        raise ValueError(f"Invalid length on {u}-{v}-{key}")
    shape = road.get("geometry")
    geometry = ([[lat, lon] for lon, lat in shape.coords] if shape is not None else
                [[graph.nodes[n]["y"], graph.nodes[n]["x"]] for n in (u, v)])
    attrs = {k: road.get(k) for k in ("osmid","name","highway","oneway","maxspeed","lanes","travel_time")}
    edges.append(dict(id=f"{u}-{v}-{key}", source=str(u), target=str(v), key=key,
                      weight=length, geometry=geometry, **attrs))

place = args.city or graph.graph.get("place") or args.input.stem
city, _, region = place.partition(",")
lat = [n["lat"] for n in nodes]
lon = [n["lon"] for n in nodes]
meta = dict(city=city.strip(), region=region.strip(), source="OpenStreetMap",
            crs=str(projected.graph["crs"]), bounds=[[min(lat), min(lon)], [max(lat), max(lon)]],
            node_count=len(nodes), edge_count=len(edges))
folder = Path("data")
folder.mkdir(exist_ok=True)
pending = folder / "graph.tmp"
with pending.open("w", encoding="utf-8") as output:
    json.dump(dict(metadata=meta, nodes=nodes, edges=edges), output, separators=(",", ":"), allow_nan=False)
with pending.open("rb") as source:
    dataset_id = hashlib.file_digest(source, "sha256").hexdigest()
pending.replace(folder / "graph.json")
config = Path("dataset.tmp")
config.write_text(json.dumps(dict(file="data/graph.json", dataset_id=dataset_id)), encoding="utf-8")
config.replace("dataset.json")
print(f"Selected {place}: {len(nodes):,} nodes and {len(edges):,} edges.")
