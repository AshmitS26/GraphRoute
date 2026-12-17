"""Exercise dataset selection in isolation using one real road from the active graph."""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parent
config = json.loads((root/"dataset.json").read_text(encoding="utf-8-sig"))
graph = json.loads((root/config["file"]).read_bytes())
edge = next(e for e in graph["edges"] if e["source"] != e["target"])
nodes = [n for n in graph["nodes"] if n["id"] in (edge["source"],edge["target"])]
with tempfile.TemporaryDirectory() as directory:
    folder = Path(directory)
    for f in ("server.py","engine.cpp","algorithms.cpp","algorithms.h"):
        shutil.copy(root/f,folder/f)
    (folder/"district.json").write_text(json.dumps(dict(nodes=nodes,edges=[edge])))
    (folder/"dataset.json").write_text('{"file":"district.json","city":"Test district"}')
    (folder/"facilities.json").write_text(json.dumps(dict(dataset_id=config.get("dataset_id"),facilities=[{}])))
    subprocess.run([sys.executable,"-c", """
import server as s
from fastapi import HTTPException
assert len(s.nodes)==2 and len(s.edges)==1 and s.metadata()["categories"]==[]
e=s.edges[0]
q=s.Query(dataset=s.dataset_id,mode="compare",src=s.ids[e["source"]],dest=s.ids[e["target"]])
r=s.analyse(q)
assert abs(r["baseline"]["cost"]-e["weight"])<1e-7
assert r["alternative"]["path"]==[0]
q.dataset="previous-dataset"
try: s.analyse(q)
except HTTPException as err: assert err.status_code==409
else: raise AssertionError("Stale dataset accepted")
print("Independent dataset, graph cache, facility isolation and stale request checks passed")
"""],cwd=folder,check=True)
