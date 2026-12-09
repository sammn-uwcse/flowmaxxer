// ~~ algorithm helpers ~~

// residual edges
function residualArcs(edges, flow) {
  return edges
    .flatMap((e) => [
      {from: e.u, to: e.v, room: e.c - flow[e.id], edge: e.id, forward: true},
      {from: e.v, to: e.u, room: flow[e.id], edge: e.id, forward: false}
    ])
    .filter((arc) => arc.room > 0);
}

// BFS
function shortestPath(arcs, source, sink) {
  const cameFrom = new Map([[source, null]]);
  const queue = [source];
  while (queue.length > 0) {
    const node = queue.shift();
    for (const arc of arcs) {
      if (arc.from === node && !cameFrom.has(arc.to)) {
        cameFrom.set(arc.to, arc);
        queue.push(arc.to);
      }
    }
  }
  const reached = new Set(cameFrom.keys());
  if (!reached.has(sink)) return {path: null, reached};
  const path = [];
  for (let node = sink; node !== source; node = cameFrom.get(node).from) path.unshift(cameFrom.get(node));
  return {path, reached};
}

// Edmonds-Karp algorithm
// each step records the flow on every edge and the total flow so far;
// the last step (no path left) also records which nodes the search could still reach
function edmondsKarp(edges, source, sink) {
  const flow = Object.fromEntries(edges.map((e) => [e.id, 0]));
  let total = 0;
  const steps = [{flow: {...flow}, total}];
  while (true) {
    const {path, reached} = shortestPath(residualArcs(edges, flow), source, sink);
    if (!path) {
      steps.push({flow: {...flow}, total, reached});
      return steps;
    }
    const bottleneck = d3.min(path, (arc) => arc.room);
    for (const arc of path) flow[arc.edge] += arc.forward ? bottleneck : -bottleneck;
    total += bottleneck;
    steps.push({flow: {...flow}, total, path});
  }
}

// ~~ example graph ~~
// node positions are fractions of the drawing's width and height
const exampleNodes = {S: [0.05, 0.5], A: [0.3, 0.1], B: [0.3, 0.9], C: [0.7, 0.1], D: [0.7, 0.9], T: [0.95, 0.5]};

// edge order matters: it decides which shortest path BFS finds first
const exampleEdges = [
  ["S", "A", 6], ["S", "B", 8], ["A", "B", 2], ["A", "D", 5],
  ["A", "C", 2], ["B", "D", 7], ["D", "T", 8], ["C", "T", 5]
].map(([u, v, c]) => ({id: `${u}-${v}`, u, v, c}));

// ~~ user's graph ~~
// starts as a copy of the example; S (source) and T (sink) always exist
let nodes = {...exampleNodes};
let edges = exampleEdges.map((e) => ({...e}));
let steps = edmondsKarp(edges, "S", "T");
let selectedNode = null; // first endpoint of an edge being drawn

// ~~ diagram ~~
const NODE_RADIUS = 18;

// converts node positions (fractions) to pixels in a w × h drawing, and back
function layout(w, h) {
  return {
    toPixels: ([fx, fy]) => [30 + fx * (w - 60), 40 + fy * (h - 70)],
    toFraction: ([x, y]) => [(x - 30) / (w - 60), (y - 40) / (h - 70)]
  };
}

// line endpoints (trimmed to the node circles) and label position for an arc between two points
function arcGeometry([x1, y1], [x2, y2], offset = 0) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1; // || 1: avoids dividing by zero when two nodes overlap mid-drag
  const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
  const [nx, ny] = [-dy * offset, dx * offset]; // sideways shift
  return {
    x1: x1 + dx * NODE_RADIUS + nx, y1: y1 + dy * NODE_RADIUS + ny,
    x2: x2 - dx * (NODE_RADIUS + 12) + nx, y2: y2 - dy * (NODE_RADIUS + 12) + ny,
    labelX: (x1 + x2) / 2 - dy * 14 + nx, labelY: (y1 + y2) / 2 + dx * 14 + ny
  };
}

