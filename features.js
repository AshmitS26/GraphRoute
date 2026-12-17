const features = [
  ["Algorithm Comparison", "Compare the shortest routes between two junctions.", "Dijkstra and Bidirectional Dijkstra use the same directed road lengths.", "Compare distance, explored nodes and measured search time."],
  ["Road Importance", "Explore how roads connect the network.", "Sampled edge betweenness estimates how often shortest paths use a road.", "Higher scores indicate structural importance. Traffic volume requires separate observations."],
  ["Facility Accessibility", "Explore road distances to public facilities.", "A search from facility nodes on reversed roads measures access along one-way streets.", "Distances describe access from road nodes. Unreachable nodes form a separate group."],
  ["Road Closure Impact", "Compare routes under a hypothetical closure.", "A scenario excludes selected directed edges when calculating a second route.", "Compare detour distance and whether the destination remains reachable."],
  ["Infrastructure Simulator", "Explore a proposed connection between junctions.", "A temporary edge represents the proposed road for a set of test journeys.", "Distance changes describe those journeys under the assumed road design."],
  ["Traffic Scenario", "Explore route choices under assumed traffic conditions.", "Scenario travel times depend on road length and assumed speeds.", "Compare estimated journey times. Results describe a simulation."]
];


const modes=["compare","importance","access","close","build","traffic"];
const symbols=["⇄","≋","✚","⊘","⤴","◴"];
const picked={}, names={src:"Start",dest:"Destination",edge:"Directed road",a:"New road start",b:"New road end"};
let mode="compare",active="src",revision=0,last,steps=0,playing=0;
const overlay=L.layerGroup().addTo(map);

