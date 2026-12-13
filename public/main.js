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
const exampleNodes = {S: [0.05, 0.5], A: [0.35, 0.1], B: [0.35, 0.9], C: [0.65, 0.9], D: [0.65, 0.1], T: [0.95, 0.5]};

// with ties going alphabetically (see byName), this example's fourth path uses a backward edge, C → A
const exampleEdges = [
  ["S", "A", 6], ["S", "B", 8], ["A", "B", 2], ["A", "C", 5],
  ["A", "D", 2], ["B", "C", 7], ["C", "T", 8], ["D", "T", 5]
].map(([u, v, c]) => ({id: `${u}-${v}`, u, v, c}));

// in the diagrams, the search tries each node's neighbors in alphabetical order, so when two shortest paths tie,
// the one that's first alphabetically wins: a rule readers can check, whatever order they drew the edges in
const byName = (edges) => [...edges].sort((a, b) => a.u.localeCompare(b.u) || a.v.localeCompare(b.v));

// how many shortest paths with room the search could have chosen from (1 means no tie)
function shortestPathCount(arcs, source, sink) {
  const distance = new Map([[source, 0]]);
  const ways = new Map([[source, 1]]);
  const queue = [source];
  while (queue.length) {
    const node = queue.shift();
    for (const arc of arcs.filter((a) => a.from === node)) {
      if (!distance.has(arc.to)) {
        distance.set(arc.to, distance.get(node) + 1);
        ways.set(arc.to, 0);
        queue.push(arc.to);
      }
      if (distance.get(arc.to) === distance.get(node) + 1) ways.set(arc.to, ways.get(arc.to) + ways.get(node));
    }
  }
  return ways.get(sink) ?? 0;
}

// ~~ user's graph ~~
// starts as a copy of the example; S (source) and T (sink) always exist
let nodes = {...exampleNodes};
let edges = exampleEdges.map((e) => ({...e}));
let steps = edmondsKarp(byName(edges), "S", "T");
let views = stepViews(steps);
let step = 0; // which of the views is shown
let selectedNode = null; // first endpoint of an edge being drawn

// what Previous/Next steps through: the empty graph; then for each path, finding it in the residual graph
// ("find") and pushing flow along it ("push"); then the finished flow. Each view points at one of the algorithm's steps.
function stepViews(steps) {
  const views = [{step: 0}];
  for (let k = 1; k < steps.length - 1; k++) views.push({step: k, phase: "find"}, {step: k, phase: "push"});
  views.push({step: steps.length - 1});
  return views;
}

// every color the page draws with, the same in all three sections, and distinct with red–green color blindness:
// steelblue for the path (or route) being added, a lighter blue for flow already sent, gold for the edges on the
// minimum cut (with a black dashed line across them), red for what's destroyed or closed.
// Backward residual edges are also dashed, so they don't depend on color.
const COLORS = {
  path: "steelblue",   // the path (or route) being found or pushed
  pathText: "#36648b", // the same blue, darker, for readable text
  flow: "#9dbcdb",     // flow already sent, on the maps
  cut: "#d9a300",      // edges on the minimum cut
  cutText: "#806400",  // the same gold, darker, for readable text
  cutLine: "black",    // the minimum cut's dashed line
  backward: "#888",    // backward residual edges (dashed)
  reached: "lightblue", // nodes the last search reached
  unused: "#bbb",      // map links with no flow
  lost: "#d62728"      // destroyed or closed links, and traffic that can't get through
};
// labels in the path's or the cut's color use their darker shades
const textColor = (color) => (color === COLORS.path ? COLORS.pathText : color === COLORS.cut ? COLORS.cutText : color);
const markerId = (color) => `arrow-${color.replace(/[^a-z0-9]/gi, "")}`; // an arrowhead per color, named after it

// ~~ diagram ~~
const NODE_RADIUS = 18;
const [DIAGRAM_W, DIAGRAM_H] = [400, 300]; // drawing size; the browser scales it to fit

// converts node positions (fractions) to pixels in a w × h drawing, and back
function layout(w, h) {
  return {
    toPixels: ([fx, fy]) => [30 + fx * (w - 60), 30 + fy * (h - 60)],
    toFraction: ([x, y]) => [(x - 30) / (w - 60), (y - 30) / (h - 60)]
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
function networkDiagram(nodes, arcs, shaded, w, h) {
  const {toPixels} = layout(w, h);
  const px = (id) => toPixels(nodes[id]);

  const svg = d3.create("svg").attr("viewBox", [0, 0, w, h]).attr("width", "100%");

  svg.append("defs").selectAll("marker").data([...new Set(arcs.map((arc) => arc.color))]).join("marker")
    .attr("id", markerId)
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
      .attr("stroke-width", 1.5)
      .attr("stroke-dasharray", arc.dashed ? "4 3" : null)
      .attr("marker-end", `url(#${markerId(arc.color)})`);

    svg.append("text")
      .datum(arc)
      .attr("x", g.labelX).attr("y", g.labelY)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .attr("fill", textColor(arc.color))
      .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
      .text(arc.label);
  }

  const nodeGroups = svg.selectAll("g").data(Object.keys(nodes)).join("g")
    .attr("transform", (id) => `translate(${px(id)})`);
  nodeGroups.append("circle").attr("r", NODE_RADIUS).attr("fill", (id) => shaded.has(id) ? COLORS.reached : "white").attr("stroke", "black");
  nodeGroups.append("text").attr("text-anchor", "middle").attr("dy", "0.35em").text((id) => id);

  return svg.node();
}

// the look shared by every minimum-cut line (diagrams and rail map)
function styleCutLine(path) {
  path
    .attr("fill", "none")
    .attr("stroke", COLORS.cutLine)
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "6 4")
    .attr("pointer-events", "none");
}

// adds the minimum cut to a diagram: the border between the nodes the last search reached and the rest,
// found the same way as on the rail map (see frontierLines), so it crosses exactly the edges between them
function drawCutLine(svgNode, reached) {
  const {toPixels} = layout(DIAGRAM_W, DIAGRAM_H);
  const ids = Object.keys(nodes);
  const lines = frontierLines(ids.map((id) => toPixels(nodes[id])), ids.map((id) => reached.has(id)), DIAGRAM_W, DIAGRAM_H);
  d3.select(svgNode).insert("path", "line") // underneath the edges and labels
    .attr("d", lines.map((line) => d3.line().curve(d3.curveBasis)(line)).join(""))
    .call(styleCutLine);
}

// ~~ graph editing ~~

// keeps a node position (fraction) inside the drawing
const clamp = (f) => Math.min(1, Math.max(0, f));

