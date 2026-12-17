# Road Network Intelligence

A local urban road-network explorer built with Leaflet, FastAPI and a C++ graph engine. Select road junctions, compare searches, inspect structural importance, measure access to mapped facilities, and test hypothetical changes to the imported graph.

## Run the explorer

Use Python 3.11 and a C++ compiler available as `g++` on PATH. Run the following from this directory. A virtual environment is recommended.

```sh
python -m pip install -r requirements.txt
python server.py
```

Open [the local explorer](http://127.0.0.1:8193/). Python compiles the two C++ sources with `g++ -std=c++14 -O2` on first use and after source changes. No frontend build is needed. The bundled road and facility files work offline. The optional street basemap requires internet access.

Select a tool in the Explorer. For a journey, click the start and destination on the map, or enter the original OSM node IDs. Select the directed road for closure or traffic analysis. Roads sharing geometry can be distinguished by entering their edge IDs. For infrastructure, select two additional endpoints for the proposed one-way connection. Click **Run analysis**. Reset clears the selections and results.

## What the six tools measure

| Tool | Result and interpretation |
| --- | --- |
| Algorithm Comparison | Two optimal distance routes, actual edge geometries, search times, examined edges and settled-node counts. Playback uses recorded settlement order. Pale yellow marks the discovered frontier. The two search directions have separate colours. |
| Road Importance | Sampled directed edge betweenness. Select 8, 16 or 32 sources. Each sample uses seed 42 with the local standard library. Blue represents zero. Positive scores are coloured by quintile. The upper colour is drawn last where segments overlap. Inspect the directed edge for its score. |
| Facility Accessibility | Road-node distance to the nearest mapped site of one category, accounting for one-way travel. The distribution counts junctions. Grey nodes are unreachable. |
| Road Closure Impact | Remove one directed edge, reroute the journey and compare reachable nodes and component counts. The reverse road stays open if present. |
| Infrastructure Simulator | Add a directed connection between two junctions with a geodesic length. Compare distance and connectivity. The purple dashed preview represents a proposal. Engineering feasibility and construction costs are outside the model. |
| Traffic Scenario | Apply a travel-time multiplier to one directed road. The baseline assumes a uniform user-selected speed. Results are estimated times under those assumptions. |

The bundled accessibility layer contains **19 mapped sites** from a small OSM extract around the first network node. Its categories are hospitals, clinics, schools and fuel stations. Distances are to those imported sites. City-wide coverage requires a broader facility extract. Centrality describes shortest paths, and can differ substantially from observed traffic.

## Analyse Your Own City

```sh
python import.py --city "Bangalore, Karnataka, India"
python export.py
python facilities.py
python server.py
```

Stop the old server before switching datasets and refresh the page afterward. Extraction caches OSM requests, reuses a matching saved place, and retains the largest weakly connected component of the simplified drivable graph. To export an existing GraphML, use `python export.py --input path/to/network.graphml --city "City, Region, Country"`.

The exporter writes `data/graph.json` and selects it in `dataset.json`. Nodes retain original string IDs, geographic coordinates and projected coordinates in the recorded CRS. Directed edge records preserve distinct parallel roads, length in metres, curved geometry and available OSM tags. Missing optional attributes are null. Geographic bounds, counts and display names come from the dataset.

Facility extraction queries mapped amenities and railway stations within network bounds. Polygon facilities use representative points. The closest graph node approximates access and may differ from an actual entrance. When the Overpass service is unavailable, a local OSM map API extract can be supplied with `python facilities.py --osm-json path/to/map.json`. This fallback imports point and closed-way facilities and labels coverage as partial. An optional `repository` URL in the selected manifest enables the GitHub navigation link.

## Inside the engine

Read [algorithms.cpp](algorithms.cpp) for the DSA code, [engine.cpp](engine.cpp) for the scenario and command-line adapter, and [server.py](server.py) for dataset selection, validation and HTTP. The server maps IDs to consecutive indexes and caches a compact little-endian graph file under its SHA-256 hash. Each request starts an isolated C++ process. This makes scenario reset automatic. Process launch, graph reading, JSON transfer and drawing add latency beyond the displayed search times. Centrality results are cached in memory by dataset and sample count. Restarting the server clears that result cache.

Let V and E denote the vertex and directed-edge counts, and k the sample count.

| Algorithm | Approach | Worst-case time | Working space |
| --- | --- | --- | --- |
| Dijkstra | A min-heap settles the nearest vertex. Skip stale entries, save the parent edge on improvement and reconstruct from the destination. | O((V+E) log(1+E)) | O(V+E) |
| Bidirectional Dijkstra | Search forward and on reversed roads. Maintain a complete-route upper bound and stop when the sum of minimum queue keys reaches it. Join parent-edge chains. | O((V+E) log(1+E)) | O(V+E) |
| Multi-source Dijkstra | Seed facility nodes at zero on the reversed graph. Each distance answers how far the original junction is from a reachable site. | O((V+E) log(1+E)) | O(V+E) |
| Sampled weighted Brandes | From each sampled source, count equal shortest paths. In reverse settlement order distribute dependency to predecessor edges in proportion to path counts. Scale the sum by V/k. | O(k(V+E) log(1+E)) | O(V+E) |
| Reachability and components | BFS counts reachable junctions. Iterative DFS over both directions counts weak components. Kosaraju uses finishing order and reversed adjacency for strong components. | O(V+E) | O(V+E) |

Routing supports nonnegative lengths and unreachable destinations. Equal endpoints return zero distance. Parallel roads have separate edge IDs. Weighted centrality requires positive lengths and uses floating-point equality on accumulated lengths. Very large path counts can exceed finite precision. All timings are individual measured runs. Very short queries can fall below clock resolution.

## Rendering and verification

The full graph stays available to the engine. The frontend indexes projected road bounds and junctions in a spatial grid and draws road classes in batches into Leaflet canvas tiles. During continuous zoom, it scales the existing tiles and draws the final zoom level after the gesture settles. Fit city restores the dataset extent. The frontend still holds the entire graph in memory, which limits very large regions.

With the full Kanpur graph (59,584 junctions and 159,704 directed roads), a headless Edge desktop test advanced 30 fractional zoom positions across one zoom level. A measured run gave **16.9 ms median and 20.9 ms 95th percentile** between updates and animation frames. This measures the gesture on that machine. It excludes initial loading and the final tile refresh.

```sh
python test_engine.py
python test_dataset.py
```

Start the server once to compile before running the engine tests. Tests cover directed, parallel and unreachable routes, agreement between both searches, multi-source distances, sampled centrality, closures, proposed roads, travel-time changes and scenario isolation. The dataset test builds a second graph from one real road in a temporary directory and checks stale requests, facility isolation and routing. Browser checks exercised all six tools, road/node selection and playback on the Kanpur dataset. Desktop and 390-pixel mobile renders were inspected.

Road and facility data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Extraction uses OSMnx. The bundled Leaflet library includes [its license](vendor/LICENSE).

See the verified [desktop explorer](docs/explorer-desktop.png) and [mobile overview](docs/explorer-mobile.png).
