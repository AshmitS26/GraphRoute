const $ = id => document.getElementById(id);
const map = L.map("map", { zoomControl:false, zoomAnimation:false, zoomSnap:0, zoomDelta:0.1, scrollWheelZoom:false, minZoom:1, maxZoom:19 })
;
const slider = $("zoom");
const minZoom = map.getMinZoom();
const span = map.getMaxZoom() - minZoom;
function syncZoom() {
  const percent = (map.getZoom() - minZoom) * 100 / span;
  slider.value = percent;
  $("zoom-value").value = Math.round(percent) + "%";
}
map.on("zoom", syncZoom);
let frame = 0;
let target;
let anchor;
let zoomTimer;
function fractionalZoom(zoom, point=map.getSize().divideBy(2)) {
  // Leaflet 1.9.4 uses this same move during pinch zoom. Keep the existing
  // tiles scaled through the gesture, then request tiles at the final level.
  const scale=map.getZoomScale(zoom);
  const half=map.getSize().divideBy(2);
  const offset=point.subtract(half).multiplyBy(1-1/scale);
  const center=map.containerPointToLatLng(half.add(offset));
  map._move(center,zoom,{pinch:true});
  clearTimeout(zoomTimer);
  zoomTimer=setTimeout(()=>map.fire("viewreset").fire("zoomend").fire("moveend"),90);
}
function glide() {
  const gap = target - map.getZoom();
  const done = Math.abs(gap) < 0.003;
  fractionalZoom(done ? target : map.getZoom() + gap * 0.23, anchor);
  frame = done ? 0 : requestAnimationFrame(glide);
}
function stopGlide() {
  cancelAnimationFrame(frame);
  frame = 0;
}
slider.oninput = () => {
  if (!roads) return;
  stopGlide();
  fractionalZoom(minZoom + Number(slider.value) * span / 100);
};
map.getContainer().addEventListener("pointerdown", stopGlide);
map.getContainer().addEventListener("wheel", event => {
  if (!roads) return;
  event.preventDefault();
  const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.getSize().y : 1);
  anchor = map.mouseEventToContainerPoint(event);
  target = Math.max(minZoom, Math.min(minZoom + span, (frame ? target : map.getZoom()) - pixels / 600));
  if (!frame) frame = requestAnimationFrame(glide);
}, {passive:false});
map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{className:"basemap"});

const highlights = L.layerGroup().addTo(map);
let graph, roads, nodes, edges;
let api, raster, heat, cityBounds;
const nodeId = new Map();

// Project once at a fixed zoom. Keep display data separate from the graph.
const project = point => map.project(point, 18);
const coords = node => [node.lat, node.lon];