// reruns the algorithm and redraws everything that shows the graph
function graphChanged() {
  steps = edmondsKarp(byName(edges), "S", "T");
  views = stepViews(steps);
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
// name and label (where the name goes) are only given for the source and destinations, the only stations that are named
const stations = [
  {id: "MOS", name: "Moscow", lon: 37.62, lat: 55.75, label: "left"},
  {id: "SMO", lon: 32.05, lat: 54.78},
  {id: "BRY", lon: 34.36, lat: 53.25},
  {id: "KIE", lon: 30.52, lat: 50.45},
  {id: "MIN", lon: 27.56, lat: 53.9},
  {id: "VIL", lon: 25.28, lat: 54.69},
  {id: "KAU", lon: 20.5, lat: 54.71},
  {id: "GRO", lon: 23.83, lat: 53.68},
  {id: "BRE", lon: 23.69, lat: 52.1},
  {id: "LVO", lon: 24.03, lat: 49.84},
  {id: "CHO", lon: 22.2, lat: 48.43},
  {id: "CHE", lon: 25.94, lat: 48.29},
  {id: "UNG", lon: 27.8, lat: 47.21},
  {id: "BIA", lon: 23.16, lat: 53.13},
  {id: "WAR", lon: 21.01, lat: 52.23},
  {id: "PRZ", lon: 22.77, lat: 49.78},
  {id: "KRA", lon: 19.94, lat: 50.06},
  {id: "KOS", lon: 21.26, lat: 48.72},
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
  return railSteps(destroyed).at(-1);
}

// every step of Edmonds–Karp from Moscow to the destinations (joined to one sink), without the destroyed links
function railSteps(destroyed) {
  const intact = railLinks.filter((e) => !destroyed.has(e.id));
  const toSink = destinations.map((d) => ({id: `${d}-sink`, u: d, v: "sink", c: Infinity}));
  return edmondsKarp([...intact, ...toSink], source, "sink");
}

const undamagedSteps = railSteps(new Set());
const undamaged = undamagedSteps.at(-1);
const minCut = new Set(railLinks.filter((e) => undamaged.reached.has(e.u) && !undamaged.reached.has(e.v)).map((e) => e.id));

// ~~ rail map state ~~
let destroyed = new Set(); // the reader's strikes
let railStep = null; // the step shown when stepping through the algorithm; null for the puzzle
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
  const view = views[step];
  const current = steps[view.step];
  const flow = view.phase === "find" ? steps[view.step - 1].flow : current.flow; // finding a path doesn't change the flow yet
  const shaded = current.reached ?? new Set();
  const onPath = new Set(current.path?.map((arc) => arc.edge));
  const isCut = (e) => shaded.has(e.u) && !shaded.has(e.v);
  // in the residual graph: when finding, the path's own residual edges; when pushing, both residual edges of each changed edge
  const pathArcs = new Set(current.path?.map((arc) => `${arc.edge} ${arc.forward}`));
  const inResidualPath = (arc) => (view.phase === "find" ? pathArcs.has(`${arc.edge} ${arc.forward}`) : view.phase === "push" && onPath.has(arc.edge));

  const flowEdges = edges.map((e) => ({
    edge: e.id,
    from: e.u,
    to: e.v,
    label: `${flow[e.id]}/${e.c}`,
    color: isCut(e) ? COLORS.cut : onPath.has(e.id) ? COLORS.path : "black"
  }));

  const residual = residualArcs(edges, flow).map((arc) => ({
    from: arc.from,
    to: arc.to,
    label: arc.room,
    color: inResidualPath(arc) ? COLORS.path : arc.forward ? "black" : COLORS.backward,
    dashed: !arc.forward,
    offset: 5
  }));

  const finished = Boolean(current.reached);
  const pathCount = steps.length - 2;
  const total = view.phase === "find" ? steps[view.step - 1].total : current.total;
  document.getElementById("flow-title").textContent = finished ? `Flow: finished, max flow = ${current.total}`
    : view.phase ? `Flow: path ${view.step} of ${pathCount} ${view.phase === "find" ? "found" : "pushed"}, total ${total}` : "Flow";

  const flowDiagram = networkDiagram(nodes, flowEdges, shaded, DIAGRAM_W, DIAGRAM_H);
  addEditing(flowDiagram, DIAGRAM_W, DIAGRAM_H);
  const residualDiagram = networkDiagram(nodes, residual, shaded, DIAGRAM_W, DIAGRAM_H);

  if (finished) {
    drawCutLine(flowDiagram, current.reached);
    drawCutLine(residualDiagram, current.reached);
  }

  document.getElementById("flow").replaceChildren(flowDiagram);
  document.getElementById("residual").replaceChildren(residualDiagram);
  showStepNote(stepNote(view, flow));
}

// the note under the diagrams for a view: one explanation, in reading order, and the edges (or nodes) it's about in
// each diagram ({diagram: "flow" or "residual", from, to} or {diagram, node}), which hovering the note points out
function stepNote(view, flow) {
  const current = steps[view.step];
  const edge = (id) => edges.find((e) => e.id === id);
  const name = (from, to) => `${from} → ${to}`;
  const inFlow = (e) => ({diagram: "flow", from: e.u, to: e.v});
  const forwardArc = (e) => ({diagram: "residual", from: e.u, to: e.v}); // room left
  const backwardArc = (e) => ({diagram: "residual", from: e.v, to: e.u}); // flow that could be undone

  if (view.step === 0) {
    const e = edges[0];
    if (!e) return {text: "Add nodes and edges to build a graph, then step through it.", targets: []};
    return {
      text: `The flow graph (left) shows each edge's flow/capacity; the residual graph (right) shows how much room each edge has left: ` +
        `capacity − flow. Nothing has flowed yet, so ${name(e.u, e.v)} has room ${e.c} − 0 = ${e.c}.`,
      targets: [inFlow(e), forwardArc(e)]
    };
  }

  if (view.phase === "find") {
    const narrowest = d3.least(current.path, (arc) => arc.room);
    const e = edge(narrowest.edge);
    const nodesOf = [current.path[0].from, ...current.path.map((arc) => arc.to)].join(" → ");
    let text = `Path ${view.step}: breadth-first search in the residual graph finds the shortest path with room left, ${nodesOf}. `;
    const choices = shortestPathCount(residualArcs(edges, flow), "S", "T");
    if (choices > 1) text += `(${choices} paths tie for shortest; ties go to the alphabetically first neighbor.) `;
    const targets = [];
    if (narrowest.forward) {
      text += `Its narrowest edge is ${name(e.u, e.v)}, with room ${e.c} − ${flow[e.id]} = ${narrowest.room}.`;
      targets.push(inFlow(e), forwardArc(e));
    } else {
      text += `Its narrowest edge is the backward edge ${name(e.v, e.u)}: the ${narrowest.room} on ${name(e.u, e.v)} that could be undone.`;
      targets.push(inFlow(e), backwardArc(e));
    }
    const back = current.path.find((arc) => !arc.forward && arc !== narrowest);
    if (back) {
      const b = edge(back.edge);
      text += ` It also goes backward along ${name(b.v, b.u)}, which undoes some of the flow on ${name(b.u, b.v)} and sends it another way.`;
      targets.push(inFlow(b), backwardArc(b));
    }
    return {text, targets};
  }

  if (view.phase === "push") {
    const before = steps[view.step - 1].flow;
    const amount = current.total - steps[view.step - 1].total;
    const narrowest = d3.least(current.path, (arc) => arc.room);
    const e = edge(narrowest.edge);
    let text = `Push ${amount} along the path in the flow graph: the total flow is now ${current.total}. `;
    const targets = [];
    if (narrowest.forward) {
      text += `${name(e.u, e.v)} is now full (${flow[e.id]}/${e.c}), so in the residual graph its forward edge is gone, ` +
        `and its backward edge ${name(e.v, e.u)} has room ${flow[e.id]}: flow that could be undone.`;
      targets.push(inFlow(e), backwardArc(e));
    } else {
      text += `${name(e.u, e.v)}'s flow drops to 0, so its backward edge is gone and its full room, ${e.c}, is back.`;
      targets.push(inFlow(e), forwardArc(e));
    }
    const back = current.path.find((arc) => !arc.forward && arc !== narrowest);
    if (back) {
      const b = edge(back.edge);
      text += ` ${name(b.u, b.v)} drops from ${before[b.id]} to ${flow[b.id]} (${amount} rerouted), so it has room ${b.c - flow[b.id]} again.`;
      targets.push(inFlow(b), forwardArc(b));
    }
    return {text, targets};
  }

  const cut = edges.filter((e) => current.reached.has(e.u) && !current.reached.has(e.v));
  return {
    text: `No path with room reaches T in the residual graph: the search stops at the shaded nodes. In the flow graph, every edge ` +
      `from a shaded node to an unshaded one is full. Those edges are the minimum cut: ` +
      `${cut.map((e) => e.c).join(" + ") || 0} = ${current.total}, the maximum flow.`,
    targets: [{diagram: "residual", node: "T"}, ...cut.map(inFlow)]
  };
}

// shows the note under the diagrams (making it the first time). Hovering it, focusing it or tapping it points out its targets.
let noteTargets = [];
function showStepNote({text, targets}) {
  let note = document.getElementById("flow-note");
  if (!note) {
    note = document.createElement("div");
    note.id = "flow-note";
    note.tabIndex = 0; // keyboard users can focus it to see the pointers
    document.getElementById("diagrams").after(note);
    note.addEventListener("mouseenter", () => drawNotePointers(true));
    note.addEventListener("mouseleave", () => drawNotePointers(false));
    note.addEventListener("focus", () => drawNotePointers(true));
    note.addEventListener("blur", () => drawNotePointers(false));
    note.addEventListener("click", () => drawNotePointers(!document.querySelector("#note-pointers *")));
  }
  noteTargets = targets;
  const hint = Object.assign(document.createElement("span"), {className: "hint", textContent: "Hover here to point them out."});
  hint.hidden = !targets.length;
  note.replaceChildren(text, hint);
  placeNote();
  drawNotePointers(note.matches(":hover"));
}

