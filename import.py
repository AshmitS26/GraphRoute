import argparse
from pathlib import Path
import osmnx as ox

parser = argparse.ArgumentParser(description="Download a drivable OpenStreetMap network.")
parser.add_argument("--city", required=True, help="Place name including its region or country")
parser.add_argument("--output", type=Path, default=Path("data/city.graphml"))
args = parser.parse_args()
ox.settings.log_console = True
ox.settings.use_cache = True

if args.output.exists():
    graph = ox.load_graphml(args.output)
    if graph.graph.get("place") == args.city:
        print("Reusing", args.output)
        raise SystemExit(0)

graph = ox.graph_from_place(args.city, network_type="drive", simplify=True, retain_all=False)
graph.graph["place"] = args.city
args.output.parent.mkdir(parents=True, exist_ok=True)
pending = args.output.with_suffix(".tmp.graphml")
ox.save_graphml(graph, filepath=pending)
pending.replace(args.output)
print("Saved", args.output)