async function loadGraph() {
  const local = ["127.0.0.1","localhost","[::1]"].includes(location.hostname);
  const server = "http://127.0.0.1:8193/";
  if (location.protocol === "file:") {
    location.replace(server + location.hash);
    return;
  }
  const metadata = await fetch("/api/network", {cache:"no-store"});
  if (!metadata.ok || !metadata.headers.get("content-type")?.includes("application/json")) {
    if (local && location.port !== "8193") {
      location.replace(server + location.hash);
      return;
    }
    throw Error("The analysis server is unavailable.");
  }
  api = await metadata.json();
  const config = await (await fetch("dataset.json", {cache:"no-store"})).json();
  if (config.repository && /^https:\/\/github\.com\//.test(config.repository)) {
    $("github").href=config.repository; $("github").hidden=false;
  }
  const response = await fetch(config.file, {cache:"no-cache"});
  if (!response.ok) throw Error("Missing graph.json");
  graph = await response.json();
  const meta = graph.metadata || config;
  $("city").textContent = meta.city;
  if (config.dataset_id && api.dataset !== config.dataset_id) throw Error("Restart server after changing datasets.");
  cityBounds = L.latLngBounds(graph.nodes.map(coords));
  const fit = () => map.fitBounds(cityBounds, {padding:[18,18], maxZoom:18});
  fit();
  $("fit").disabled = false;
  $("fit").onclick = fit;
  nodes = new Map(graph.nodes.map(n => [n.id, project(coords(n))]));
  edges = new Map(graph.edges.map(e => [e.id, e]));
  roads = graph.edges.map((edge,i) => {
    const points = edge.geometry.map(project);
    const types = [].concat(edge.highway || []);
    const rank = ["motorway","trunk","primary","secondary","tertiary"].findIndex(t => types.some(name => name.startsWith(t)));
    return {i, points, rank:rank < 0 ? 0 : 5-rank, bounds:L.bounds(points)};
  });
  const extent = L.bounds([...nodes.values()]);
  const width = Math.max(512, Math.max(extent.getSize().x, extent.getSize().y) / 48);
  roadGrid = makeGrid(roads, road => road.bounds, width);
  nodeGrid = makeGrid(graph.nodes, node => {
    const p = nodes.get(node.id);
    return L.bounds(p, p);
  }, width);
  graph.nodes.forEach((node,i) => nodeId.set(node.id,i));
  $("node-count").textContent = nodes.size.toLocaleString();
  $("edge-count").textContent = edges.size.toLocaleString();
  raster = L.gridLayer({tileSize:256,keepBuffer:2,updateWhenZooming:false,noWrap:true,bounds:cityBounds});
  raster.createTile = makeTile;
  raster.addTo(map);
  $("status").textContent = "Network ready";
  controls();
  const preview = document.createElement("canvas");
  preview.width=600; preview.height=300;
  const ctx=preview.getContext("2d"), box=L.bounds([...nodes.values()]);
  const scale=Math.min(600/box.getSize().x,300/box.getSize().y);
  ctx.translate((600-box.getSize().x*scale)/2,(300-box.getSize().y*scale)/2);
  ctx.strokeStyle="#83b9ed"; ctx.lineWidth=0.6; ctx.beginPath();
  for(const r of roads) if(r.rank>=2) {
    r.points.forEach((p,i)=>ctx[i?"lineTo":"moveTo"]((p.x-box.min.x)*scale,(p.y-box.min.y)*scale));
  }
  ctx.stroke(); $("backdrop").src=preview.toDataURL();
}

// Bucket geometry once, then visit only cells overlapping the viewport.
let roadGrid, nodeGrid;
function makeGrid(items, boundsOf, width) {
  const cells = new Map();
  const extent = L.bounds([]);
  function visit(box, callback) {
    for (let x = Math.floor(box.min.x / width); x <= Math.floor(box.max.x / width); x++) {
      for (let y = Math.floor(box.min.y / width); y <= Math.floor(box.max.y / width); y++) callback(x + "," + y);
    }
  }
  for (const item of items) {
    const box = boundsOf(item);
    extent.extend(box.min);
    extent.extend(box.max);
    visit(box, key => {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(item);
    });
  }
  return box => {
    const found = new Set();
    if (!extent.intersects(box)) return found;
    const overlap = L.bounds([Math.max(box.min.x, extent.min.x), Math.max(box.min.y, extent.min.y)],
                             [Math.min(box.max.x, extent.max.x), Math.min(box.max.y, extent.max.y)]);
    visit(overlap, key => { for (const item of cells.get(key) || []) found.add(item); });
    return found;
  };
}