// centers the note under the two diagrams, straddling both
function placeNote() {
  const note = document.getElementById("flow-note");
  const panels = [...document.querySelectorAll("#diagrams section")].map((p) => p.getBoundingClientRect());
  if (!note || !panels.length) return;
  const [left, right] = [d3.min(panels, (r) => r.left), d3.max(panels, (r) => r.right)];
  const width = Math.min(640, right - left);
  note.style.width = `${width}px`;
  note.style.marginLeft = `${(left + right) / 2 - width / 2 - note.parentElement.getBoundingClientRect().left}px`;
}

// speech-bubble tails from the note to each target, with a rounded outline around it; drawn over the page, or cleared
function drawNotePointers(show) {
  let overlay = document.getElementById("note-pointers");
  if (!overlay) overlay = d3.select("body").append("svg").attr("id", "note-pointers").node();
  const svg = d3.select(overlay).html("");
  const note = document.getElementById("flow-note");
  if (!show || !note) return;
  const page = document.documentElement.getBoundingClientRect(); // page coordinates, so the drawing scrolls with the page
  svg.attr("width", document.documentElement.scrollWidth).attr("height", document.documentElement.scrollHeight);
  const box = note.getBoundingClientRect();

  // where each target is, with a rounded outline around it in the note's style (so it doesn't look like a node)
  const pad = 3;
  const found = noteTargets.map((target) => {
    const diagram = d3.select(`#${target.diagram} svg`);
    const element = target.node
      ? diagram.selectAll("g").filter((id) => id === target.node).select("circle").node()
      : diagram.selectAll("text").filter((d) => d?.from === target.from && d?.to === target.to).node();
    if (!element) return null;
    const r = element.getBoundingClientRect();
    const outline = {x: r.left - page.left - pad, y: r.top - page.top - pad, width: r.width + 2 * pad, height: r.height + 2 * pad};
    return {outline, x: outline.x + outline.width / 2, y: outline.y + outline.height / 2};
  }).filter(Boolean);

  // each tail starts on the note's nearest edge, under its target as far as it can; tails are spread at least 26px
  // apart, in the same left-to-right order as their targets, so they don't pile up
  const [left, right] = [box.left - page.left + 16, box.right - page.left - 16];
  for (const side of [true, false]) { // targets above the note, then below it
    const group = found.filter((t) => (t.y < box.top - page.top) === side).sort((a, b) => a.x - b.x);
    group.forEach((t, i) => { t.baseX = Math.max(left + i * 26, Math.min(right - (group.length - 1 - i) * 26, t.x)); });
    for (let i = 1; i < group.length; i++) group[i].baseX = Math.max(group[i].baseX, group[i - 1].baseX + 26);
    for (const t of group) t.baseY = (side ? box.top : box.bottom) - page.top;
  }

  for (const {outline, x, y, baseX, baseY} of found) {
    const [dx, dy] = [x - baseX, y - baseY];
    const toEdge = Math.min(Math.abs(outline.width / 2 / (dx || 1e-9)), Math.abs(outline.height / 2 / (dy || 1e-9))); // center to outline
    const [tipX, tipY] = [x - dx * toEdge, y - dy * toEdge];
    svg.append("path")
      .attr("d", `M${baseX - 7},${baseY}L${tipX},${tipY}L${baseX + 7},${baseY}`)
      .attr("fill", "white").attr("fill-opacity", 0.6) // see-through, so the diagram still shows behind it
      .attr("stroke", "#444").attr("stroke-width", 1.5).attr("stroke-linejoin", "round");
    // covers the note's border where the tail meets it, so the two read as one shape
    svg.append("line")
      .attr("x1", baseX - 6).attr("x2", baseX + 6).attr("y1", baseY).attr("y2", baseY)
      .attr("stroke", "white").attr("stroke-width", 3);
    svg.append("rect")
      .attr("x", outline.x).attr("y", outline.y).attr("width", outline.width).attr("height", outline.height)
      .attr("rx", 4)
      .attr("fill", "none").attr("stroke", "#444").attr("stroke-width", 1.5);
  }
}

