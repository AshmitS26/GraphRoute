"""Run from the project directory with python server.py."""
import hashlib
import json
import math
import os
import subprocess
import struct
from functools import lru_cache
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from typing import Literal

root = Path(__file__).resolve().parent
os.chdir(root)
config = json.loads(Path("dataset.json").read_text(encoding="utf-8-sig"))
source = Path(config["file"])
raw = source.read_bytes()
dataset_id = hashlib.sha256(raw).hexdigest()
graph = json.loads(raw)
del raw
nodes, edges = graph["nodes"], graph["edges"]
ids = {n["id"]: i for i,n in enumerate(nodes)}
build = Path(".engine")
build.mkdir(exist_ok=True)
binary = build / ("engine.exe" if os.name == "nt" else "engine")
if not binary.exists() or any(Path(f).stat().st_mtime > binary.stat().st_mtime for f in ("engine.cpp","algorithms.cpp","algorithms.h")):
    subprocess.run(["g++","-std=c++14","-O2","engine.cpp","algorithms.cpp","-o",str(binary)],check=True)
network = build / (dataset_id + ".bin")
if not network.exists():
    pending = network.with_suffix(".tmp")
    with pending.open("wb") as out:
        out.write(struct.pack("<ii",len(nodes),len(edges)))
        for e in edges:
            w = e["weight"]
            if not math.isfinite(w) or w < 0: raise ValueError("Invalid road length")
            out.write(struct.pack("<iid",ids[e["source"]],ids[e["target"]],w))
    pending.replace(network)

def facilities():
    path = source.with_name("facilities.json")
    if path.exists():
        data = json.loads(path.read_bytes())
        if data["dataset_id"] == dataset_id: return data["facilities"]
    return []

app = FastAPI()
@app.get("/api/network")
def metadata():
    return dict(dataset=dataset_id, categories=sorted({f["category"] for f in facilities()}))

class Query(BaseModel):
    mode: Literal["compare","importance","access","close","build","traffic"]
    dataset: str
    src: int = 0
    dest: int = 0
    edge: int = 0
    a: int = 0
    b: int = 0
    length: float = Field(default=1,gt=0,le=10000000)
    factor: float = Field(default=2,ge=1,le=20)
    speed: float = Field(default=30,gt=0,le=200)
    samples: int = Field(default=8,ge=1,le=64)
    category: str = ""

def execute(command):
    result = subprocess.run([str(binary),str(network)],input=command,text=True,capture_output=True,timeout=180)
    if result.returncode == 2: raise HTTPException(422,"Weighted Brandes requires positive road lengths.")
    result.check_returncode()
    return json.loads(result.stdout)

@lru_cache(maxsize=4)
def centrality(dataset, samples):
    return execute(f"importance 0 0 0 0 0 1 1 30 {samples}")

@app.post("/api/analyse")
def analyse(q: Query):
    if q.dataset != dataset_id: raise HTTPException(409,"Dataset changed. Reload the explorer.")
    if any(i < 0 or i >= len(nodes) for i in (q.src,q.dest,q.a,q.b)) or not 0 <= q.edge < len(edges):
        raise HTTPException(422,"Unknown junction or road.")
    if q.mode == "importance":
        return dict(scores=centrality(dataset_id,q.samples),samples=min(len(nodes),q.samples))
    sites = [f for f in facilities() if f["category"]==q.category] if q.mode=="access" else []
    if q.mode=="access" and not sites: raise HTTPException(422,"No mapped facilities in this category.")
    command = f"{q.mode} {q.src} {q.dest} {q.edge} {q.a} {q.b} {q.length} {q.factor} {q.speed} {len(sites)}"
    result = execute(command + " " + " ".join(str(ids[f["node"]]) for f in sites))
    if q.mode=="access": return dict(distances=result,facilities=sites,coverage=json.loads(source.with_name("facilities.json").read_bytes()).get("coverage","Imported sites only"))
    for name in ("baseline","alternative"):
        route = result[name]
        route["metres"] = sum(edges[i]["weight"] if i<len(edges) else q.length for i in route["path"]) if route["cost"]>=0 else -1
    return result

from fastapi.responses import FileResponse

@app.get("/")
def home():
    return FileResponse("index.html")

@app.get("/{asset:path}")
def asset_file(asset: str):
    public = {"index.html","script.js","features.js","style.css","dataset.json","README.md",
              "vendor/LICENSE","vendor/leaflet.js","vendor/leaflet.css",source.as_posix()}
    if asset not in public: raise HTTPException(404,"Unknown resource")
    return FileResponse(asset)
if __name__=="__main__":
    uvicorn.run(app,host="127.0.0.1",port=8193)