// drawn at w × h, then scaled by the browser to fit the page width (keeping its proportions)
function networkDiagram(title, nodes, arcs, shaded, w, h) {
  const {toPixels} = layout(w, h);
  const px = (id) => toPixels(nodes[id]);

  const svg = d3.create("svg").attr("viewBox", [0, 0, w, h]).attr("width", "100%");
  svg.append("text").attr("x", 0).attr("y", 16).attr("font-weight", "bold").text(title);

  svg.append("defs").selectAll("marker").data(["black", "red", "steelblue"]).join("marker")
    .attr("id", (color) => `arrow-${color}`)
    .attr("viewBox", "0 0 10 10").attr("refX", 0).attr("refY", 5)
    .attr("markerUnits", "userSpaceOnUse").attr("markerWidth", 10).attr("markerHeight", 10).attr("orient", "auto")
    .append("path").attr("d", "M0,0L10,5L0,10z").attr("fill", (color) => color);

  for (const arc of arcs) {
    const g = arcGeometry(px(arc.from), px(arc.to), arc.offset);

    svg.append("line")
      .datum(arc)
      .attr("x1", g.x1).attr("y1", g.y1)
      .attr("x2", g.x2).attr("y2", g.y2)
      .attr("stroke", arc.color)
      .attr("stroke-width", arc.width ?? 1.5)
      .attr("marker-end", `url(#arrow-${arc.color})`);

    svg.append("text")
      .datum(arc)
      .attr("x", g.labelX).attr("y", g.labelY)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("fill", arc.color)
      .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
      .text(arc.label);
  }

  const nodeGroups = svg.selectAll("g").data(Object.keys(nodes)).join("g")
    .attr("transform", (id) => `translate(${px(id)})`);
  nodeGroups.append("circle").attr("r", NODE_RADIUS).attr("fill", (id) => shaded.has(id) ? "lightblue" : "white").attr("stroke", "black");
  nodeGroups.append("text").attr("text-anchor", "middle").attr("dy", "0.35em").text((id) => id);

  return svg.node();
}

// draws a dashed curve through the middle of every edge that crosses the minimum cut
function drawCutLine(svgNode, reached, w, h) {
  const {toPixels} = layout(w, h);
  const crossing = edges.filter((e) => reached.has(e.u) !== reached.has(e.v));
  if (crossing.length === 0) return;

  const midpoints = crossing
    .map((e) => {
      const [x1, y1] = toPixels(nodes[e.u]);
      const [x2, y2] = toPixels(nodes[e.v]);
      return [(x1 + x2) / 2, (y1 + y2) / 2];
    })
    .sort((a, b) => a[1] - b[1]); // top to bottom

  // extend the curve to the top and bottom of the drawing
  const points = [[midpoints[0][0], 24], ...midpoints, [midpoints.at(-1)[0], h]];

  d3.select(svgNode).insert("path", "line") // underneath the edges and labels
    .attr("d", d3.line().curve(d3.curveCatmullRom)(points))
    .attr("fill", "none")
    .attr("stroke", "red")
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "6 4")
    .attr("pointer-events", "none");
}

// ~~ graph editing ~~

// keeps a node position (fraction) inside the drawing
const clamp = (f) => Math.min(1, Math.max(0, f));

// reruns the algorithm and redraws everything that shows the graph
function graphChanged() {
  steps = edmondsKarp(edges, "S", "T");
  step = 0;
  selectedNode = null;
  drawDiagrams();
}

// asks for a capacity: returns a positive number, 0 to delete, or null if cancelled
function askCapacity(current = "") {
  const answer = prompt("Capacity (0 or blank to delete):", current);
  if (answer === null) return null;
  const capacity = Number(answer);
  if (Number.isNaN(capacity) || capacity < 0) {
    alert("Capacity must be a positive number.");
    return null;
  }
  return capacity;
}

function addNode([fx, fy]) {
  const name = [..."ABCDEFGHIJKLMNOPQRUVWXYZ"].find((letter) => !(letter in nodes)); // S and T are taken
  if (!name) return;
  nodes[name] = [clamp(fx), clamp(fy)];
  graphChanged();
}

// selects a node (or nothing, with null) as the first endpoint of a new edge
function selectNode(id) {
  selectedNode = id;
  drawDiagrams();
}