// the minimum cut on the map: the frontier between stations freight can still reach (reachable[i] true) and the rest.
// A Voronoi diagram gives each station the area closest to it; the frontier is every border between a reachable
// station's area and an unreachable one's, so every cut link crosses it. Returns the frontier as continuous lines.
function frontierLines(points, reachable, width, height) {
  const voronoi = d3.Delaunay.from(points).voronoi([0, 0, width, height]);
  const key = ([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`;
  const segments = [];

  for (let i = 0; i < points.length; i++) {
    for (const j of voronoi.delaunay.neighbors(i)) {
      if (j < i || reachable[i] === reachable[j]) continue; // each pair once, and only across the frontier

      // the border between two areas is the two corners their outlines share
      const cornersOfJ = new Set(voronoi.cellPolygon(j).map(key));
      const shared = new Map(voronoi.cellPolygon(i).filter((p) => cornersOfJ.has(key(p))).map((p) => [key(p), p]));
      const [a, b] = shared.values();
      if (a && b) segments.push([a, b]);
    }
  }
  return joinSegments(segments, key);
}

// joins segments that meet end to end into continuous lines (so they can be drawn as smooth curves)
function joinSegments(segments, key) {
  const unused = new Set(segments);
  const lines = [];

  for (const first of segments) {
    if (!unused.delete(first)) continue; // already part of a line
    const line = [...first];

    // keep attaching any unused segment that touches either end of the line
    let grew = true;
    while (grew) {
      grew = false;
      for (const segment of unused) {
        const [a, b] = segment;
        if (key(a) === key(line.at(-1))) line.push(b);
        else if (key(b) === key(line.at(-1))) line.push(a);
        else if (key(a) === key(line[0])) line.unshift(b);
        else if (key(b) === key(line[0])) line.unshift(a);
        else continue;
        unused.delete(segment);
        grew = true;
      }
    }
    lines.push(line);
  }
  return lines;
}

// ~~ shared map drawing (rail map and Seattle map) ~~
const LABEL_OFFSET = {left: [-8, 4, "end"], right: [8, 4, "start"], below: [0, 18, "middle"], above: [0, -10, "middle"]};
const formatNumber = d3.format(",");

// a tooltip box that follows the pointer over a map container
function createTooltip(container) {
  container.style.position = "relative"; // the tooltip is positioned relative to this
  return d3.create("div")
    .style("position", "absolute")
    .style("pointer-events", "none")
    .style("background", "white")
    .style("border", "1px solid #ccc")
    .style("padding", "2px 6px")
    .style("display", "none");
}

// draws links on a map, all the same width: gray when unused, light blue when carrying flow (steelblue if highlighted),
// gold on the minimum cut, red when destroyed or closed,
// with a red halo when capacity is reduced; plus a wide invisible line for the pointer
const LINK_WIDTH = 3;
function drawLinks(svg, links, point, {normal, current, flow, highlight = () => false, cut = () => false, tooltip, tooltipText, onClick, shape = (e) => [point(e.u), point(e.v)]}) {
  const groups = svg.append("g").selectAll("g").data(links).join("g")
    .on("mousemove", (event, e) => {
      const [x, y] = d3.pointer(event, svg.node());
      tooltip.style("display", null).style("left", `${x + 12}px`).style("top", `${y + 12}px`).text(tooltipText(e));
    })
    .on("mouseleave", () => tooltip.style("display", "none"));
  if (onClick) groups.style("cursor", "pointer").on("click", (event, e) => onClick(e));

  // each link's shape (pixel points; a straight line unless given), shifted sideways by its offset so parallel roads don't overlap
  const outline = (e) => d3.line()(shiftSideways(shape(e), e.offset ?? 0, e.taper ?? 0));
  const line = (stroke, strokeWidth) => groups.append("path")
    .attr("d", outline)
    .attr("fill", "none")
    .attr("stroke", stroke)
    .attr("stroke-width", strokeWidth);

  line(COLORS.lost, (e) => (current(e) === 0 ? LINK_WIDTH : current(e) < normal(e) ? LINK_WIDTH + 6 : 0));
  line(COLORS.unused, (e) => (current(e) > 0 ? LINK_WIDTH : 0));
  line((e) => (highlight(e) ? COLORS.path : COLORS.flow), (e) => (flow(e) > 0 || highlight(e) ? LINK_WIDTH : 0));
  line(COLORS.cut, (e) => (cut(e) ? LINK_WIDTH : 0)); // links on the minimum cut, when it's shown
  line("transparent", 16);
}

// shifts a line of points sideways by `offset` pixels (to the right of its direction, as drawn on screen);
// with `taper`, the shift fades to nothing over that many pixels at each end, so the line still meets its endpoints
function shiftSideways(points, offset, taper = 0) {
  if (!offset) return points;
  const along = [0, ...d3.cumsum(d3.pairs(points, ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay)))];
  const total = along.at(-1);
  return points.map((p, i) => {
    const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const shift = taper ? offset * Math.min(1, along[i] / taper, (total - along[i]) / taper) : offset;
    return [p[0] - ((b[1] - a[1]) / length) * shift, p[1] + ((b[0] - a[0]) / length) * shift];
  });
}

// draws the minimum cut on a map, as a smooth line between the places in `reached` and the rest
function drawFrontier(svg, places, point, reached, width, height) {
  const lines = frontierLines(places.map((p) => point(p.id)), places.map((p) => reached.has(p.id)), width, height);
  svg.append("path") // above the links, below the places
    .attr("d", lines.map((line) => d3.line().curve(d3.curveBasis)(line)).join(""))
    .call(styleCutLine);
}

// draws places as dots; places with a name and label get their name beside them
function drawPlaces(svg, places, point, radius, fill) {
  const groups = svg.append("g").attr("pointer-events", "none").selectAll("g").data(places).join("g")
    .attr("transform", (p) => `translate(${point(p.id)})`);

  groups.append("circle")
    .attr("r", radius)
    .attr("fill", fill)
    .attr("stroke", "black")
    .attr("stroke-width", 2);

  groups.filter((p) => p.name)
    .append("text")
    .attr("x", (p) => LABEL_OFFSET[p.label][0])
    .attr("y", (p) => LABEL_OFFSET[p.label][1])
    .attr("text-anchor", (p) => LABEL_OFFSET[p.label][2])
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke") // white outline keeps names readable over lines
    .text((p) => p.name);
}

// the point a fraction of the way along a line of points (halfway by default)
function halfway(points, fraction = 0.5) {
  const pieces = d3.pairs(points, ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay));
  let left = d3.sum(pieces) * fraction;
  for (const [i, length] of pieces.entries()) {
    if (left <= length) return d3.interpolate(points[i], points[i + 1])(left / length || 0);
    left -= length;
  }
  return points.at(-1);
}

// the score above a map: a line of text and a bar showing a share (0 to 1)
function showScore(textId, barId, text, share) {
  document.getElementById(textId).textContent = text;
  document.querySelector(`#${barId} div`).style.width = `${share * 100}%`;
}

// draws the rail map, and the score above it: the reader's strikes, or a step of the algorithm (on the undamaged network)
function drawMap() {
  if (!europe) return;
  const container = document.getElementById("map");
  const tooltip = createTooltip(container);
  const width = container.clientWidth;
  const height = width * 0.75;
  const projection = d3.geoConicConformal().rotate([-25, 0])
    .fitExtent([[80, 30], [width - 80, height - 30]], {type: "MultiPoint", coordinates: stations.map((s) => [s.lon, s.lat])});
  const point = (id) => projection([stationById.get(id).lon, stationById.get(id).lat]);
  const stepping = railStep !== null;
  const result = stepping ? undamagedSteps[railStep] : solveRail(destroyed);
  const finished = stepping && railStep === undamagedSteps.length - 1;
  const route = (result.path ?? []).filter((arc) => arc.to !== "sink"); // the route added at this step
  const onRoute = new Set(route.map((arc) => arc.edge));
  const isDestroyed = (e) => !stepping && destroyed.has(e.id);
  const spent = d3.sum(railLinks.filter((e) => destroyed.has(e.id)), (e) => e.c);
  // the reader found a minimum cut: nothing gets through, for no more than the maximum flow (any minimum cut counts)
  const solved = !stepping && destroyed.size > 0 && result.total === 0 && spent === undamaged.total;
  const showCut = finished || solved;
  const onCut = (e) => (finished ? minCut.has(e.id) : solved && destroyed.has(e.id));
  const countryColors = {ussr: "#f6e3e3", sat: "#e6ebf2", other: "#f3f3f1"};

  const svg = d3.create("svg").attr("width", width).attr("height", height);

  svg.append("g").selectAll("path").data(europe.features).join("path")
    .attr("d", d3.geoPath(projection))
    .attr("fill", (d) => countryColors[d.properties.role])
    .attr("stroke", "white");

  drawLinks(svg, railLinks, point, {
    normal: (e) => e.c,
    current: (e) => (isDestroyed(e) ? 0 : e.c),
    flow: (e) => result.flow[e.id] ?? 0,
    highlight: (e) => onRoute.has(e.id),
    cut: (e) => showCut && onCut(e),
    tooltip,
    tooltipText: (e) => (isDestroyed(e) ? `destroyed (${e.c} kt)` : `${result.flow[e.id]}/${e.c} kt`), // flow/capacity
    onClick: stepping ? undefined : (e) => toggleLink(e.id)
  });

  // the link this step's route fills, labeled with its flow/capacity
  if (route.length) {
    const full = railLinks.find((e) => e.id === d3.least(route, (arc) => arc.room).edge);
    const [[x1, y1], [x2, y2]] = [point(full.u), point(full.v)];
    svg.append("text")
      .attr("x", (x1 + x2) / 2).attr("y", (y1 + y2) / 2 - 8)
      .attr("text-anchor", "middle")
      .attr("font-weight", "bold")
      .attr("fill", COLORS.pathText)
      .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
      .attr("pointer-events", "none")
      .text(`${result.flow[full.id]}/${full.c} kt`);
  }

  if (showCut) drawFrontier(svg, stations, point, result.reached, width, height);

  const isEndpoint = (s) => s.id === source || destinations.includes(s.id);
  drawPlaces(svg, stations, point, (s) => (isEndpoint(s) ? 7 : 4), (s) => (destinations.includes(s.id) ? "white" : "black"));

  container.replaceChildren(svg.node(), tooltip.node());

  const share = result.total / undamaged.total;
  showScore("score", "throughput", stepping
    ? `Getting through: ${result.total} of ${undamaged.total} kt/day`
    : solved
      ? `You did it! These ${destroyed.size} links stop every delivery for ${spent} kt/day, the least it can be done for: you found a minimum cut.`
      : `Getting through: ${result.total} of ${undamaged.total} kt/day (${Math.round(share * 100)}%) · Destroyed: ${spent} kt/day`, share);
  document.getElementById("score").classList.toggle("solved", solved);
  if (stepping) showRailStep(result, route, finished, spent);
}

// the caption for a step of the algorithm
function showRailStep(result, route, finished, spent) {
  let caption;
  if (railStep === 0) caption = "Every segment starts empty. Each step finds the shortest route from Moscow to any destination that still has room.";
  else if (!finished) {
    const added = result.total - undamagedSteps[railStep - 1].total;
    caption = `Route ${railStep}: Moscow to ${stationById.get(route.at(-1).to).name}, ${route.length} segments. ` +
      `Adds ${added} kt/day.`;
  } else {
    const cut = railLinks.filter((e) => minCut.has(e.id));
    caption = `No route has remaining capacity. The dashed line crosses the ${cut.length} crucial segments, one of which is necessary for each route from Moscow to the target cities. The minimum cut is ${d3.sum(cut, (e) => e.c)} kt/day, the same as the maximum flow.` +
      (spent ? yourStrikes(spent) : "");
  }
  document.getElementById("rail-caption").textContent = caption;
}

// how the reader's own strikes compare with the minimum cut
function yourStrikes(spent) {
  const left = solveRail(destroyed).total;
  return left > 0
    ? ` Your strikes destroyed ${spent} kt/day, and ${left} kt/day still got through.`
    : ` Your strikes destroyed ${spent} kt/day and stopped everything${spent === undamaged.total ? ", as cheaply as possible" : ""}.`;
}

// switches between the puzzle and stepping through the algorithm
function setRailStepping(on) {
  railStep = on ? 0 : null;
  document.getElementById("rail-puzzle").hidden = on; // the puzzle's buttons, or the stepping ones
  document.getElementById("rail-steps").hidden = !on;
  drawMap();
}
function goToRailStep(i) {
  railStep = Math.min(undamagedSteps.length - 1, Math.max(0, i));
  drawMap();
}

// ~~ Seattle data: regional highways between Lynnwood and Tukwila ~~
// highway junctions; the ones with a name (and label: where the name goes) are named on the map
const junctions = [
  {id: "LYN", lon: -122.2646, lat: 47.8286, name: "Lynnwood", label: "right"},
  {id: "I104", lon: -122.3177, lat: 47.7773, roads: ["I-5", "SR 104"]},
  {id: "A104", lon: -122.3461, lat: 47.7794, roads: ["SR 99", "SR 104"]},
  {id: "NGT", lon: -122.3296, lat: 47.7058, name: "Northgate", label: "right"},
  {id: "N75", lon: -122.3216, lat: 47.6831, roads: ["I-5", "SR 522"]},
  {id: "ROA", lon: -122.3225, lat: 47.6426, roads: ["I-5", "SR 520"]},
  {id: "DTN", lon: -122.3298, lat: 47.6072, name: "Downtown", label: "left"},
  {id: "I90W", lon: -122.3209, lat: 47.5905, roads: ["I-5", "I-90"]},
  {id: "TUNS", lon: -122.3376, lat: 47.5889, roads: ["SR 99", "SR 519"]},
  {id: "S599", lon: -122.2951, lat: 47.4979, roads: ["SR 99", "SR 599"]},
  {id: "I599", lon: -122.2719, lat: 47.4781, roads: ["I-5", "SR 599"]},
  {id: "TUK", lon: -122.2642, lat: 47.4628, name: "Tukwila", label: "left"},
  {id: "BOT", lon: -122.1843, lat: 47.7603, name: "Bothell", label: "right"},
  {id: "BEL", lon: -122.1883, lat: 47.6301, name: "Bellevue", label: "right"},
  {id: "I90E", lon: -122.1754, lat: 47.5815, roads: ["I-405", "I-90"]},
  {id: "REN", lon: -122.2167, lat: 47.468, name: "Renton", label: "right"}
];
const junctionById = new Map(junctions.map((j) => [j.id, j]));
// source and sink, by direction
const SEATTLE_ENDS = {SB: ["LYN", "TUK"], NB: ["TUK", "LYN"]};

// the highways on the map, by their shapes in data/seattle-highways.geojson (`path`, [lon, lat] points, loaded below)
const highwayById = new Map();

// capacity, vehicles per hour per lane: about the highest flow WSDOT measures on Seattle-area freeways
// (its Corridor Capacity Reports find 1,600–1,860), and a textbook estimate for roads with traffic signals
const FREEWAY = 1800;
const ARTERIAL = 900;

// the network: each road between two junctions, drawn along the highways in `links`, from u (the north end) to v.
// Freeways are used one way, in the direction of travel (the express lanes run that way too);
// the cross-town connectors (twoWay) can be used either way.
// Lanes in each direction, from OpenStreetMap (the count over most of the road); [southbound, northbound] where they differ.
// The express lanes aren't in that data: 4 is an estimate.
// label: where its flow/capacity goes [fraction of the way along, x and y offsets (pixels, at 16px text), text-anchor, numbers on a second line];
// graphLabel: the same, where it differs in the graph view
const seattleRoads = [
  ["LYN", "I104", "I-5", 4, ["LYN-I104"], [0.62, -8, 4, "end"]],
  ["I104", "NGT", "I-5", [4, 5], ["I104-NGT"], [0.5, 8, 4, "start"]],
  ["I104", "A104", "SR 104", 2, ["A104-I104"], [0.5, 0, -8, "middle"], {perLane: ARTERIAL, twoWay: true}],
  ["A104", "TUNS", "SR 99", 3, ["A104-AURN", "AURN-AURS", "AURS-TUNS"], [0.3, -8, 4, "end"], {perLane: ARTERIAL, graphLabel: [0.5, -8, -4, "end", true]}],
  ["NGT", "DTN", "Express lanes", 4, ["NGT-DTN"], [0.34, 14, 4, "start"], {offset: 8, graphLabel: [0.75, -8, -4, "end", true]}],
  ["NGT", "N75", "I-5", 4, ["NGT-N75"], [0.5, 8, 4, "start"]],
  ["N75", "ROA", "Ship Canal Bridge", 4, ["N75-N45", "N45-ROA"], [0.7, 8, 4, "start"], {graphLabel: [0.35, 8, 4, "start"]}],
  ["ROA", "DTN", "I-5", 4, ["ROA-DTN"], [0.5, 8, 4, "start"]],
  ["DTN", "I90W", "I-5", [3, 4], ["DTN-I90W"], [0.5, 8, 4, "start"]],
  ["I90W", "TUNS", "SR 519", 2, ["I90W-TUNS"], [0.5, -20, 18, "end"], {perLane: ARTERIAL, twoWay: true}],
  ["I90W", "I599", "I-5", 5, ["I90W-I599"], [0.5, 8, 4, "start"]],
  ["TUNS", "S599", "SR 99", 2, ["TUNS-S599"], [0.5, -8, 4, "end"], {graphLabel: [0.5, -8, -4, "end", true]}],
  ["S599", "I599", "SR 599", 2, ["S599-I599"], [0.2, -8, -6, "end"]],
  ["I599", "TUK", "I-5", 6, ["I599-TUK"], [0.2, -8, -4, "end"]],
  ["LYN", "BOT", "I-405", 3, ["LYN-BOT"], [0.65, 8, -6, "start", true]],
  ["BOT", "N75", "SR 522", 2, ["BOT-LFP", "LFP-N75"], [0.3, 0, -8, "middle"], {perLane: ARTERIAL, twoWay: true}],
  ["BOT", "BEL", "I-405", 5, ["BOT-KIR", "KIR-BEL"], [0.5, 8, -4, "start", true]],
  ["ROA", "BEL", "SR 520", 3, ["ROA-BEL"], [0.55, 0, -8, "middle"], {twoWay: true, graphLabel: [0.5, 0, 18, "middle"]}],
  ["BEL", "I90E", "I-405", [5, 4], ["BEL-I90E"], [0.5, 8, -4, "start", true]],
  ["I90W", "I90E", "I-90", 4, ["I90W-I90E"], [0.6, 0, 18, "middle"], {twoWay: true}],
  ["I90E", "REN", "I-405", 3, ["I90E-REN"], [0.5, 8, -4, "start", true]],
  ["REN", "TUK", "I-405", 4, ["REN-TUK"], [0.2, 8, 22, "start"]]
].map(([u, v, name, lanes, links, label, {perLane = FREEWAY, twoWay = false, offset = 0, graphLabel = label} = {}]) =>
  ({id: `${u}-${v}`, u, v, name, lanes, perLane, links, label, graphLabel, twoWay, offset, taper: 20})); // taper: shifted roads meet their junctions

// a road's capacity in the direction of travel ("SB" or "NB")
function roadCapacity(road, direction) {
  const lanes = Array.isArray(road.lanes) ? road.lanes[direction === "SB" ? 0 : 1] : road.lanes;
  return lanes * road.perLane;
}

// Edmonds–Karp southbound ("SB", Lynnwood to Tukwila) or northbound ("NB", back again), without the closed roads.
// A two-way road is two edges, one each way, each with the road's capacity; northbound, the one-way roads are turned around.
function solveSeattle(direction, without = closed) {
  const edges = seattleRoads.filter((road) => !without.has(road.id)).flatMap((road) => {
    const c = roadCapacity(road, direction);
    if (road.twoWay) return [{id: `${road.id}>`, u: road.u, v: road.v, c}, {id: `${road.id}<`, u: road.v, v: road.u, c}];
    const [u, v] = direction === "SB" ? [road.u, road.v] : [road.v, road.u];
    return [{id: road.id, u, v, c}];
  });
  return edmondsKarp(edges, ...SEATTLE_ENDS[direction]);
}
const roadOf = (edgeId) => seattleRoads.find((road) => edgeId.replace(/[<>]$/, "") === road.id);

// map labels: [text, lon, lat, text-anchor]
const WATER_LABELS = [["Puget Sound", -122.455, 47.7, "start"], ["Lake Washington", -122.255, 47.555, "middle"]];
const SEATTLE_BOUNDS = {type: "MultiPoint", coordinates: [[-122.46, 47.443], [-122.1, 47.84]]}; // Lynnwood to Tukwila

// ~~ Seattle state ~~
let direction = "SB";
let closed = new Set(); // ids of the roads the reader has closed
let seattleSteps = solveSeattle(direction);
let openFlow = seattleSteps.at(-1); // the finished run with every road open, to compare closures with
let seattleStep = 0;
let seattle = null; // map outlines, loaded below
let seattleMorph = 0; // 0: the map, with real road shapes; 1: the graph, with straight edges; in between while animating
let morphTimer = null;

// switches the Seattle map to a graph (straight edges between junctions) and back, animating unless the reader
// has asked their system to reduce motion
function setSeattleGraph(on) {
  const button = document.getElementById("seattle-graph");
  if (button) button.textContent = on ? "Show as a map" : "Show as a graph";
  morphTimer?.stop();
  const [from, to] = [seattleMorph, on ? 1 : 0];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    seattleMorph = to;
    drawSeattle();
    return;
  }
  morphTimer = d3.timer((elapsed) => {
    const k = Math.min(1, elapsed / 1200);
    seattleMorph = from + (to - from) * k;
    drawSeattle();
    if (k === 1) morphTimer.stop();
  });
}

// where each junction goes in the graph view, as fractions of the map's width and height: SR 99 on the left,
// I-5 in the middle, I-405 on the right, with crossings level across them, like the diagrams
const GRAPH_LAYOUT = {
  LYN: [0.6, 0.03],
  A104: [0.2, 0.13], I104: [0.44, 0.13],
  BOT: [0.76, 0.2],
  NGT: [0.44, 0.27], N75: [0.44, 0.37],
  ROA: [0.44, 0.48], BEL: [0.76, 0.48],
  DTN: [0.44, 0.58],
  TUNS: [0.2, 0.68], I90W: [0.44, 0.68], I90E: [0.76, 0.68],
  S599: [0.2, 0.83], I599: [0.44, 0.88], REN: [0.76, 0.88],
  TUK: [0.6, 0.96]
};

// a road's real shape as `count` evenly spaced points, remembered for each map width
const resampled = new Map();
function evenPoints(key, points, count) {
  if (!resampled.has(key)) resampled.set(key, d3.range(count).map((i) => halfway(points, i / (count - 1))));
  return resampled.get(key);
}

// draws the Seattle map at the current step, and the caption and running total beside it
function drawSeattle() {
  if (!seattle) return;
  const container = document.getElementById("seattle-map");
  const tooltip = createTooltip(container);
  const width = container.clientWidth;
  const projection = d3.geoMercator().fitWidth(width, SEATTLE_BOUNDS);
  const height = Math.round(d3.geoPath(projection).bounds(SEATTLE_BOUNDS)[1][1]);
  const fontSize = Math.min(14, Math.max(10, width / 38)); // smaller text on a phone
  // a junction's place on screen: where it really is on the map, where the graph layout puts it, or in between
  const t = d3.easeCubicInOut(seattleMorph);
  const onMap = (id) => projection([junctionById.get(id).lon, junctionById.get(id).lat]);
  const point = (id) => {
    const [x, y] = onMap(id);
    const [fx, fy] = GRAPH_LAYOUT[id];
    return [x + (fx * width - x) * t, y + (fy * height - y) * t];
  };
  // a road's shape on screen, from u to v: its real shape on the map, a straight edge in the graph, or in between
  const along = (road) => {
    const real = () => joinPaths(road.links.map((id) => highwayById.get(id).path), junctionById.get(road.u)).map((p) => projection(p));
    if (t === 0) return real();
    const curved = evenPoints(`${road.id} ${width}`, real(), 80);
    const [[x1, y1], [x2, y2]] = [point(road.u), point(road.v)];
    return curved.map(([x, y], i) => {
      const f = i / (curved.length - 1);
      return [x + (x1 + (x2 - x1) * f - x) * t, y + (y1 + (y2 - y1) * f - y) * t];
    });
  };
  // shifted as drawn: the express lanes sit beside I-5, and in the graph swing further out, as their own bypass
  const offsetOf = (road) => road.offset * (1 + 2.5 * t);
  const taperOf = (road) => road.taper * (1 + t);
  const shape = (road) => shiftSideways(along(road), offsetOf(road), taperOf(road));
  const labelOf = (road) => (t > 0.5 ? road.graphLabel : road.label);
  // junction dots grow into graph nodes: white circles, like the diagrams
  const nodeRadius = (r) => r + t * 3;
  const nodeFill = d3.interpolateRgb("black", "white")(t);

  const current = seattleSteps[seattleStep];
  const finished = seattleStep === seattleSteps.length - 1;
  const onPath = new Set((current.path ?? []).map((arc) => roadOf(arc.edge).id));
  const capacity = (road) => roadCapacity(road, direction);
  const flow = (road) => netFlow(current, road);
  // after closures, the roads that picked up traffic: drawn like a route, in the darker blue
  const rerouted = new Set(finished ? reroutedRoads(current).map((road) => road.id) : []);
  const blue = (road) => onPath.has(road.id) || rerouted.has(road.id);
  // on the minimum cut: open roads leading from a junction the last search reached to one it didn't (a one-way road
  // the other way round crosses the line too, but isn't part of the cut)
  const cut = (road) => {
    if (!finished || closed.has(road.id) || !isCut(road, current.reached)) return false;
    const from = direction === "SB" ? road.u : road.v;
    return road.twoWay || current.reached.has(from);
  };

  const svg = d3.create("svg").attr("width", width).attr("height", height).attr("font-size", fontSize);

  // water, with land on top (lakes, rivers and the Ship Canal are holes in it); it fades out in the graph,
  // whose layout isn't geographic
  const basemap = svg.append("g").attr("opacity", 1 - t);
  basemap.append("rect").attr("width", width).attr("height", height).attr("fill", "#dceaf5");
  basemap.append("g").selectAll("path").data(seattle.features).join("path")
    .attr("d", d3.geoPath(projection))
    .attr("fill", "#f3f3f1");
  basemap.append("g").attr("pointer-events", "none").selectAll("text").data(WATER_LABELS).join("text")
    .attr("transform", ([, lon, lat]) => `translate(${projection([lon, lat])})`)
    .attr("text-anchor", ([, , , anchor]) => anchor)
    .attr("font-style", "italic").attr("fill", "#5f7a91")
    .text(([text]) => text);

  drawLinks(svg, seattleRoads.map((road) => ({...road, offset: offsetOf(road), taper: taperOf(road)})), null, {
    shape: along, // drawLinks shifts it by the offset
    normal: capacity,
    current: (road) => (closed.has(road.id) ? 0 : capacity(road)), // closed roads are drawn red, like destroyed rail links
    flow,
    highlight: blue,
    cut,
    tooltip,
    // roads can be closed and reopened at the last step, once the reader has seen how the algorithm got there
    tooltipText: (road) => closed.has(road.id)
      ? `${road.name}: closed` + (finished ? " (click to reopen)" : "")
      : `${road.name}: ${formatNumber(flow(road))}/${formatNumber(capacity(road))} vehicles/hour` + (road.twoWay ? " (either way)" : "") + (finished ? " (click to close)" : ""),
    onClick: finished ? toggleRoad : null
  });

  // arrowheads at the ends of the roads, like the diagrams: at the end traffic heads for on a one-way road,
  // at both ends of a two-way road. Each tip touches the junction's dot.
  const [source, sink] = SEATTLE_ENDS[direction];
  const dotRadius = (id) => nodeRadius(id === source || id === sink ? 5 : junctionById.get(id).name ? 4 : 2.5);
  const color = (road) => (closed.has(road.id) ? COLORS.lost : cut(road) ? COLORS.cut : blue(road) ? COLORS.path : flow(road) > 0 ? COLORS.flow : "#999");
  const arrowEnds = (road) => (road.twoWay ? ["u", "v"] : [direction === "SB" ? "v" : "u"]);
  svg.append("g").attr("pointer-events", "none").selectAll("path")
    .data(seattleRoads.flatMap((road) => arrowEnds(road).map((end) => [road, end])))
    .join("path")
    .attr("d", "M-10,-4.5L0,0L-10,4.5z") // tip at (0, 0)
    .attr("fill", ([road]) => color(road))
    .attr("transform", ([road, end]) => {
      const points = end === "v" ? shape(road) : [...shape(road)].reverse(); // runs toward the arrow's junction
      const length = d3.sum(d3.pairs(points, ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay)));
      const gap = dotRadius(road[end]) + 1;
      const [tip, behind] = [halfway(points, 1 - gap / length), halfway(points, 1 - (gap + 10) / length)];
      return `translate(${tip}) rotate(${(Math.atan2(tip[1] - behind[1], tip[0] - behind[0]) * 180) / Math.PI})`;
    });

  if (finished) drawSeattleCut(svg, current.reached, shape, point, labelOf, width, height);

  // junctions, as small dots; the source and sink are named as such
  drawPlaces(svg, junctions.filter((j) => j.id !== source && j.id !== sink), point, (j) => nodeRadius(j.name ? 4 : 2.5), nodeFill);
  const ends = svg.append("g").attr("pointer-events", "none").selectAll("g").data([[source, "Source"], [sink, "Sink"]]).join("g")
    .attr("transform", ([id]) => `translate(${point(id)})`);
  ends.append("circle").attr("r", nodeRadius(5)).attr("fill", nodeFill).attr("stroke", "black").attr("stroke-width", 2);
  ends.append("text") // to the right of Lynnwood, below Tukwila
    .attr("x", ([id]) => (id === "LYN" ? 9 : 0))
    .attr("dy", ([id]) => (id === "LYN" ? "0.35em" : "1.4em"))
    .attr("text-anchor", ([id]) => (id === "LYN" ? "start" : "middle"))
    .attr("font-weight", "bold")
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
    .text(([id, role]) => `${role}: ${junctionById.get(id).name}`);

  // each road's name and flow/capacity, in blue on the route just added
  const labels = svg.append("g").attr("pointer-events", "none").selectAll("text").data(seattleRoads).join("text")
    .attr("transform", (road) => {
      const [fraction, dx, dy] = labelOf(road);
      const [x, y] = halfway(shape(road), fraction);
      const scale = fontSize / 16; // offsets are for 16px text
      return `translate(${x + dx * scale},${y + dy * scale})`;
    })
    .attr("text-anchor", (road) => labelOf(road)[3])
    .attr("fill", (road) => (blue(road) ? COLORS.pathText : "black"))
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke");
  labels.append("tspan").text((road) => `${road.name} `);
  labels.append("tspan")
    .attr("x", (road) => (labelOf(road)[4] ? 0 : null))
    .attr("dy", (road) => (labelOf(road)[4] ? "1.2em" : null))
    .attr("font-weight", "bold")
    .text((road) => (closed.has(road.id) ? "closed" : `${formatNumber(flow(road))}/${formatNumber(capacity(road))}`));

  container.replaceChildren(svg.node(), tooltip.node());
  showSeattleStep(current, finished);
}

