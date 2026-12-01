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
function edmondsKarp(edges, source, sink) {
  const flow = Object.fromEntries(edges.map((e) => [e.id, 0]));
  const steps = [{flow: {...flow}}];
  while (true) {
    const {path, reached} = shortestPath(residualArcs(edges, flow), source, sink);
    if (!path) {
      steps.push({flow: {...flow}, reached});
      return steps;
    }
    const bottleneck = d3.min(path, (arc) => arc.room);
    for (const arc of path) flow[arc.edge] += arc.forward ? bottleneck : -bottleneck;
    steps.push({flow: {...flow}, path});
  }
}

// ~~ static example ~~
// data
const exampleNodes = {S: [0.05, 0.5], A: [0.35, 0.1], B: [0.35, 0.9], C: [0.65, 0.1], D: [0.65, 0.9], T: [0.95, 0.5]};
const exampleEdges = [
  {id: "SA", u: "S", v: "A", c: 6},
  {id: "SB", u: "S", v: "B", c: 8},
  {id: "AB", u: "A", v: "B", c: 2},
  {id: "AD", u: "A", v: "D", c: 5},
  {id: "AC", u: "A", v: "C", c: 2},
  {id: "BD", u: "B", v: "D", c: 7},
  {id: "DT", u: "D", v: "T", c: 8},
  {id: "CT", u: "C", v: "T", c: 5}
];
const steps = edmondsKarp(exampleEdges, "S", "T");

// diagram
function networkDiagram(title, arcs, shaded, w, h = 300) {
  const radius = 18;
  const px = (id) => [30 + exampleNodes[id][0] * (w - 60), 40 + exampleNodes[id][1] * (h - 70)];

  const svg = d3.create("svg").attr("width", w).attr("height", h);
  svg.append("text").attr("x", 0).attr("y", 16).attr("font-weight", "bold").text(title);

  svg.append("defs").selectAll("marker").data(["black", "red", "steelblue"]).join("marker")
    .attr("id", (color) => `arrow-${color}`)
    .attr("viewBox", "0 0 10 10").attr("refX", 0).attr("refY", 5)
    .attr("markerUnits", "userSpaceOnUse").attr("markerWidth", 10).attr("markerHeight", 10).attr("orient", "auto")
    .append("path").attr("d", "M0,0L10,5L0,10z").attr("fill", (color) => color);

  for (const arc of arcs) {
    const [x1, y1] = px(arc.from);
    const [x2, y2] = px(arc.to);
    const length = Math.hypot(x2 - x1, y2 - y1);
    const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
    const [nx, ny] = [-dy * (arc.offset ?? 0), dx * (arc.offset ?? 0)]; // sideways shift

    svg.append("line")
      .attr("x1", x1 + dx * radius + nx).attr("y1", y1 + dy * radius + ny)
      .attr("x2", x2 - dx * (radius + 12) + nx).attr("y2", y2 - dy * (radius + 12) + ny)
      .attr("stroke", arc.color)
      .attr("stroke-width", arc.width ?? 1.5)
      .attr("marker-end", `url(#arrow-${arc.color})`);

    svg.append("text")
      .attr("x", (x1 + x2) / 2 - dy * 14 + nx).attr("y", (y1 + y2) / 2 + dx * 14 + ny)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("fill", arc.color)
      .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
      .text(arc.label);
  }

  const nodes = svg.selectAll("g").data(Object.keys(exampleNodes)).join("g")
    .attr("transform", (id) => `translate(${px(id)})`);
  nodes.append("circle").attr("r", radius).attr("fill", (id) => shaded.has(id) ? "lightblue" : "white").attr("stroke", "black");
  nodes.append("text").attr("text-anchor", "middle").attr("dy", "0.35em").text((id) => id);

  return svg.node();
}

// rail data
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

// max flow from sink to sources 
function solveRail(destroyed) {
  const intact = railLinks.filter((e) => !destroyed.has(e.id));
  const toSink = destinations.map((d) => ({id: `${d}-sink`, u: d, v: "sink", c: Infinity}));
  return edmondsKarp([...intact, ...toSink], source, "sink").at(-1);
}

const undamaged = solveRail(new Set());
const minCut = new Set(railLinks.filter((e) => undamaged.reached.has(e.u) && !undamaged.reached.has(e.v)).map((e) => e.id));

// state
let step = 0;
let destroyed = new Set();
let reveal = false;
let europe = null;

// ~~ drawing ~~
function drawDiagrams() {
  const container = document.getElementById("diagrams");
  const current = steps[step];
  const shaded = current.reached ?? new Set();
  const onPath = new Set(current.path?.map((arc) => arc.edge));
  const isCut = (e) => shaded.has(e.u) && !shaded.has(e.v);

  const flowEdges = exampleEdges.map((e) => ({
    from: e.u,
    to: e.v,
    label: `${current.flow[e.id]}/${e.c}`,
    color: onPath.has(e.id) || isCut(e) ? "red" : "black",
    width: 1 + (5 * current.flow[e.id]) / e.c
  }));

  const residual = residualArcs(exampleEdges, current.flow).map((arc) => ({
    from: arc.from,
    to: arc.to,
    label: arc.room,
    color: arc.forward ? "black" : "steelblue",
    offset: 5
  }));

  const half = (container.clientWidth - 20) / 2;
  container.replaceChildren(
    networkDiagram("Flow", flowEdges, shaded, half),
    networkDiagram("Residual graph", residual, shaded, half)
  );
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

// controls
function toggleLink(id) {
  if (destroyed.has(id)) destroyed.delete(id);
  else destroyed.add(id);
  drawMap();
  drawScore();
}

document.getElementById("prev").addEventListener("click", () => {
  step = Math.max(0, step - 1);
  drawDiagrams();
});

document.getElementById("next").addEventListener("click", () => {
  step = Math.min(steps.length - 1, step + 1);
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

window.addEventListener("resize", () => {
  drawDiagrams();
  drawMap();
});


drawDiagrams();
drawScore();
d3.json("data/europe.geojson").then((data) => {
  europe = data;
  drawMap();
});