const format=d=>d<0?"Unreachable":(d/1000).toFixed(2)+" km";
const required=()=>({compare:["src","dest"],close:["src","dest","edge"],traffic:["src","dest","edge"],build:["src","dest","a","b"]}[mode]||[]);
function clearResults() {
  if(traceCanvas)traceCanvas.remove();
  if(redrawTrace.paint)map.off("moveend",redrawTrace.paint);
  revision++; cancelAnimationFrame(playing);playing=0;steps=0;last=null;
  overlay.clearLayers();map.closePopup();
  $("result").replaceChildren();$("playback").hidden=true;
  if(heat){heat=null;raster?.redraw();}
}
function change(i) {
  clearResults();mode=modes[i];active=required()[0];highlights.clearLayers();
  features[i].slice(0,4).forEach((s,j)=>$(["heading","summary","method","interpretation"][j]).textContent=s);
  [...$("features").children].forEach((b,j)=>b.ariaPressed=String(i===j));
  controls();
}
features.forEach(([name],i)=>{
  const button=document.createElement("button");
  button.innerHTML="<b>"+symbols[i]+"</b>"+name;
  button.onclick=()=>change(i);$("features").append(button);
});
function marker(i,label,color,group){
  const icon=L.divIcon({className:"",iconSize:[24,24],iconAnchor:[12,12],html:'<div class="pin" style="background:'+color+'">'+label+'</div>'});
  L.marker(coords(graph.nodes[i]),{icon,interactive:false}).addTo(group);
}
function roadLine(i,color,group,dash){
  return L.polyline(graph.edges[i].geometry,{color,weight:5,dashArray:dash,interactive:false}).addTo(group);
}
function controls(){
  const inputs=$("inputs");
  inputs.replaceChildren();highlights.clearLayers();
  for(const key of required()){
    const b=document.createElement("button"), id=picked[key];
    b.textContent=names[key]+(id==null?"": " · "+(key==="edge"?graph.edges[id]:graph.nodes[id]).id);
    b.ariaPressed=String(active===key);b.onclick=()=>{active=key;controls();};inputs.append(b);
    if(id==null) continue;
    if(key==="edge")roadLine(id,mode==="close"?"#ef4444":"#f99a42",highlights,"5 5");
    else marker(id,{src:"S",dest:"D",a:"A",b:"B"}[key],{src:"#22c55e",dest:"#f43f5e",a:"#c084fc",b:"#c084fc"}[key],highlights);
  }
  if(mode==="build" && picked.a!=null && picked.b!=null)
    L.polyline([picked.a,picked.b].map(i=>coords(graph.nodes[i])),{color:"#c084fc",dashArray:"6 6"}).addTo(highlights);
  function field(label,html){
    const el=document.createElement("label");el.textContent=label;el.insertAdjacentHTML("beforeend",html);inputs.append(el);
  }
  if(active) {
    field("Select by ID",'<input type="text" id="lookup" placeholder="ID + Enter">');
    $("lookup").onkeydown=e=>{
      if(e.key!=="Enter" || !graph)return;
      const id=e.target.value.trim();
      const index=active==="edge"?graph.edges.findIndex(r=>r.id===id):nodeId.get(id);
      if(index==null||index<0)return $("hint").textContent="Unknown ID.";
      pick(index);
    };
  }
  if(mode==="importance")field("Sample sources",'<select id="samples"><option>8</option><option>16</option><option>32</option></select>');
  if(mode==="access"){
    field("Facility category",'<select id="category"></select>');
    for(const c of api?.categories||[])$("category").add(new Option(c,c));
  }
  if(mode==="traffic"){
    field("Assumed speed (km/h)",'<input id="velocity" type="number" min="1" max="200" value="30">');
    field("Scenario travel time",'<select id="factor"><option value="1">Normal ×1</option><option value="1.5">Moderate ×1.5</option><option value="2">Heavy ×2</option><option value="4">Severe ×4</option></select>');
  }
  const ready=api && required().every(k=>picked[k]!=null) && (mode!=="access"||api.categories.length);
  $("run").disabled=!ready;
  $("hint").textContent=ready?"Ready to analyse.":mode==="access"?"No facility records loaded.":active?"Select "+names[active].toLowerCase()+" on the map or enter its ID.":"Loading network…";
}
function pick(index){
  clearResults();picked[active]=index;
  active=required().find(k=>picked[k]==null)||active;controls();
}
map.on("click",e=>{
  if(!api)return;
  if(!active){
    const i=nearestAt(e.latlng,mode==="importance");
    if(i==null)return;
    const value=mode==="importance" ? graph.edges[i] : graph.nodes[i];
    const info=document.createElement("span");
    info.textContent=mode==="importance" ? (value.name||value.highway||"Road")+" | "+value.id+" | "+format(value.weight)+(heat?.scores?" | score "+heat.scores[i].toFixed(1):"")
      : "Node "+value.id+(heat?.distances?" | facility distance "+format(heat.distances[i]):"");
    L.popup().setLatLng(e.latlng).setContent(info).openOn(map);return;
  }
  const i=nearestAt(e.latlng,active==="edge");
  if(i!=null)pick(i);else $("hint").textContent="Select closer to a road or zoom in.";
});
$("clear").onclick=()=>{for(const k of Object.keys(picked))delete picked[k];change(modes.indexOf(mode));};
$("inputs").onchange=e=>{if(e.target.id!=="lookup"){clearResults();$("hint").textContent="Parameters updated. Run analysis.";}}
function table(headers, rows){
  const el=document.createElement("table");
  [headers,...rows].forEach((row,i)=>{
    const tr=el.insertRow();
    for(const value of row){const td=document.createElement(i?"td":"th");td.textContent=value;tr.append(td);}
  });$("result").append(el);
}
function note(s){const p=document.createElement("p");p.textContent=s;$("result").append(p);}
function line(route,color,dash){
  if(!route.path.length)return;
  const geometry=route.path.map(i=>i===graph.edges.length?[picked.a,picked.b].map(n=>coords(graph.nodes[n])):graph.edges[i].geometry);
  const path=L.polyline(geometry,{color,weight:dash?7:4,dashArray:dash,interactive:false}).addTo(overlay);
  const stroke=path.getElement();
  if(!dash && stroke && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    const length=stroke.getTotalLength();
    stroke.animate([{strokeDasharray:length+" "+length,strokeDashoffset:length},{strokeDasharray:length+" "+length,strokeDashoffset:0}],{duration:420});
  }
}
function display(result){
  if(mode==="importance"){
    const sorted=result.scores.filter(x=>x>0).sort((a,b)=>a-b);
    const cuts=[.2,.4,.6,.8].map(q=>sorted[Math.floor(q*(sorted.length-1))]);
    const bands=result.scores.map(x=>x===0?0:1+cuts.filter(c=>x>c).length);
    heat={scores:result.scores,bands,minimum:0};raster.redraw();
    const legend=document.createElement("div");hot.forEach(color=>{const swatch=document.createElement("span");swatch.className="legend";swatch.style.background=color;legend.append(swatch);});$("result").append(legend);
    note(result.samples+" sampled sources · seed 42. Blue = zero; cyan to red = quintiles of positive directed-edge scores.");
    const filter=document.createElement("select");["All scores","Positive","Above 20th percentile","Above 40th percentile","Above 60th percentile","Above 80th percentile"].forEach((s,i)=>filter.add(new Option(s,i)));
    filter.ariaLabel="Importance threshold";filter.onchange=()=>{heat.minimum=+filter.value;raster.redraw();};$("result").append(filter);
    const top=result.scores.map((v,i)=>i).sort((a,b)=>result.scores[b]-result.scores[a]).slice(0,5);
    table(["Directed road","Sampled centrality"],top.map(i=>[graph.edges[i].id,result.scores[i].toFixed(1)]));return;
  }
  if(mode==="access"){
    heat={distances:result.distances};raster.redraw();
    const counts=[0,0,0,0,0];result.distances.forEach(d=>counts[band(d)]++);
    for(const f of result.facilities){
      const icon=L.divIcon({className:"facility",html:({hospital:"✚",clinic:"✚",school:"▤",university:"▤",fuel:"F","railway station":"R",bus_station:"B"})[f.category]||"•"});
      const label=document.createElement("span");label.textContent=f.name||f.category;
      L.marker([f.lat,f.lon],{icon}).bindTooltip(label).addTo(overlay);
    }
    note(result.facilities.length+" mapped sites · "+(result.coverage||"Distances to imported sites only. Coverage may be partial."));
    table(["Node distance","Junctions","Share"],["Grey · unreachable","Green · ≤1 km","Yellow · 1–2 km","Orange · 2–5 km","Red · >5 km"].map((v,i)=>[v,counts[i],(100*counts[i]/nodes.size).toFixed(1)+"%"]));return;
  }
  const a=result.baseline,b=result.alternative;
  line(a,"#a78bfa","6 6");line(b,"#4898ff");
  if(mode==="traffic")roadLine(picked.edge,({"1":"#39b988","1.5":"#e5c458","2":"#ef964c","4":"#ef5962"})[$("factor").value],highlights,"4 4");
  if(mode==="compare"){
    table(["Algorithm","Distance","Search time","Settled","Edges examined"],[a,b].map((r,i)=>[i?"Bidirectional":"Dijkstra",format(r.metres),r.ms.toFixed(3)+" ms",r.forward.length+r.backward.length,r.scanned]));
    $("playback").hidden=false;redrawTrace();
  }else{
    const metric=mode==="traffic"?r=>r.cost<0?"Unreachable":(r.cost/60).toFixed(2)+" min":r=>format(r.cost);
    table(["Journey","Cost","Distance","Reachable nodes","Weak / strong components"],[a,b].map((r,i)=>{const c=i?result.after:result.before;return [i?"Scenario":"Baseline",metric(r),format(r.metres),c[0],c[1]+" / "+c[2]];}));
    if(result.changed?.length){
      heat={changed:new Set(result.changed)};raster.redraw();
      note(result.changed.length+" junctions changed reachability from the start (highlighted in orange).");
    }
    if(a.cost>0 && b.cost>=0)note("Change in journey cost "+((b.cost/a.cost-1)*100).toFixed(1)+"%.");
  }
}
$("run").onclick=async()=>{
  clearResults();const token=revision;
  const q={dataset:api.dataset,mode,...picked};
  if(mode==="build"){
    q.length=map.distance(coords(graph.nodes[q.a]),coords(graph.nodes[q.b]));
    if(!q.length)return $("hint").textContent="Choose distinct endpoints for the proposed link.";
  }
  if(mode==="importance")q.samples=+$("samples").value;
  if(mode==="access")q.category=$("category").value;
  if(mode==="traffic"){q.factor=+$("factor").value;q.speed=+$("velocity").value;}
  $("run").disabled=true;$("hint").textContent="Calculating…";
  try{
    const res=await fetch("/api/analyse",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(q)});
    const data=await res.json();if(token!==revision)return;
    if(!res.ok)throw Error(typeof data.detail==="string"?data.detail:"Check the scenario parameters.");
    last=data;display(data);$("hint").textContent="Analysis complete.";
  }catch(e){if(token===revision)$("hint").textContent=e.message;}
  finally{if(token===revision)$("run").disabled=false;}
};
let traceCanvas;
function redrawTrace(){
  cancelAnimationFrame(playing);
  traceCanvas?.remove();
  const r=$("trace").selectedIndex?last.alternative:last.baseline;
  const settled=new Map(), frontier=[new Set([picked.src]),new Set()];
  if($("trace").selectedIndex)frontier[1].add(picked.dest);
  traceCanvas=L.DomUtil.create("canvas","network",map.getPane("overlayPane"));
  function paint(){
    if (!traceCanvas?.isConnected) return;
    const size=map.getSize(), ctx=traceCanvas.getContext("2d");
    traceCanvas.width=size.x;traceCanvas.height=size.y;
    L.DomUtil.setPosition(traceCanvas,map.containerPointToLayerPoint([0,0]));
    const origin=map.getPixelBounds().min,scale=map.getZoomScale(map.getZoom(),18);
    function dot(i,color,radius){
      const p=nodes.get(graph.nodes[i].id);
      ctx.fillStyle=color;
      ctx.fillRect(p.x*scale-origin.x-radius,p.y*scale-origin.y-radius,radius*2,radius*2);
    }
    for(const [i,color] of settled)dot(i,color,2);
    for(const side of frontier)for(const i of side)dot(i,"#f3efb4",3);
  }
  if(redrawTrace.paint)map.off("moveend",redrawTrace.paint);
  redrawTrace.paint=paint;
  map.on("moveend",paint);
  steps=0;
  function advance(count){
    const end=Math.min(steps+count,r.order.length);
    while(steps<end){
      const entry=r.order[steps],side=Number(entry<0),u=side?-entry-1:entry;
      frontier[side].delete(u);
      settled.set(u,side?"#ff9d56":$("trace").selectedIndex?"#559afa":"#22d3ee");
      for(let i=r.offsets[steps];i<(r.offsets[steps+1]??r.discovered.length);i++)
        frontier[side].add(r.discovered[i]);
      steps++;
    }
    if(end===r.order.length && end>0 && count>0){overlay.clearLayers();line(r,"#4898ff");}
    paint();$("progress").textContent=steps+" / "+r.order.length;
  }
  advance(0);
  $("step").onclick=()=>advance(1);
  $("play").onclick=()=>{
    cancelAnimationFrame(playing);
    function tick(){advance(+$("speed").value);if(steps<r.order.length)playing=requestAnimationFrame(tick);}
    tick();
  };
}
$("pause").onclick=()=>cancelAnimationFrame(playing);
$("rewind").onclick=$("trace").onchange=()=>{cancelAnimationFrame(playing);redrawTrace();};
change(0);