// joins lines end to end into one that starts at `start` ({lon, lat}), turning any piece around that's stored the other way
function joinPaths(paths, start) {
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return paths.reduce((joined, path) => {
    const end = joined.at(-1) ?? [start.lon, start.lat];
    return joined.concat(near(end, path[0]) <= near(end, path.at(-1)) ? path : [...path].reverse());
  }, []);
}

// a road crosses the minimum cut if the last search reached one of its ends but not the other
function isCut(road, reached) {
  return reached.has(road.u) !== reached.has(road.v);
}

// the minimum cut as a dashed line, as in the diagrams. Where it's the cut with every road open: across each cut road
// at the end away from its label, west to east, to the map's edges.
function drawSeattleCut(svg, reached, shape, point, labelOf, width, height) {
  if (seattleRoads.every((road) => isCut(road, reached) === isCut(road, openFlow.reached))) {
    const crossings = seattleRoads.filter((road) => isCut(road, reached))
      .map((road) => halfway(shape(road), labelOf(road)[0] > 0.5 ? 0.3 : 0.7)).sort((a, b) => a[0] - b[0]);
    const line = [[0, crossings[0][1]], ...crossings, [width, crossings.at(-1)[1]]];
    svg.append("path").attr("d", d3.line().curve(d3.curveMonotoneX)(line)).call(styleCutLine);
    return;
  }
  if (seattleMorph > 0 && seattleMorph < 1) return; // too slow to redraw every frame of the morph; back once it ends
  // With roads closed, the cut can go anywhere: the line is the border between what the last search reached and
  // the rest. Points along every road keep it off the roads it doesn't cross; a road across the cut changes sides
  // at the end away from its label.
  const points = [];
  const sides = [];
  for (const road of seattleRoads) {
    const [from, to] = [reached.has(road.u), reached.has(road.v)];
    const split = labelOf(road)[0] > 0.5 ? 0.3 : 0.7;
    for (let f = 0; f <= 1; f += 0.05) {
      points.push(halfway(shape(road), f));
      sides.push(f < split ? from : to);
    }
  }
  if (!sides.includes(false)) return;
  // that border zigzags between the points, so it's then pulled taut, keeping clear of the roads and junctions
  const roads = seattleRoads.map((road) => d3.range(0, 1.001, 0.02).map((f) => halfway(shape(road), f)));
  const dots = junctions.map((j) => [...point(j.id), 8]);
  const lines = frontierLines(points, sides, width, height).map((line) => pullTaut(line, roads, dots));
  svg.append("path").attr("d", lines.map((line) => d3.line().curve(d3.curveCatmullRom.alpha(0.5))(line)).join("")).call(styleCutLine);
}