// moving a node changes only the drawings, not the flow, so the current step and selection are kept
function moveNode(id, [fx, fy]) {
  nodes[id] = [clamp(fx), clamp(fy)];
  drawDiagrams();
}

function deleteNode(id) {
  if (id === "S" || id === "T") return;
  delete nodes[id];
  edges = edges.filter((e) => e.u !== id && e.v !== id);
  graphChanged();
}

function addEdge(from, to) {
  const existing = edges.find((e) => e.u === from && e.v === to);
  if (existing) return editEdge(existing.id);

  // edges in both directions between two nodes would draw on top of each other
  if (edges.some((e) => e.u === to && e.v === from)) {
    alert(`There is already an edge ${to} → ${from}. Edit that one instead.`);
    return;
  }

  const capacity = askCapacity();
  if (!capacity) return;
  edges.push({id: `${from}-${to}`, u: from, v: to, c: capacity});
  graphChanged();
}

function editEdge(id) {
  const edge = edges.find((e) => e.id === id);
  const capacity = askCapacity(edge.c);
  if (capacity === null) return;
  if (capacity === 0) edges = edges.filter((e) => e.id !== id);
  else edge.c = capacity;
  graphChanged();
}

function loadExample() {
  nodes = {...exampleNodes};
  edges = exampleEdges.map((e) => ({...e}));
  graphChanged();
}

function clearGraph() {
  nodes = {S: exampleNodes.S, T: exampleNodes.T};
  edges = [];
  graphChanged();
}

// ~~ rail data ~~
const stations = [
  {id: "MOS", name: "Moscow", lon: 37.62, lat: 55.75, label: "left"},
  {id: "SMO", name: "Smolensk", lon: 32.05, lat: 54.78},
  {id: "BRY", name: "Bryansk", lon: 34.36, lat: 53.25, label: "below"},
  {id: "KIE", name: "Kiev", lon: 30.52, lat: 50.45, label: "below"},
  {id: "MIN", name: "Minsk", lon: 27.56, lat: 53.9},
  {id: "VIL", name: "Vilnius", lon: 25.28, lat: 54.69},
  {id: "KAU", name: "Kaliningrad", lon: 20.5, lat: 54.71, label: "left"},
  {id: "GRO", name: "Grodno", lon: 23.83, lat: 53.68, label: "left"},
  {id: "BRE", name: "Brest", lon: 23.69, lat: 52.1, label: "below"},
  {id: "LVO", name: "Lvov", lon: 24.03, lat: 49.84},
  {id: "CHO", name: "Chop", lon: 22.2, lat: 48.43, label: "below"},
  {id: "CHE", name: "Chernovtsy", lon: 25.94, lat: 48.29, label: "below"},
  {id: "UNG", name: "Ungheni", lon: 27.8, lat: 47.21, label: "below"},
  {id: "BIA", name: "Białystok", lon: 23.16, lat: 53.13},
  {id: "WAR", name: "Warsaw", lon: 21.01, lat: 52.23, label: "left"},
  {id: "PRZ", name: "Przemyśl", lon: 22.77, lat: 49.78, label: "left"},
  {id: "KRA", name: "Kraków", lon: 19.94, lat: 50.06, label: "left"},
  {id: "KOS", name: "Košice", lon: 21.26, lat: 48.72, label: "left"},
  {id: "BER", name: "East Berlin", lon: 13.4, lat: 52.52, label: "below"},
  {id: "PRA", name: "Prague", lon: 14.42, lat: 50.08, label: "left"},
  {id: "BUD", name: "Budapest", lon: 19.04, lat: 47.5, label: "left"},
  {id: "BUC", name: "Bucharest", lon: 26.1, lat: 44.43, label: "below"}
];
const stationById = new Map(stations.map((s) => [s.id, s]));
const source = "MOS";
const destinations = ["BER", "PRA", "BUD", "BUC"];