const palette = ["#29445c","#406078","#52758a","#7294a7","#91b2c4","#a5c6d6"];
const hot = ["#244879","#1396af","#40b992","#e0c558","#e38c45","#f15a54"];
const access = ["#637384","#42be99","#e6be60","#f08362","#d95768"];
const band = d => d<0 ? 0 : d<=1000 ? 1 : d<=2000 ? 2 : d<=5000 ? 3 : 4;
function makeTile(tile) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d"), scale=2**(tile.z-18);
  const origin=L.point(tile.x*256,tile.y*256).divideBy(scale);
  const box=L.bounds(origin.subtract([4/scale,4/scale]),origin.add([260/scale,260/scale]));
  const x=p=>(p.x-origin.x)*scale, y=p=>(p.y-origin.y)*scale;
  if($("roads").checked) {
    const paths=Array.from({length:6},()=>new Path2D());
    for(const road of roadGrid(box)) {
      if(!box.intersects(road.bounds)) continue;
      const rank=heat?.bands ? heat.bands[road.i] : road.rank;
      if(heat?.bands && rank<heat.minimum) continue;
      const path=paths[rank];
      path.moveTo(x(road.points[0]),y(road.points[0]));
      for(const p of road.points) path.lineTo(x(p),y(p));
    }
    paths.forEach((path,i)=>{
      ctx.strokeStyle=(heat?.bands ? hot : palette)[i];
      ctx.lineWidth=(tile.z<15?.65:1.05)+i*.37;
      ctx.stroke(path);
    });
  }
  if(heat?.changed || heat?.distances || ($("dots").checked && tile.z>=15)) {
    for(const n of nodeGrid(box)) {
      const p=nodes.get(n.id);
      if(heat?.changed && !heat.changed.has(nodeId.get(n.id)))continue;
      ctx.fillStyle=heat?.changed ? "#f59a75" : heat?.distances ? access[band(heat.distances[nodeId.get(n.id)])] : "#83c1ce";
      const radius=tile.z<15?1:2;
      ctx.fillRect(x(p)-radius,y(p)-radius,radius*2,radius*2);
    }
  }
  return canvas;
}
$("layers").onchange=()=>{
  if($("streets").checked) tiles.addTo(map).bringToBack(); else tiles.remove();
  raster?.redraw();
};
$("full").onclick=()=>document.fullscreenElement ? document.exitFullscreen() : $("mapbox").requestFullscreen();
document.addEventListener("fullscreenchange",()=>map.invalidateSize());
function nearestAt(latlng, wantRoad) {
  const click=project(latlng), radius=14/map.getZoomScale(map.getZoom(),18);
  const box=L.bounds(click.subtract([radius,radius]),click.add([radius,radius]));
  let best=radius, found;
  if(wantRoad) {
    for(const r of roadGrid(box)) {
      if(!box.intersects(r.bounds)) continue;
      for(let i=1;i<r.points.length;i++) {
        const d=L.LineUtil.pointToSegmentDistance(click,r.points[i-1],r.points[i]);
        if(d<best){best=d;found=r.i;}
      }
    }
  } else for(const n of nodeGrid(box)) {
    const d=nodes.get(n.id).distanceTo(click);
    if(d<best){best=d;found=nodeId.get(n.id);}
  }
  return found;
}
let tooltip=L.tooltip(), hover=L.layerGroup().addTo(map), lastHover=0;
map.on("mousemove",e=>{
  if(!roads || map.getZoom()<15 || performance.now()-lastHover<100) return;
  lastHover=performance.now();
  hover.clearLayers();
  const j=nearestAt(e.latlng,false);
  if(j!=null && active!=="edge") {
    const n=graph.nodes[j];
    L.circleMarker(coords(n),{radius:5,color:"#bdeaff",weight:1,interactive:false}).addTo(hover);
    const label=document.createElement("span");label.textContent="Node "+n.id;
    tooltip.setLatLng(coords(n)).setContent(label).addTo(map);
    return;
  }
  const i=nearestAt(e.latlng,true);
  if(i===undefined) return tooltip.remove();
  const road=graph.edges[i], text=document.createElement("span");
  L.polyline(road.geometry,{color:"#8ddaff",weight:3,interactive:false}).addTo(hover);
  text.textContent=(road.name || road.highway || "Road")+" · "+Math.round(road.weight)+" m"+(heat?.scores?" · score "+heat.scores[i].toFixed(1):"");
  tooltip.setLatLng(e.latlng).setContent(text).addTo(map);
});
map.on("mouseout zoomstart",()=>{tooltip.remove();hover.clearLayers();});
loadGraph().catch(error=>{$("status").textContent="Network unavailable";$("hint").textContent=error.message+" · Open the Python server on port 8193.";});