// pulls a line (a list of points) taut, like a string: it keeps the places where it crosses a road, and between them
// goes as straight as it can while staying `gap` pixels from every road (lists of points) and every dot ([x, y, radius])
function pullTaut(line, roads, dots, gap = 8) {
  const pieces = roads.flatMap((road) => d3.pairs(road));
  // the line's points, with each road crossing added as a fixed point
  let points = [{at: line[0], fixed: true}];
  for (const [a, b] of d3.pairs(line)) {
    const hits = pieces.map(([c, d]) => crossing(a, b, c, d)).filter(Boolean).sort((h, k) => h.t - k.t);
    points.push(...hits.map((hit) => ({at: hit.at, fixed: true})), {at: b, fixed: false});
  }
  points.at(-1).fixed = true;

  // a straight piece is clear if it crosses no road and comes no closer than `gap` to one, except right at its own
  // fixed ends (which are on a road), and keeps the same distance from the dots
  const clear = (p, q) => pieces.every(([c, d]) => {
    if ((p.fixed && nearSegment(p.at, c, d) < 2 * gap) || (q.fixed && nearSegment(q.at, c, d) < 2 * gap)) return true;
    return !crossing(p.at, q.at, c, d) && Math.min(nearSegment(c, p.at, q.at), nearSegment(d, p.at, q.at),
      nearSegment(p.at, c, d), nearSegment(q.at, c, d)) >= gap;
  }) && dots.every(([x, y, r]) => nearSegment([x, y], p.at, q.at) >= r + gap);

  // from each point, skip ahead as far as a straight piece stays clear (never past a fixed point); twice, both ways
  for (let pass = 0; pass < 2; pass++) {
    const kept = [points[0]];
    for (let i = 0; i < points.length - 1;) {
      let j = i + 1;
      while (j + 1 < points.length && !points[j].fixed && clear(points[i], points[j + 1])) j++;
      kept.push(points[j]);
      i = j;
    }
    points = kept.reverse();
  }
  return points.map((point) => point.at);
}