// placeholder capacities
const railLinks = [
  ["MOS", "SMO", 60], ["MOS", "BRY", 55], ["SMO", "MIN", 40], ["SMO", "VIL", 20],
  ["BRY", "KIE", 50], ["BRY", "MIN", 10], ["MIN", "VIL", 15], ["MIN", "BRE", 35],
  ["MIN", "GRO", 12], ["VIL", "GRO", 14], ["VIL", "KAU", 18], ["KIE", "LVO", 20],
  ["KIE", "CHE", 14], ["KIE", "UNG", 12], ["LVO", "CHO", 14], ["LVO", "PRZ", 12],
  ["GRO", "BIA", 6], ["BRE", "WAR", 18], ["KAU", "WAR", 5], ["BIA", "WAR", 14],
  ["PRZ", "KRA", 16], ["CHO", "KOS", 5], ["CHO", "BUD", 7], ["UNG", "BUC", 9],
  ["CHE", "BUC", 4], ["WAR", "BER", 40], ["WAR", "KRA", 6], ["KRA", "PRA", 25],
  ["KOS", "PRA", 15]
].map(([u, v, c]) => ({id: `${u}-${v}`, u, v, c}));

// max flow from the source to all destinations, without the destroyed links
function solveRail(destroyed) {
  const intact = railLinks.filter((e) => !destroyed.has(e.id));
  const toSink = destinations.map((d) => ({id: `${d}-sink`, u: d, v: "sink", c: Infinity}));
  return edmondsKarp([...intact, ...toSink], source, "sink").at(-1);
}

const undamaged = solveRail(new Set());
const minCut = new Set(railLinks.filter((e) => undamaged.reached.has(e.u) && !undamaged.reached.has(e.v)).map((e) => e.id));

// ~~ state ~~
let step = 0;
let destroyed = new Set();
let reveal = false;
let europe = null;

// ~~ drawing ~~
// makes a drawn diagram (w × h) editable: add, connect, move and delete nodes, and edit capacities
function addEditing(svgNode, w, h) {
  const {toPixels, toFraction} = layout(w, h);
  const svg = d3.select(svgNode);
  const nodeGroups = svg.selectAll("g");

  // a wide invisible line along each edge, so thin edges are easy to click
  svg.selectAll("line").filter((d) => d?.edge).each(function (d) {
    svg.insert("line", "g") // below the nodes
      .datum(d)
      .attr("x1", this.getAttribute("x1")).attr("y1", this.getAttribute("y1"))
      .attr("x2", this.getAttribute("x2")).attr("y2", this.getAttribute("y2"))
      .attr("stroke", "transparent")
      .attr("stroke-width", 16);
  });

  // the selected node is outlined while it waits for the second endpoint
  nodeGroups.select("circle").attr("stroke-width", (id) => (id === selectedNode ? 4 : 1));

  // click empty space: add a node (or cancel a started edge)
  svg.on("click", (event) => {
    if (event.target !== svgNode) return;
    if (selectedNode) selectNode(null);
    else addNode(toFraction(d3.pointer(event)));
  });

  // click an edge or its label: change its capacity (or cancel a started edge)
  svg.selectAll("line, text").filter((d) => d?.edge)
    .style("cursor", "pointer")
    .on("click", (event, d) => {
      if (selectedNode) selectNode(null);
      else editEdge(d.edge);
    });

  // click two nodes in turn: connect them (clicking the first one again cancels)
  nodeGroups.on("click", (event, id) => {
    if (!selectedNode) return selectNode(id);
    if (selectedNode === id) return selectNode(null);
    const from = selectedNode;
    selectNode(null);
    addEdge(from, id);
  });

  // a delete button sits beside the selected node (S and T can't be deleted)
  const deleteButton = svg.append("g")
    .style("cursor", "pointer")
    .on("click", () => deleteNode(selectedNode));
  if (selectedNode && selectedNode !== "S" && selectedNode !== "T") {
    const [x, y] = toPixels(nodes[selectedNode]);
    deleteButton.attr("transform", `translate(${x + NODE_RADIUS},${y - NODE_RADIUS})`);
    deleteButton.append("title").text(`Delete ${selectedNode}`);
    deleteButton.append("circle").attr("r", 10).attr("fill", "firebrick");
    deleteButton.append("text").attr("text-anchor", "middle").attr("dy", "0.35em").attr("fill", "white").attr("font-weight", "bold").text("×");
  }

  // drag a node: select and move it (the delete button hides until it's dropped)
  // shows `id` at (x, y), with its edges following
  function showNodeAt(id, [x, y]) {
    const position = (node) => (node === id ? [x, y] : toPixels(nodes[node]));
    nodeGroups.filter((node) => node === id).attr("transform", `translate(${x},${y})`);
    svg.selectAll("line").filter((d) => d?.from === id || d?.to === id).each(function (d) {
      const g = arcGeometry(position(d.from), position(d.to));
      d3.select(this).attr("x1", g.x1).attr("y1", g.y1).attr("x2", g.x2).attr("y2", g.y2);
    });
    svg.selectAll("text").filter((d) => d?.from === id || d?.to === id).each(function (d) {
      const g = arcGeometry(position(d.from), position(d.to));
      d3.select(this).attr("x", g.labelX).attr("y", g.labelY);
    });
  }

  nodeGroups
    .style("cursor", "move")
    .call(d3.drag()
      .container(svgNode)
      .clickDistance(3) // moving less than this counts as a click
      .subject((event, id) => {
        const [x, y] = toPixels(nodes[id]);
        return {x, y, moved: false};
      })
      .on("drag", (event, id) => {
        const [startX, startY] = toPixels(nodes[id]);
        if (!event.subject.moved && Math.hypot(event.x - startX, event.y - startY) < 3) return; // still a click
        event.subject.moved = true;

        selectedNode = id; // set directly: redrawing mid-drag would interrupt the drag
        nodeGroups.select("circle").attr("stroke-width", (node) => (node === id ? 4 : 1));
        deleteButton.attr("display", "none");
        showNodeAt(id, [event.x, event.y]);
      })
      .on("end", (event, id) => {
        if (event.subject.moved) moveNode(id, toFraction([event.x, event.y])); // otherwise it was a click, handled above
      }));
}