// where the segments ab and cd cross ({at, t: the fraction of the way along ab}), or null
function crossing([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const denominator = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (denominator === 0) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denominator;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denominator;
  return t > 0 && t < 1 && u > 0 && u < 1 ? {at: [ax + t * (bx - ax), ay + t * (by - ay)], t} : null;
}

// how far the point p is from the segment ab
function nearSegment([px, py], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// a road's flow at a step (for a two-way road, the difference between its two directions)
function netFlow(step, road) {
  if (!road.twoWay) return step.flow[road.id] ?? 0;
  return Math.abs((step.flow[`${road.id}>`] ?? 0) - (step.flow[`${road.id}<`] ?? 0));
}

// the open roads carrying more traffic than they would with every road open
function reroutedRoads(step) {
  if (closed.size === 0) return [];
  return seattleRoads.filter((road) => !closed.has(road.id) && netFlow(step, road) > netFlow(openFlow, road));
}

// a road's name in a sentence; `exact`: where several roads share the name, with the junctions it runs between
function roadName(road, exact = true) {
  if (road.name === "Express lanes") return "the express lanes";
  if (road.name === "Ship Canal Bridge") return "the Ship Canal Bridge";
  if (!exact || seattleRoads.filter((other) => other.name === road.name).length === 1) return road.name;
  const place = (id) => { // a junction's name, or the road that crosses this one there
    const {name, roads} = junctionById.get(id);
    return name ?? (roads[0] === road.name ? roads[1] : roads[0]);
  };
  return `${road.name} between ${place(road.u)} and ${place(road.v)}`;
}
// "a", "a and b", "a, b and c"
const listing = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// what-if demand: as much traffic as the roads leaving the source can carry
function seattleDemand(direction) {
  const [source] = SEATTLE_ENDS[direction];
  const leaves = (road) => road.twoWay ? road.u === source || road.v === source : (direction === "SB" ? road.u : road.v) === source;
  return d3.sum(seattleRoads.filter(leaves), (road) => roadCapacity(road, direction));
}

// the caption for this step, the score line and the bar. The premise: traffic leaves the source as fast as its
// freeways allow (the demand); the score counts how much of it gets through, and the bar turns red for what can't.
function showSeattleStep(current, finished) {
  let caption;
  const [source, sink] = SEATTLE_ENDS[direction].map((id) => junctionById.get(id).name);
  const demand = seattleDemand(direction);
  const short = demand - current.total;
  if (seattleStep === 0) {
    caption = `Suppose traffic leaves ${source} as fast as its freeways allow: ${formatNumber(demand)} vehicles an hour. ` +
      `Each step finds the shortest route to ${sink} that still has room.`;
    if (closed.size > 0) caption += ` This time, ${closedNames()} ${closed.size > 1 ? "are" : "is"} closed.`;
  }
  else if (finished && closed.size > 0) caption = closureCaption(current, source, sink);
  else if (!finished) {
    const added = current.total - seattleSteps[seattleStep - 1].total;
    const names = current.path.map((arc) => roadOf(arc.edge).name).filter((name, i, all) => name !== all[i - 1]); // I-5 → I-5 → … once
    const narrowest = d3.least(current.path, (arc) => arc.room);
    const full = roadOf(narrowest.edge);
    const place = (id) => { // a junction's name, or the road that crosses this one there
      const {name, roads} = junctionById.get(id);
      return name ?? (roads[1] === full.name ? roads[0] : roads[1]);
    };
    caption = `Route ${seattleStep}: ${names.join(" → ")}. Adds ${formatNumber(added)}, filling ${full.name} between ${place(narrowest.from)} and ${place(narrowest.to)}.`;
  } else if (short > 0) {
    caption = `No route has room left: ${formatNumber(current.total)} vehicles an hour reach ${sink}, and ${formatNumber(short)} can't get through. ` +
      `The full roads crossing the dashed line add up to ${formatNumber(current.total)}, the maximum flow.`;
  } else {
    caption = `No route has room left, and all ${formatNumber(demand)} vehicles an hour reach ${sink}: ` +
      `the freeways leaving ${source} are the bottleneck. They cross the dashed line, and add up to the maximum flow.`;
  }
  if (finished && closed.size === 0) caption += " Click any road to close it.";

  document.getElementById("seattle-caption").textContent = caption;
  // with roads closed, the last step offers to replay the new run, or to reopen them
  for (const id of ["seattle-replay", "seattle-reopen"]) document.getElementById(id)?.toggleAttribute("hidden", !finished || closed.size === 0);
  document.getElementById("seattle-total").textContent = `Getting through: ${formatNumber(current.total)} of ${formatNumber(demand)} vehicles/hour`;
  const share = (current.total / demand) * 100;
  document.getElementById("seattle-throughput").style.background = finished && short > 0
    ? `linear-gradient(to right, ${COLORS.flow} ${share}%, ${COLORS.lost} ${share}%)`
    : `linear-gradient(to right, ${COLORS.flow} ${share}%, #e6e6e6 ${share}%)`;
}

// the result with roads closed: how much still gets through, and where the traffic went
function closureCaption(current, source, sink) {
  const which = closedNames();
  const lost = openFlow.total - current.total;
  const moved = [...new Set(reroutedRoads(current).map((road) => roadName(road, false)))];
  const onto = moved.length === 0 ? "" : moved.length <= 4 ? listing(moved) : `${moved.length} other roads`;
  let text;
  if (current.total === 0) text = `With ${which} closed, no route is left from ${source} to ${sink}.`;
  else if (lost === 0 && !onto) text = `With ${which} closed, nothing changes: the routes found didn't need ${closed.size > 1 ? "them" : "it"}.`;
  else if (lost === 0) text = `With ${which} closed, all ${formatNumber(current.total)} vehicles an hour still get through: traffic shifts onto ${onto} (dark blue).`;
  else {
    text = `With ${which} closed, ${formatNumber(current.total)} vehicles an hour get through, ${formatNumber(lost)} fewer` +
      (onto ? `, even with traffic shifted onto ${onto} (dark blue)` : "") +
      `. The open roads crossing the dashed line in gold are full, and add up to ${formatNumber(current.total)}, the new maximum flow.`;
  }
  return `${text} Click a closed road to reopen it, or replay the steps to see how the algorithm got there.`;
}

// the closed roads, for a sentence: by name if there are one or two
function closedNames() {
  const closedRoads = seattleRoads.filter((road) => closed.has(road.id));
  return closedRoads.length <= 2 ? listing(closedRoads.map((road) => roadName(road))) : `${closedRoads.length} roads`;
}

// closing or reopening a road (at the last step) reruns the algorithm and shows its result
function toggleRoad(road) {
  if (closed.has(road.id)) closed.delete(road.id);
  else closed.add(road.id);
  seattleSteps = solveSeattle(direction);
  goToSeattleStep(seattleSteps.length - 1);
}
function reopenRoads() {
  closed = new Set();
  seattleSteps = solveSeattle(direction);
  goToSeattleStep(seattleSteps.length - 1);
}

// stepping through the Seattle run; changing direction starts it again
function goToSeattleStep(i) {
  seattleStep = Math.min(seattleSteps.length - 1, Math.max(0, i));
  drawSeattle();
}
function setDirection(value) {
  direction = value;
  seattleSteps = solveSeattle(direction);
  openFlow = solveSeattle(direction, new Set()).at(-1);
  goToSeattleStep(0);
}

// ~~ controls ~~
function toggleLink(id) {
  if (destroyed.has(id)) destroyed.delete(id);
  else destroyed.add(id);
  drawMap();
}

document.getElementById("load-example").addEventListener("click", loadExample);
document.getElementById("clear-graph").addEventListener("click", clearGraph);

// Escape cancels a started edge
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && selectedNode) selectNode(null);
});