function drawDiagrams() {
  const container = document.getElementById("diagrams");
  const current = steps[step];
  const shaded = current.reached ?? new Set();
  const onPath = new Set(current.path?.map((arc) => arc.edge));
  const isCut = (e) => shaded.has(e.u) && !shaded.has(e.v);

  const flowEdges = edges.map((e) => ({
    edge: e.id,
    from: e.u,
    to: e.v,
    label: `${current.flow[e.id]}/${e.c}`,
    color: onPath.has(e.id) || isCut(e) ? "red" : "black",
    width: 1 + (5 * current.flow[e.id]) / e.c
  }));

  const residual = residualArcs(edges, current.flow).map((arc) => ({
    from: arc.from,
    to: arc.to,
    label: arc.room,
    color: arc.forward ? "black" : "steelblue",
    offset: 5
  }));

  const finished = Boolean(current.reached);
  const flowTitle = finished ? `Flow: finished, max flow = ${current.total}` : "Flow";
  const flowDiagram = networkDiagram(flowTitle, nodes, flowEdges, shaded, 400, 300);
  addEditing(flowDiagram, 400, 300);
  const residualDiagram = networkDiagram("Residual graph", nodes, residual, shaded, 400, 300);

  if (finished) {
    drawCutLine(flowDiagram, current.reached, 400, 300);
    drawCutLine(residualDiagram, current.reached, 400, 300);
  }

  container.replaceChildren(flowDiagram, residualDiagram);
}

function drawMap() {
  if (!europe) return;
  const container = document.getElementById("map");
  container.style.position = "relative";
  const width = container.clientWidth;
  const height = width * 0.75;
  const projection = d3.geoConicConformal().rotate([-25, 0])
    .fitExtent([[80, 30], [width - 80, height - 30]], {type: "MultiPoint", coordinates: stations.map((s) => [s.lon, s.lat])});
  const point = (id) => projection([stationById.get(id).lon, stationById.get(id).lat]);

  function linkColor(e) {
    if (destroyed.has(e.id)) return "#f4a6a6";
    if (reveal && minCut.has(e.id)) return "red";
    return "black";
  }

  const countryColors = {ussr: "#f6e3e3", sat: "#e6ebf2", other: "#f3f3f1"};
  const labelOffset = {right: [8, 4, "start"], left: [-8, 4, "end"], below: [0, 18, "middle"]};

  const svg = d3.create("svg").attr("width", width).attr("height", height);

  const tooltip = d3.create("div")
    .style("position", "absolute")
    .style("pointer-events", "none")
    .style("background", "white")
    .style("border", "1px solid #ccc")
    .style("padding", "2px 6px")
    .style("display", "none");

  svg.append("g").selectAll("path").data(europe.features).join("path")
    .attr("d", d3.geoPath(projection))
    .attr("fill", (d) => countryColors[d.properties.role])
    .attr("stroke", "white");

  const links = svg.append("g").selectAll("g").data(railLinks).join("g")
    .style("cursor", "pointer")
    .on("click", (event, e) => toggleLink(e.id))
    .on("mousemove", (event, e) => {
      const [x, y] = d3.pointer(event, svg.node());
      tooltip.style("display", null).style("left", `${x + 12}px`).style("top", `${y + 12}px`).text(`${e.c} kt/day`);
    })
    .on("mouseleave", () => tooltip.style("display", "none"));

  links.append("line")
    .attr("x1", (e) => point(e.u)[0]).attr("y1", (e) => point(e.u)[1])
    .attr("x2", (e) => point(e.v)[0]).attr("y2", (e) => point(e.v)[1])
    .attr("stroke", linkColor)
    .attr("stroke-width", (e) => 1.5 + e.c / 8);

  links.append("line")
    .attr("x1", (e) => point(e.u)[0]).attr("y1", (e) => point(e.u)[1])
    .attr("x2", (e) => point(e.v)[0]).attr("y2", (e) => point(e.v)[1])
    .attr("stroke", "transparent")
    .attr("stroke-width", 16);

  const cities = svg.append("g").attr("pointer-events", "none").selectAll("g").data(stations).join("g")
    .attr("transform", (s) => `translate(${point(s.id)})`);

  cities.append("circle")
    .attr("r", (s) => (destinations.includes(s.id) || s.id === source ? 7 : 4))
    .attr("fill", (s) => (destinations.includes(s.id) ? "white" : "black"))
    .attr("stroke", "black")
    .attr("stroke-width", 2);

  cities.append("text")
    .attr("x", (s) => labelOffset[s.label ?? "right"][0])
    .attr("y", (s) => labelOffset[s.label ?? "right"][1])
    .attr("text-anchor", (s) => labelOffset[s.label ?? "right"][2])
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
    .text((s) => s.name);

  container.replaceChildren(svg.node(), tooltip.node());
}

function drawScore() {
  const getsThrough = solveRail(destroyed).flow;
  const delivered = d3.sum(destinations, (d) => getsThrough[`${d}-sink`]);
  const spent = d3.sum(railLinks.filter((e) => destroyed.has(e.id)), (e) => e.c);
  document.getElementById("score").textContent = `Getting through: ${delivered} kt/day · Destroyed: ${spent} kt/day`;
}

// ~~ controls ~~
function toggleLink(id) {
  if (destroyed.has(id)) destroyed.delete(id);
  else destroyed.add(id);
  drawMap();
  drawScore();
}

document.getElementById("load-example").addEventListener("click", loadExample);
document.getElementById("clear-graph").addEventListener("click", clearGraph);

// Escape cancels a started edge
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && selectedNode) selectNode(null);
});

// stepping through the algorithm also clears any selection
document.getElementById("prev").addEventListener("click", () => {
  step = Math.max(0, step - 1);
  selectedNode = null;
  drawDiagrams();
});

document.getElementById("next").addEventListener("click", () => {
  step = Math.min(steps.length - 1, step + 1);
  selectedNode = null;
  drawDiagrams();
});

document.getElementById("reveal").addEventListener("change", (event) => {
  reveal = event.target.checked;
  drawMap();
});

document.getElementById("clear").addEventListener("click", () => {
  destroyed = new Set();
  drawMap();
  drawScore();
});

window.addEventListener("resize", drawMap);

// ~~ start ~~
drawDiagrams();
drawScore();
d3.json("data/europe.geojson").then((data) => {
  europe = data;
  drawMap();
});