// stepping through the algorithm also clears any selection
function goToStep(i) {
  step = Math.min(views.length - 1, Math.max(0, i));
  selectedNode = null;
  drawDiagrams();
}
document.getElementById("prev").addEventListener("click", () => goToStep(step - 1));
document.getElementById("next").addEventListener("click", () => goToStep(step + 1));

document.getElementById("rail-mode").addEventListener("click", () => setRailStepping(true));
document.getElementById("rail-back").addEventListener("click", () => setRailStepping(false));
document.getElementById("rail-prev").addEventListener("click", () => goToRailStep(railStep - 1));
document.getElementById("rail-next").addEventListener("click", () => goToRailStep(railStep + 1));

document.getElementById("clear").addEventListener("click", () => {
  destroyed = new Set();
  drawMap();
});

// Seattle map: southbound or northbound, and stepping through
d3.selectAll("input[name=direction]").on("change", (event) => setDirection(event.target.value));
document.getElementById("seattle-prev").addEventListener("click", () => goToSeattleStep(seattleStep - 1));
document.getElementById("seattle-next").addEventListener("click", () => goToSeattleStep(seattleStep + 1));
document.getElementById("seattle-graph")?.addEventListener("click", () => setSeattleGraph(seattleMorph < 0.5));
document.getElementById("seattle-reopen")?.addEventListener("click", reopenRoads);
document.getElementById("seattle-replay")?.addEventListener("click", () => goToSeattleStep(0));

window.addEventListener("resize", () => {
  resampled.clear();
  placeNote();
  drawNotePointers(false);
  drawMap();
  drawSeattle();
});

// ~~ start ~~
drawDiagrams();
d3.json("data/europe.geojson").then((data) => {
  europe = data;
  drawMap();
});
Promise.all([d3.json("data/seattle.geojson"), d3.json("data/seattle-highways.geojson")]).then(([land, roads]) => {
  for (const road of roads.features) highwayById.set(road.properties.id, {path: road.geometry.coordinates});
  seattle = land;
  drawSeattle();
});