// ~~ algorithm helpers ~~

// residual edges: unused capacity forward, and flow that could be undone backward
function residualArcs(edges, flow) {
  return edges
    .flatMap((e) => [
      {from: e.u, to: e.v, residual: e.c - flow[e.id], edge: e.id, forward: true},
      {from: e.v, to: e.u, residual: flow[e.id], edge: e.id, forward: false}
    ])
    .filter((arc) => arc.residual > 0);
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

// Edmonds-Karp: each step records the flow and total; the last also records which nodes the search reached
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
    const bottleneck = d3.min(path, (arc) => arc.residual);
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

// ties between shortest paths go alphabetically, a rule readers can check whatever order they drew the edges in
const byName = (edges) => [...edges].sort((a, b) => a.u.localeCompare(b.u) || a.v.localeCompare(b.v));

// how many shortest paths the search could have chosen from (1: no tie)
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
// starts as a copy of the example; S and T always exist
let nodes = {...exampleNodes};
let edges = exampleEdges.map((e) => ({...e}));
let steps = edmondsKarp(byName(edges), "S", "T");
let views = stepViews(steps);
let step = 0; // index into views
let selectedNode = null; // first endpoint of an edge being drawn

// what Previous/Next steps through: the start, then "find" and "push" for each path, then the finished flow
function stepViews(steps) {
  const views = [{step: 0}];
  for (let k = 1; k < steps.length - 1; k++) views.push({step: k, phase: "find"}, {step: k, phase: "push"});
  views.push({step: steps.length - 1});
  return views;
}

// every color on the page, shared by all three sections and distinct with red-green color blindness
const COLORS = {
  path: "steelblue",   // the path or route being added
  pathText: "#36648b", // darker, for text
  flow: "#9dbcdb",     // flow already sent (maps)
  cut: "#d9a300",      // minimum cut edges
  cutText: "#806400",  // darker, for text
  cutLine: "black",    // minimum cut line (dashed)
  backward: "#888",    // backward residual edges (also dashed)
  reached: "lightblue", // nodes the last search reached
  unused: "#888",      // map links with no flow
  lost: "#d62728"      // destroyed or closed links, and traffic that can't get through
};
const textColor = (color) => (color === COLORS.path ? COLORS.pathText : color === COLORS.cut ? COLORS.cutText : color);
const markerId = (color) => `arrow-${color.replace(/[^a-z0-9]/gi, "")}`;

// ~~ diagram ~~
const NODE_RADIUS = 18;
const [DIAGRAM_W, DIAGRAM_H] = [400, 300]; // drawing size; the browser scales it to fit

// node positions (fractions) to pixels in a w × h drawing, and back
function layout(w, h) {
  return {
    toPixels: ([fx, fy]) => [30 + fx * (w - 60), 30 + fy * (h - 60)],
    toFraction: ([x, y]) => [(x - 30) / (w - 60), (y - 30) / (h - 60)]
  };
}

// an arc's endpoints (trimmed to the node circles) and label position
function arcGeometry([x1, y1], [x2, y2], offset = 0) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1; // || 1: two nodes can overlap mid-drag
  const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
  const [nx, ny] = [-dy * offset, dx * offset];
  return {
    x1: x1 + dx * NODE_RADIUS + nx, y1: y1 + dy * NODE_RADIUS + ny,
    x2: x2 - dx * (NODE_RADIUS + 12) + nx, y2: y2 - dy * (NODE_RADIUS + 12) + ny,
    labelX: (x1 + x2) / 2 - dy * 14 + nx, labelY: (y1 + y2) / 2 + dx * 14 + ny
  };
}

// drawn at w × h; the browser scales it to fit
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

// the minimum cut on a diagram: the border between the nodes the last search reached and the rest
function drawCutLine(svgNode, reached) {
  const {toPixels} = layout(DIAGRAM_W, DIAGRAM_H);
  const ids = Object.keys(nodes);
  const lines = frontierLines(ids.map((id) => toPixels(nodes[id])), ids.map((id) => reached.has(id)), DIAGRAM_W, DIAGRAM_H);
  d3.select(svgNode).insert("path", "line") // underneath the edges and labels
    .attr("d", lines.map((line) => d3.line().curve(d3.curveBasis)(line)).join(""))
    .call(styleCutLine);
}

// ~~ graph editing ~~

const clamp = (f) => Math.min(1, Math.max(0, f));

function graphChanged() {
  steps = edmondsKarp(byName(edges), "S", "T");
  views = stepViews(steps);
  step = 0;
  selectedNode = null;
  drawDiagrams();
}

// returns a positive number, 0 to delete, or null if cancelled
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

function selectNode(id) {
  selectedNode = id;
  drawDiagrams();
}

// moving a node doesn't change the flow, so the step and selection stay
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

  // edges both ways between two nodes would overlap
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
// only the source and destinations are labeled (label: where the name goes)
const stations = [
  {id: "Moscow", lon: 37.62, lat: 55.75, label: "left"},
  {id: "Smolensk", lon: 32.05, lat: 54.78},
  {id: "Bryansk", lon: 34.36, lat: 53.25},
  {id: "Kyiv", lon: 30.52, lat: 50.45},
  {id: "Minsk", lon: 27.56, lat: 53.9},
  {id: "Vilnius", lon: 25.28, lat: 54.69},
  {id: "Kaliningrad", lon: 20.5, lat: 54.71},
  {id: "Grodno", lon: 23.83, lat: 53.68},
  {id: "Brest", lon: 23.69, lat: 52.1},
  {id: "Lviv", lon: 24.03, lat: 49.84},
  {id: "Chop", lon: 22.2, lat: 48.43},
  {id: "Chernivtsi", lon: 25.94, lat: 48.29},
  {id: "Ungheni", lon: 27.8, lat: 47.21},
  {id: "Bialystok", lon: 23.16, lat: 53.13},
  {id: "Warsaw", lon: 21.01, lat: 52.23},
  {id: "Przemysl", lon: 22.77, lat: 49.78},
  {id: "Krakow", lon: 19.94, lat: 50.06},
  {id: "Kosice", lon: 21.26, lat: 48.72},
  {id: "East Berlin", lon: 13.4, lat: 52.52, label: "below"},
  {id: "Prague", lon: 14.42, lat: 50.08, label: "left"},
  {id: "Budapest", lon: 19.04, lat: 47.5, label: "left"},
  {id: "Bucharest", lon: 26.1, lat: 44.43, label: "below"}
];
const stationById = new Map(stations.map((s) => [s.id, s]));
const source = "Moscow";
const destinations = ["East Berlin", "Prague", "Budapest", "Bucharest"];

// capacities in kt/day, from the 1955 study (Harris & Ross, via Schrijver 2002, Fig. 2): the study's total between
// the railway divisions around each end. Moscow's links stand for every origin feeding that branch; "est.": no
// matching corridor in the study
const railLinks = [
  ["Moscow", "Smolensk", 94], ["Moscow", "Bryansk", 164], ["Smolensk", "Minsk", 94], ["Smolensk", "Vilnius", 2],
  ["Bryansk", "Kyiv", 106], ["Bryansk", "Minsk", 41], ["Minsk", "Vilnius", 24], ["Minsk", "Brest", 30],
  ["Minsk", "Grodno", 30], ["Vilnius", "Grodno", 24 /* est. */], ["Vilnius", "Kaliningrad", 20], ["Kyiv", "Lviv", 62],
  ["Kyiv", "Chernivtsi", 20], ["Kyiv", "Ungheni", 114], ["Lviv", "Chop", 15], ["Lviv", "Przemysl", 29],
  ["Grodno", "Bialystok", 32], ["Brest", "Warsaw", 36], ["Kaliningrad", "Warsaw", 36], ["Bialystok", "Warsaw", 33],
  ["Przemysl", "Krakow", 24], ["Chop", "Kosice", 10], ["Chop", "Budapest", 5], ["Ungheni", "Bucharest", 14 /* est. */],
  ["Chernivtsi", "Bucharest", 14], ["Warsaw", "East Berlin", 53], ["Warsaw", "Krakow", 16], ["Krakow", "Prague", 40],
  ["Kosice", "Prague", 24]
].map(([u, v, c]) => ({id: `${u}-${v}`, u, v, c}));

function solveRail(destroyed) {
  return railSteps(destroyed).at(-1);
}

// Edmonds-Karp from Moscow to the destinations (joined to one sink), without the destroyed links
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
let railStep = null; // null: the puzzle
let europe = null;

// ~~ drawing ~~
// makes the flow diagram editable
function addEditing(svgNode, w, h) {
  const {toPixels, toFraction} = layout(w, h);
  const svg = d3.select(svgNode);
  const nodeGroups = svg.selectAll("g");

  // a wide invisible line along each edge, easier to click
  svg.selectAll("line").filter((d) => d?.edge).each(function (d) {
    svg.insert("line", "g")
      .datum(d)
      .attr("x1", this.getAttribute("x1")).attr("y1", this.getAttribute("y1"))
      .attr("x2", this.getAttribute("x2")).attr("y2", this.getAttribute("y2"))
      .attr("stroke", "transparent")
      .attr("stroke-width", 16);
  });

  nodeGroups.select("circle").attr("stroke-width", (id) => (id === selectedNode ? 4 : 1));

  // empty space: add a node (or cancel a started edge)
  svg.on("click", (event) => {
    if (event.target !== svgNode) return;
    if (selectedNode) selectNode(null);
    else addNode(toFraction(d3.pointer(event)));
  });

  // an edge or its label: change its capacity
  svg.selectAll("line, text").filter((d) => d?.edge)
    .style("cursor", "pointer")
    .on("click", (event, d) => {
      if (selectedNode) selectNode(null);
      else editEdge(d.edge);
    });

  // two nodes in turn: connect them
  nodeGroups.on("click", (event, id) => {
    if (!selectedNode) return selectNode(id);
    if (selectedNode === id) return selectNode(null);
    const from = selectedNode;
    selectNode(null);
    addEdge(from, id);
  });

  // a delete button beside the selected node (not S or T)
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

  // shows `id` at (x, y) while it's dragged, with its edges following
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
      .clickDistance(3)
      .subject((event, id) => {
        const [x, y] = toPixels(nodes[id]);
        return {x, y, moved: false};
      })
      .on("drag", (event, id) => {
        const [startX, startY] = toPixels(nodes[id]);
        if (!event.subject.moved && Math.hypot(event.x - startX, event.y - startY) < 3) return;
        event.subject.moved = true;

        selectedNode = id; // set directly: redrawing mid-drag would interrupt the drag
        nodeGroups.select("circle").attr("stroke-width", (node) => (node === id ? 4 : 1));
        deleteButton.attr("display", "none");
        showNodeAt(id, [event.x, event.y]);
      })
      .on("end", (event, id) => {
        if (event.subject.moved) moveNode(id, toFraction([event.x, event.y]));
      }));
}

function drawDiagrams() {
  const view = views[step];
  const current = steps[view.step];
  const flow = view.phase === "find" ? steps[view.step - 1].flow : current.flow; // finding doesn't change the flow yet
  const shaded = current.reached ?? new Set();
  const onPath = new Set(current.path?.map((arc) => arc.edge));
  const onDiagramCut = (e) => shaded.has(e.u) && !shaded.has(e.v);
  // in the residual graph: the path's arcs when finding; both arcs of each changed edge when pushing
  const pathArcs = new Set(current.path?.map((arc) => `${arc.edge} ${arc.forward}`));
  const inResidualPath = (arc) => (view.phase === "find" ? pathArcs.has(`${arc.edge} ${arc.forward}`) : view.phase === "push" && onPath.has(arc.edge));

  const flowEdges = edges.map((e) => ({
    edge: e.id,
    from: e.u,
    to: e.v,
    label: `${flow[e.id]}/${e.c}`,
    color: onDiagramCut(e) ? COLORS.cut : onPath.has(e.id) ? COLORS.path : "black"
  }));

  const residual = residualArcs(edges, flow).map((arc) => ({
    from: arc.from,
    to: arc.to,
    label: arc.residual,
    color: inResidualPath(arc) ? COLORS.path : arc.forward ? "black" : COLORS.backward,
    dashed: !arc.forward,
    offset: 5
  }));

  const finished = Boolean(current.reached);
  const pathCount = steps.length - 2;
  const total = view.phase === "find" ? steps[view.step - 1].total : current.total;
  document.getElementById("flow-status").textContent = finished ? `Finished: maximum flow ${current.total}`
    : view.phase ? `Path ${view.step} of ${pathCount} ${view.phase === "find" ? "found" : "pushed"} · total ${total}` : `Start · total 0`;

  const flowDiagram = networkDiagram(nodes, flowEdges, shaded, DIAGRAM_W, DIAGRAM_H);
  addEditing(flowDiagram, DIAGRAM_W, DIAGRAM_H);
  const residualDiagram = networkDiagram(nodes, residual, shaded, DIAGRAM_W, DIAGRAM_H);

  if (finished) {
    drawCutLine(flowDiagram, current.reached);
    drawCutLine(residualDiagram, current.reached);
  }

  document.getElementById("prev").disabled = step === 0;
  document.getElementById("next").disabled = step === views.length - 1;
  document.getElementById("flow").replaceChildren(flowDiagram);
  document.getElementById("residual").replaceChildren(residualDiagram);
  showStepNote(stepNote(view, flow));
}

// the note for a view: its text, and the edges or nodes it points to ({diagram, from, to} or {diagram, node})
function stepNote(view, flow) {
  const current = steps[view.step];
  const edge = (id) => edges.find((e) => e.id === id);
  const name = (from, to) => `${from} → ${to}`;
  const inFlow = (e) => ({diagram: "flow", from: e.u, to: e.v});
  const forwardArc = (e) => ({diagram: "residual", from: e.u, to: e.v});
  const backwardArc = (e) => ({diagram: "residual", from: e.v, to: e.u});

  if (view.step === 0) {
    const e = edges[0];
    if (!e) return {text: "Add nodes and edges to build a graph, then step through it.", targets: []};
    return {
      text: `The flow graph (left) shows each edge's flow/capacity; the residual graph (right) shows each edge's residual capacity: ` +
        `capacity − flow. Nothing has flowed yet, so ${name(e.u, e.v)} has residual capacity ${e.c} − 0 = ${e.c}.`,
      targets: [inFlow(e), forwardArc(e)]
    };
  }

  if (view.phase === "find") {
    const narrowest = d3.least(current.path, (arc) => arc.residual);
    const e = edge(narrowest.edge);
    const nodesOf = [current.path[0].from, ...current.path.map((arc) => arc.to)].join(" → ");
    let text = `Path ${view.step}: breadth-first search in the residual graph finds the shortest path that can carry more flow, ${nodesOf}. `;
    const choices = shortestPathCount(residualArcs(edges, flow), "S", "T");
    if (choices > 1) text += `(${choices} paths tie for shortest; ties go to the alphabetically first neighbor.) `;
    const targets = [];
    if (narrowest.forward) {
      text += `Its narrowest edge is ${name(e.u, e.v)}, with residual capacity ${e.c} − ${flow[e.id]} = ${narrowest.residual}.`;
      targets.push(inFlow(e), forwardArc(e));
    } else {
      text += `Its narrowest edge is the backward edge ${name(e.v, e.u)}: the ${narrowest.residual} on ${name(e.u, e.v)} that could be undone.`;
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
    const narrowest = d3.least(current.path, (arc) => arc.residual);
    const e = edge(narrowest.edge);
    let text = `Push ${amount} along the path in the flow graph: the total flow is now ${current.total}. `;
    const targets = [];
    if (narrowest.forward) {
      text += `${name(e.u, e.v)} is now full (${flow[e.id]}/${e.c}), so in the residual graph its forward edge is gone, ` +
        `and its backward edge ${name(e.v, e.u)} has residual capacity ${flow[e.id]}: flow that could be undone.`;
      targets.push(inFlow(e), backwardArc(e));
    } else {
      text += `${name(e.u, e.v)}'s flow drops to 0, so its backward edge is gone and its full residual capacity, ${e.c}, is back.`;
      targets.push(inFlow(e), forwardArc(e));
    }
    const back = current.path.find((arc) => !arc.forward && arc !== narrowest);
    if (back) {
      const b = edge(back.edge);
      text += ` ${name(b.u, b.v)} drops from ${before[b.id]} to ${flow[b.id]} (${amount} rerouted), so it has residual capacity ${b.c - flow[b.id]} again.`;
      targets.push(inFlow(b), forwardArc(b));
    }
    return {text, targets};
  }

  const cut = edges.filter((e) => current.reached.has(e.u) && !current.reached.has(e.v));
  return {
    text: `No path that can carry more flow reaches T in the residual graph: the search stops at the shaded nodes. In the flow graph, every edge ` +
      `from a shaded node to an unshaded one is full. Those edges are the minimum cut: ` +
      `${cut.map((e) => e.c).join(" + ") || 0} = ${current.total}, the maximum flow.`,
    targets: [{diagram: "residual", node: "T"}, ...cut.map(inFlow)]
  };
}

// shows the note (making it the first time)
let noteTargets = [];
function showStepNote({text, targets}) {
  let note = document.getElementById("flow-note");
  if (!note) {
    note = document.createElement("div");
    note.id = "flow-note";
    document.getElementById("diagrams").after(note);
    // the pointers are drawn over the page, so they follow any change in layout
    new ResizeObserver(() => { placeNote(); drawNotePointers(); }).observe(document.body);
  }
  noteTargets = targets;
  note.replaceChildren(text);
  placeNote();
  drawNotePointers();
}

// centers the note under the diagrams, or beside them when they're stacked
function placeNote() {
  const note = document.getElementById("flow-note");
  const panels = [...document.querySelectorAll("#diagrams section")].map((p) => p.getBoundingClientRect());
  if (!note || !panels.length) return;
  const [left, right] = [d3.min(panels, (r) => r.left), d3.max(panels, (r) => r.right)];
  const stacked = panels.length > 1 && panels[1].top >= panels[0].bottom - 1;
  const space = document.getElementById("diagrams").getBoundingClientRect().right - right - 24;
  note.classList.toggle("beside", stacked);
  if (stacked) {
    const width = Math.max(180, Math.min(360, space));
    const parent = note.offsetParent;
    const origin = (parent && getComputedStyle(parent).position !== "static" ? parent : document.documentElement).getBoundingClientRect();
    Object.assign(note.style, {position: "absolute", boxSizing: "border-box", width: `${width}px`, marginLeft: "0", left: `${right + 24 - origin.left}px`});
    const [top, bottom] = [d3.min(panels, (r) => r.top), d3.max(panels, (r) => r.bottom)];
    note.style.top = `${(top + bottom) / 2 - note.offsetHeight / 2 - origin.top}px`;
    return;
  }
  Object.assign(note.style, {position: "", boxSizing: "", left: "", top: ""});
  const width = Math.min(640, right - left);
  note.style.width = `${width}px`;
  note.style.marginLeft = `${(left + right) / 2 - width / 2 - note.parentElement.getBoundingClientRect().left}px`;
}

// speech-bubble tails from the note to each target, with an outline around it
function drawNotePointers() {
  let overlay = document.getElementById("note-pointers");
  if (!overlay) overlay = d3.select("body").append("svg").attr("id", "note-pointers").node();
  const svg = d3.select(overlay).html("");
  const note = document.getElementById("flow-note");
  if (!note) return;
  const page = document.documentElement.getBoundingClientRect();
  svg.attr("width", document.documentElement.scrollWidth).attr("height", document.documentElement.scrollHeight);
  const box = note.getBoundingClientRect();

  // each target's outline (rounded, so it doesn't look like a node)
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

  // tails start on the note's nearest edge, near their targets but at least 26px apart, in the targets' order
  const spread = (group, along, from, to) => {
    group.sort((a, b) => a[along] - b[along]);
    group.forEach((t, i) => { t.base = Math.max(from + i * 26, Math.min(to - (group.length - 1 - i) * 26, t[along])); });
    for (let i = 1; i < group.length; i++) group[i].base = Math.max(group[i].base, group[i - 1].base + 26);
  };
  if (note.classList.contains("beside")) {
    spread(found, "y", box.top - page.top + 16, box.bottom - page.top - 16);
    for (const t of found) [t.baseX, t.baseY, t.vertical] = [box.left - page.left, t.base, true];
  } else {
    for (const above of [true, false]) {
      const group = found.filter((t) => (t.y < box.top - page.top) === above);
      spread(group, "x", box.left - page.left + 16, box.right - page.left - 16);
      for (const t of group) [t.baseX, t.baseY] = [t.base, (above ? box.top : box.bottom) - page.top];
    }
  }

  for (const {outline, x, y, baseX, baseY, vertical} of found) {
    const [dx, dy] = [x - baseX, y - baseY];
    const toEdge = Math.min(Math.abs(outline.width / 2 / (dx || 1e-9)), Math.abs(outline.height / 2 / (dy || 1e-9)));
    const [tipX, tipY] = [x - dx * toEdge, y - dy * toEdge];
    const [ox, oy] = vertical ? [0, 7] : [7, 0]; // half the tail's base
    svg.append("path")
      .attr("d", `M${baseX - ox},${baseY - oy}L${tipX},${tipY}L${baseX + ox},${baseY + oy}`)
      .attr("fill", "white").attr("fill-opacity", 0.6)
      .attr("stroke", "#444").attr("stroke-width", 1.5).attr("stroke-linejoin", "round");
    // hides the note's border where the tail joins it
    svg.append("line")
      .attr("x1", baseX - ox * 6 / 7).attr("x2", baseX + ox * 6 / 7).attr("y1", baseY - oy * 6 / 7).attr("y2", baseY + oy * 6 / 7)
      .attr("stroke", "white").attr("stroke-width", 3);
    svg.append("rect")
      .attr("x", outline.x).attr("y", outline.y).attr("width", outline.width).attr("height", outline.height)
      .attr("rx", 4)
      .attr("fill", "none").attr("stroke", "#444").attr("stroke-width", 1.5);
  }
}

// the minimum cut as lines: the borders between the Voronoi cells of reachable points and the rest
function frontierLines(points, reachable, width, height) {
  const voronoi = d3.Delaunay.from(points).voronoi([0, 0, width, height]);
  const key = ([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`;
  const segments = [];

  for (let i = 0; i < points.length; i++) {
    for (const j of voronoi.delaunay.neighbors(i)) {
      if (j < i || reachable[i] === reachable[j]) continue;

      const cornersOfJ = new Set(voronoi.cellPolygon(j).map(key));
      const shared = new Map(voronoi.cellPolygon(i).filter((p) => cornersOfJ.has(key(p))).map((p) => [key(p), p]));
      const [a, b] = shared.values();
      if (a && b) segments.push([a, b]);
    }
  }
  return joinSegments(segments, key);
}

// joins segments that meet end to end into lines
function joinSegments(segments, key) {
  const unused = new Set(segments);
  const lines = [];

  for (const first of segments) {
    if (!unused.delete(first)) continue;
    const line = [...first];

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
const LABEL_OFFSET = {left: [-8, 4, "end"], right: [8, 4, "start"], below: [0, 18, "middle"]};
const formatNumber = d3.format(",");

function createTooltip(container) {
  container.style.position = "relative";
  return d3.create("div")
    .style("position", "absolute")
    .style("pointer-events", "none")
    .style("background", "white")
    .style("border", "1px solid #ccc")
    .style("padding", "2px 6px")
    .style("display", "none");
}

// draws map links, colored by state, plus a wide invisible line for the pointer
const LINK_WIDTH = 3;
function drawLinks(svg, links, point, {normal, current, flow, highlight = () => false, cut = () => false, tooltip, tooltipText, onClick, shape = (e) => [point(e.u), point(e.v)]}) {
  const groups = svg.append("g").selectAll("g").data(links).join("g")
    .on("mousemove", (event, e) => {
      const [x, y] = d3.pointer(event, svg.node());
      tooltip.style("display", null).style("left", `${x + 12}px`).style("top", `${y + 12}px`).text(tooltipText(e));
    })
    .on("mouseleave", () => tooltip.style("display", "none"));
  if (onClick) groups.style("cursor", "pointer").on("click", (event, e) => onClick(e));

  // shifted sideways by its offset, so parallel roads don't overlap
  const outline = (e) => d3.line()(shiftSideways(shape(e), e.offset ?? 0, e.taper ?? 0));
  const line = (stroke, strokeWidth) => groups.append("path")
    .attr("d", outline)
    .attr("fill", "none")
    .attr("stroke", stroke)
    .attr("stroke-width", strokeWidth);

  line(COLORS.lost, (e) => (current(e) === 0 ? LINK_WIDTH : current(e) < normal(e) ? LINK_WIDTH + 6 : 0));
  line(COLORS.unused, (e) => (current(e) > 0 ? 1.5 : 0)); // thinner, not just gray: close to the light blue in brightness
  line((e) => (highlight(e) ? COLORS.path : COLORS.flow), (e) => (flow(e) > 0 || highlight(e) ? LINK_WIDTH : 0));
  line(COLORS.cut, (e) => (cut(e) ? LINK_WIDTH : 0));
  line("transparent", 16);
}

// shifts a line sideways by `offset` pixels, fading to nothing over `taper` pixels at each end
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

function drawFrontier(svg, places, point, reached, width, height) {
  const lines = frontierLines(places.map((p) => point(p.id)), places.map((p) => reached.has(p.id)), width, height);
  svg.append("path")
    .attr("d", lines.map((line) => d3.line().curve(d3.curveBasis)(line)).join(""))
    .call(styleCutLine);
}

// places as dots, named if they have a label
function drawPlaces(svg, places, point, radius, fill) {
  const groups = svg.append("g").attr("pointer-events", "none").selectAll("g").data(places).join("g")
    .attr("transform", (p) => `translate(${point(p.id)})`);

  groups.append("circle")
    .attr("r", radius)
    .attr("fill", fill)
    .attr("stroke", "black")
    .attr("stroke-width", 2);

  groups.filter((p) => p.label)
    .append("text")
    .attr("x", (p) => LABEL_OFFSET[p.label][0])
    .attr("y", (p) => LABEL_OFFSET[p.label][1])
    .attr("text-anchor", (p) => LABEL_OFFSET[p.label][2])
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
    .text((p) => p.id);
}

// the point a fraction of the way along a line
function halfway(points, fraction = 0.5) {
  const pieces = d3.pairs(points, ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay));
  let left = d3.sum(pieces) * fraction;
  for (const [i, length] of pieces.entries()) {
    if (left <= length) return d3.interpolate(points[i], points[i + 1])(left / length || 0);
    left -= length;
  }
  return points.at(-1);
}

function showScore(textId, barId, text, share) {
  document.getElementById(textId).textContent = text;
  document.querySelector(`#${barId} div`).style.width = `${share * 100}%`;
}

// the rail map and score: the reader's strikes, or a step of the algorithm
function drawMap() {
  if (!europe) return;
  const container = document.getElementById("map");
  const tooltip = createTooltip(container);
  const width = container.clientWidth;
  const height = width * 0.75;
  const margin = Math.min(80, width * 0.15); // room for names at the edges
  const projection = d3.geoConicConformal().rotate([-25, 0])
    .fitExtent([[margin, 30], [width - margin, height - 30]], {type: "MultiPoint", coordinates: stations.map((s) => [s.lon, s.lat])});
  const point = (id) => projection([stationById.get(id).lon, stationById.get(id).lat]);
  const stepping = railStep !== null;
  const result = stepping ? undamagedSteps[railStep] : solveRail(destroyed);
  const finished = stepping && railStep === undamagedSteps.length - 1;
  const route = (result.path ?? []).filter((arc) => arc.to !== "sink");
  const onRoute = new Set(route.map((arc) => arc.edge));
  const isDestroyed = (e) => !stepping && destroyed.has(e.id);
  const spent = d3.sum(railLinks.filter((e) => destroyed.has(e.id)), (e) => e.c);
  // any minimum cut counts: nothing gets through, for no more than the maximum flow
  const solved = !stepping && destroyed.size > 0 && result.total === 0 && spent === undamaged.total;
  const showCut = finished || solved;
  const onRailCut = (e) => (finished ? minCut.has(e.id) : solved && destroyed.has(e.id));
  // links carrying more than they would undamaged
  const rerouted = (e) => !stepping && !solved && destroyed.size > 0 && (result.flow[e.id] ?? 0) > (undamaged.flow[e.id] ?? 0);
  const countryColors = {ussr: "#f6e3e3", sat: "#e6ebf2", other: "#f3f3f1"};

  const svg = d3.create("svg").attr("width", width).attr("height", height)
    .attr("font-size", Math.min(16, Math.max(10, width / 30)));

  svg.append("g").selectAll("path").data(europe.features).join("path")
    .attr("d", d3.geoPath(projection))
    .attr("fill", (d) => countryColors[d.properties.role])
    .attr("stroke", "white");

  drawLinks(svg, railLinks, point, {
    normal: (e) => e.c,
    current: (e) => (isDestroyed(e) ? 0 : e.c),
    flow: (e) => result.flow[e.id] ?? 0,
    highlight: (e) => onRoute.has(e.id) || rerouted(e),
    cut: (e) => showCut && onRailCut(e),
    tooltip,
    tooltipText: (e) => (isDestroyed(e) ? `destroyed (${e.c} kt)` : `${result.flow[e.id]}/${e.c} kt`),
    onClick: stepping ? undefined : (e) => toggleLink(e.id)
  });

  // labels the link this step's route fills
  if (route.length) {
    const full = railLinks.find((e) => e.id === d3.least(route, (arc) => arc.residual).edge);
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
  const dot = Math.max(0.5, Math.min(1, width / 500));
  drawPlaces(svg, stations, point, (s) => (isEndpoint(s) ? 7 : 4) * dot, (s) => (destinations.includes(s.id) ? "white" : "black"));

  container.replaceChildren(svg.node(), tooltip.node());

  const share = result.total / undamaged.total;
  showScore("score", "throughput", stepping
    ? `Getting through: ${result.total} of ${undamaged.total} kt/day`
    : solved
      ? `You did it! These ${destroyed.size} links stop every delivery for ${spent} kt/day, the least it can be done for: you found a minimum cut.`
      : `Getting through: ${result.total} of ${undamaged.total} kt/day (${Math.round(share * 100)}%) · Destroyed: ${spent} kt/day`, share);
  document.getElementById("score").classList.toggle("solved", solved);
  if (stepping) showRailStep(result, route, finished, spent);
  document.getElementById("rail-prev").disabled = railStep === 0;
  document.getElementById("rail-next").disabled = finished;
}

function showRailStep(result, route, finished, spent) {
  let caption;
  if (railStep === 0) caption = "Every segment starts empty. Each step finds the shortest route from Moscow to any destination that still has unused capacity.";
  else if (!finished) {
    const added = result.total - undamagedSteps[railStep - 1].total;
    caption = `Route ${railStep}: Moscow to ${route.at(-1).to}, ${route.length} segments. ` +
      `Adds ${added} kt/day.`;
  } else {
    const cut = railLinks.filter((e) => minCut.has(e.id));
    caption = `No route has remaining capacity. The dashed line crosses the ${cut.length} crucial segments, one of which is necessary for each route from Moscow to the target cities. The minimum cut is ${d3.sum(cut, (e) => e.c)} kt/day, the same as the maximum flow.` +
      (spent ? yourStrikes(spent) : "");
  }
  document.getElementById("rail-caption").textContent = caption;
}

function yourStrikes(spent) {
  const left = solveRail(destroyed).total;
  return left > 0
    ? ` Your strikes destroyed ${spent} kt/day, and ${left} kt/day still got through.`
    : ` Your strikes destroyed ${spent} kt/day and stopped everything${spent === undamaged.total ? ", as cheaply as possible" : ""}.`;
}

// switches between the puzzle and the steps
function setRailStepping(on) {
  railStep = on ? 0 : null;
  document.getElementById("rail-mode").textContent = on ? "Back to the puzzle" : "Show the answer, step by step";
  document.getElementById("rail-puzzle").hidden = on;
  document.getElementById("rail-steps").hidden = !on;
  document.getElementById("rail-caption").hidden = !on;
  drawMap();
}
function goToRailStep(i) {
  railStep = Math.min(undamagedSteps.length - 1, Math.max(0, i));
  drawMap();
}

// ~~ Seattle data: regional highways between Lynnwood and Tukwila ~~
// highway junctions: places are labeled (label: where the name goes); the rest are crossings of two roads
const junctions = [
  {id: "Lynnwood", lon: -122.2646, lat: 47.8286, label: "right"},
  {id: "I-5 at SR 104", lon: -122.3177, lat: 47.7773, roads: ["I-5", "SR 104"]},
  {id: "SR 99 at SR 104", lon: -122.3461, lat: 47.7794, roads: ["SR 99", "SR 104"]},
  {id: "Northgate", lon: -122.3296, lat: 47.7058, label: "right"},
  {id: "I-5 at SR 522", lon: -122.3216, lat: 47.6831, roads: ["I-5", "SR 522"]},
  {id: "I-5 at SR 520", lon: -122.3225, lat: 47.6426, roads: ["I-5", "SR 520"]},
  {id: "Downtown", lon: -122.3298, lat: 47.6072, label: "left"},
  {id: "I-5 at I-90", lon: -122.3209, lat: 47.5905, roads: ["I-5", "I-90"]},
  {id: "SR 99 at SR 519", lon: -122.3376, lat: 47.5889, roads: ["SR 99", "SR 519"]},
  {id: "SR 99 at SR 599", lon: -122.2951, lat: 47.4979, roads: ["SR 99", "SR 599"]},
  {id: "I-5 at SR 599", lon: -122.2719, lat: 47.4781, roads: ["I-5", "SR 599"]},
  {id: "Tukwila", lon: -122.2642, lat: 47.4628, label: "left"},
  {id: "Bothell", lon: -122.1843, lat: 47.7603, label: "right"},
  {id: "Bellevue", lon: -122.1883, lat: 47.6301, label: "right"},
  {id: "I-405 at I-90", lon: -122.1754, lat: 47.5815, roads: ["I-405", "I-90"]},
  {id: "Renton", lon: -122.2167, lat: 47.468, label: "right"}
];
const junctionById = new Map(junctions.map((j) => [j.id, j]));
const SEATTLE_ENDS = {SB: ["Lynnwood", "Tukwila"], NB: ["Tukwila", "Lynnwood"]};

// each road's shape (from u to v) in data/seattle-highways.geojson, loaded below
const highwayById = new Map();

// vehicles per hour per lane: about the highest flow WSDOT measures on local freeways (1,600-1,860), and a
// textbook estimate for roads with traffic signals
const FREEWAY = 1800;
const ARTERIAL = 900;

// each road from u (the north end) to v, drawn along its shape in the data. Freeways run in the direction of
// travel; twoWay connectors run either way. Lanes from OpenStreetMap, [southbound, northbound] where they differ;
// the express lanes' 4 is an estimate.
// label: [fraction along, x and y offsets at 16px, text-anchor, numbers on a second line]; graphLabel: in the graph
const seattleRoads = [
  ["Lynnwood", "I-5 at SR 104", "I-5", 4, [0.62, -8, 4, "end"]],
  ["I-5 at SR 104", "Northgate", "I-5", [4, 5], [0.5, 8, 4, "start"]],
  ["I-5 at SR 104", "SR 99 at SR 104", "SR 104", 2, [0.5, 0, -8, "middle"], {perLane: ARTERIAL, twoWay: true}],
  ["SR 99 at SR 104", "SR 99 at SR 519", "SR 99", 3, [0.3, -8, 4, "end"], {perLane: ARTERIAL, graphLabel: [0.5, -8, -4, "end", true]}],
  ["Northgate", "Downtown", "Express lanes", 4, [0.34, 14, 4, "start"], {offset: 8, graphLabel: [0.75, -8, -4, "end", true]}],
  ["Northgate", "I-5 at SR 522", "I-5", 4, [0.5, 8, 4, "start"]],
  ["I-5 at SR 522", "I-5 at SR 520", "Ship Canal Bridge", 4, [0.7, 8, 4, "start"], {graphLabel: [0.35, 8, 4, "start"]}],
  ["I-5 at SR 520", "Downtown", "I-5", 4, [0.5, 8, 4, "start"]],
  ["Downtown", "I-5 at I-90", "I-5", [3, 4], [0.5, 8, 4, "start"]],
  ["I-5 at I-90", "SR 99 at SR 519", "SR 519", 2, [0.5, -20, 18, "end"], {perLane: ARTERIAL, twoWay: true}],
  ["I-5 at I-90", "I-5 at SR 599", "I-5", 5, [0.5, 8, 4, "start"]],
  ["SR 99 at SR 519", "SR 99 at SR 599", "SR 99", 2, [0.5, -8, 4, "end"], {graphLabel: [0.5, -8, -4, "end", true]}],
  ["SR 99 at SR 599", "I-5 at SR 599", "SR 599", 2, [0.2, -8, -6, "end"]],
  ["I-5 at SR 599", "Tukwila", "I-5", 6, [0.2, -8, -4, "end"]],
  ["Lynnwood", "Bothell", "I-405", 3, [0.65, 8, -6, "start", true]],
  ["Bothell", "I-5 at SR 522", "SR 522", 2, [0.3, 0, -8, "middle"], {perLane: ARTERIAL, twoWay: true}],
  ["Bothell", "Bellevue", "I-405", 5, [0.5, 8, -4, "start", true]],
  ["I-5 at SR 520", "Bellevue", "SR 520", 3, [0.55, 0, -8, "middle"], {twoWay: true, graphLabel: [0.5, 0, 18, "middle"]}],
  ["Bellevue", "I-405 at I-90", "I-405", [5, 4], [0.5, 8, -4, "start", true]],
  ["I-5 at I-90", "I-405 at I-90", "I-90", 4, [0.6, 0, 18, "middle"], {twoWay: true}],
  ["I-405 at I-90", "Renton", "I-405", 3, [0.5, 8, -4, "start", true]],
  ["Renton", "Tukwila", "I-405", 4, [0.2, 8, 22, "start"]]
].map(([u, v, name, lanes, label, {perLane = FREEWAY, twoWay = false, offset = 0, graphLabel = label} = {}]) =>
  ({id: `${u} to ${v}`, u, v, name, lanes, perLane, label, graphLabel, twoWay, offset, taper: 20}));

function roadCapacity(road, direction) {
  const lanes = Array.isArray(road.lanes) ? road.lanes[direction === "SB" ? 0 : 1] : road.lanes;
  return lanes * road.perLane;
}

// Edmonds-Karp southbound or northbound, without the closed roads; a two-way road is an edge each way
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
const SEATTLE_BOUNDS = {type: "MultiPoint", coordinates: [[-122.46, 47.443], [-122.1, 47.84]]};

// ~~ Seattle state ~~
let direction = "SB";
let closed = new Set(); // road ids
let seattleSteps = solveSeattle(direction);
let openFlow = seattleSteps.at(-1); // every road open, to compare closures with
let seattleStep = 0;
let seattle = null; // map outlines
let seattleMorph = 0; // 0: the map; 1: the graph
let morphTimer = null;
let experimenting = false; // closing roads, in the graph

// morphs the map to the graph and back (instantly, if the reader prefers reduced motion)
function setSeattleGraph(on) {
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

// junctions in the graph, as fractions of the width and height: SR 99, I-5 and I-405 in columns
const GRAPH_LAYOUT = {
  "Lynnwood": [0.6, 0.03],
  "SR 99 at SR 104": [0.2, 0.13], "I-5 at SR 104": [0.44, 0.13],
  "Bothell": [0.76, 0.2],
  "Northgate": [0.44, 0.27], "I-5 at SR 522": [0.44, 0.37],
  "I-5 at SR 520": [0.44, 0.48], "Bellevue": [0.76, 0.48],
  "Downtown": [0.44, 0.58],
  "SR 99 at SR 519": [0.2, 0.68], "I-5 at I-90": [0.44, 0.68], "I-405 at I-90": [0.76, 0.68],
  "SR 99 at SR 599": [0.2, 0.83], "I-5 at SR 599": [0.44, 0.88], "Renton": [0.76, 0.88],
  "Tukwila": [0.6, 0.96]
};

// a road's shape as `count` evenly spaced points, cached per map width
const resampled = new Map();
function evenPoints(key, points, count) {
  if (!resampled.has(key)) resampled.set(key, d3.range(count).map((i) => halfway(points, i / (count - 1))));
  return resampled.get(key);
}

// the Seattle map at the current step, and the caption, total and bar
function drawSeattle() {
  if (!seattle) return;
  const container = document.getElementById("seattle-map");
  const tooltip = createTooltip(container);
  const width = container.clientWidth;
  const projection = d3.geoMercator().fitWidth(width, SEATTLE_BOUNDS);
  const height = Math.round(d3.geoPath(projection).bounds(SEATTLE_BOUNDS)[1][1]);
  const fontSize = Math.min(14, Math.max(10, width / 38));
  // positions and shapes, between the map (t = 0) and the graph (t = 1)
  const t = d3.easeCubicInOut(seattleMorph);
  const onMap = (id) => projection([junctionById.get(id).lon, junctionById.get(id).lat]);
  const point = (id) => {
    const [x, y] = onMap(id);
    const [fx, fy] = GRAPH_LAYOUT[id];
    return [x + (fx * width - x) * t, y + (fy * height - y) * t];
  };
  const along = (road) => {
    const real = () => highwayById.get(road.id).map((p) => projection(p));
    if (t === 0) return real();
    const curved = evenPoints(`${road.id} ${width}`, real(), 80);
    const [[x1, y1], [x2, y2]] = [point(road.u), point(road.v)];
    return curved.map(([x, y], i) => {
      const f = i / (curved.length - 1);
      return [x + (x1 + (x2 - x1) * f - x) * t, y + (y1 + (y2 - y1) * f - y) * t];
    });
  };
  // the express lanes sit beside I-5, further out in the graph
  const offsetOf = (road) => road.offset * (1 + 2.5 * t);
  const taperOf = (road) => road.taper * (1 + t);
  const shape = (road) => shiftSideways(along(road), offsetOf(road), taperOf(road));
  const labelOf = (road) => (t > 0.5 ? road.graphLabel : road.label);
  // junction dots grow into white nodes
  const nodeRadius = (r) => r + t * 3;
  const nodeFill = d3.interpolateRgb("black", "white")(t);

  const current = seattleSteps[seattleStep];
  const finished = seattleStep === seattleSteps.length - 1;
  const onPath = new Set((current.path ?? []).map((arc) => roadOf(arc.edge).id));
  const capacity = (road) => roadCapacity(road, direction);
  const flow = (road) => netFlow(current, road);
  // roads that picked up traffic after closures
  const rerouted = new Set(finished ? reroutedRoads(current).map((road) => road.id) : []);
  const blue = (road) => onPath.has(road.id) || rerouted.has(road.id);
  const cut = (road) => finished && onCut(road, current.reached);

  const svg = d3.create("svg").attr("width", width).attr("height", height).attr("font-size", fontSize);

  // water under land (lakes are holes in it), fading out in the graph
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
    shape: along,
    normal: capacity,
    current: (road) => (closed.has(road.id) ? 0 : capacity(road)),
    flow,
    highlight: blue,
    cut,
    tooltip,
    tooltipText: (road) => closed.has(road.id)
      ? `${road.name}: closed` + (experimenting ? " (click to reopen)" : "")
      : `${road.name}: ${formatNumber(flow(road))}/${formatNumber(capacity(road))} vehicles/hour` + (road.twoWay ? " (either way)" : "") + (experimenting ? " (click to close)" : ""),
    onClick: experimenting ? toggleRoad : null
  });

  // arrowheads where traffic arrives (both ends of a two-way road), touching the junction's dot
  const [source, sink] = SEATTLE_ENDS[direction];
  const dotRadius = (id) => nodeRadius(id === source || id === sink ? 8 : junctionById.get(id).label ? 4 : 2.5);
  const color = (road) => (closed.has(road.id) ? COLORS.lost : cut(road) ? COLORS.cut : blue(road) ? COLORS.path : flow(road) > 0 ? COLORS.flow : COLORS.unused);
  const arrowEnds = (road) => (road.twoWay ? ["u", "v"] : [direction === "SB" ? "v" : "u"]);
  svg.append("g").attr("pointer-events", "none").selectAll("path")
    .data(seattleRoads.flatMap((road) => arrowEnds(road).map((end) => [road, end])))
    .join("path")
    .attr("d", "M-10,-4.5L0,0L-10,4.5z") // tip at (0, 0)
    .attr("fill", ([road]) => color(road))
    .attr("transform", ([road, end]) => {
      const points = end === "v" ? shape(road) : [...shape(road)].reverse();
      const length = d3.sum(d3.pairs(points, ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay)));
      const gap = dotRadius(road[end]) + 1;
      const [tip, behind] = [halfway(points, 1 - gap / length), halfway(points, 1 - (gap + 10) / length)];
      return `translate(${tip}) rotate(${(Math.atan2(tip[1] - behind[1], tip[0] - behind[0]) * 180) / Math.PI})`;
    });

  if (finished) drawSeattleCut(svg, current.reached, shape, point, labelOf, width, height);

  drawPlaces(svg, junctions.filter((j) => j.id !== source && j.id !== sink), point, (j) => nodeRadius(j.label ? 4 : 2.5), nodeFill);
  const ends = svg.append("g").attr("pointer-events", "none").selectAll("g").data([[source, "Source"], [sink, "Sink"]]).join("g")
    .attr("transform", ([id]) => `translate(${point(id)})`);
  // as on the rail map, in both views: the source black, the sink white
  ends.append("circle").attr("r", nodeRadius(8)).attr("fill", ([id]) => (id === source ? "black" : "white")).attr("stroke", "black").attr("stroke-width", 2);
  ends.append("text")
    .attr("x", ([id]) => (id === "Lynnwood" ? 12 + t * 3 : 0))
    .attr("dy", ([id]) => (id === "Lynnwood" ? "0.35em" : `${1.6 + t * 0.2}em`))
    .attr("text-anchor", ([id]) => (id === "Lynnwood" ? "start" : "middle"))
    .attr("font-weight", "bold")
    .attr("stroke", "white").attr("stroke-width", 3).attr("paint-order", "stroke")
    .text(([id, role]) => `${role}: ${id}`);

  // road names and flow/capacity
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

// a road crosses the minimum cut if the last search reached one of its ends but not the other
function isCut(road, reached) {
  return reached.has(road.u) !== reached.has(road.v);
}
// and is on it if it's open and leads away from the reached end
function onCut(road, reached) {
  if (closed.has(road.id) || !isCut(road, reached)) return false;
  return road.twoWay || reached.has(direction === "SB" ? road.u : road.v);
}

// the minimum cut line: straight across the map through each road on the cut where that works cleanly, otherwise
// the taut border between what the last search reached and the rest
function drawSeattleCut(svg, reached, shape, point, labelOf, width, height) {
  const across = seattleRoads.filter((road) => isCut(road, reached));
  if (!across.length) return;
  const open = seattleRoads.every((road) => isCut(road, reached) === isCut(road, openFlow.reached));
  if (!open && seattleMorph > 0 && seattleMorph < 1) return; // too slow to check every frame
  const roads = new Map(seattleRoads.map((road) => [road, d3.range(0, 1.001, 0.02).map((f) => halfway(shape(road), f))]));
  const dots = junctions.map((j) => [...point(j.id), 8]);

  for (const where of [(road) => (labelOf(road)[0] > 0.5 ? 0.3 : 0.7), () => 0.5]) {
    const crossings = across.map((road) => halfway(shape(road), where(road))).sort((a, b) => a[0] - b[0]);
    const [[x1, y1], [x2, y2]] = [crossings[0], crossings.at(-1)];
    // each end goes out to the side, or down at 45° to the bottom edge
    const lefts = [[0, y1], [x1 - (height - y1), height]];
    const rights = [[width, y2], [x2 + (height - y2), height]];
    for (const [left, right] of d3.cross(lefts, rights)) {
      const line = [left, ...crossings, right];
      if (open || crossesCleanly(line, across, roads, dots)) {
        svg.append("path").attr("d", d3.line().curve(d3.curveMonotoneX)(line)).call(styleCutLine);
        return;
      }
    }
  }

  // otherwise: points along every road, on the side of the end they're nearest (switching away from the label)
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
  const lines = frontierLines(points, sides, width, height).map((line) => pullTaut(line, [...roads.values()], dots));
  svg.append("path").attr("d", lines.map((line) => d3.line().curve(d3.curveCatmullRom.alpha(0.5))(line)).join("")).call(styleCutLine);
}

// whether a line crosses each road in `across` once, no other road, and keeps clear of the rest and the junctions
function crossesCleanly(line, across, roads, dots, gap = 6) {
  if (d3.pairs(line).some(([a, b]) => b[0] <= a[0])) return false;
  const pieces = d3.pairs(line);
  for (const [road, points] of roads) {
    const hits = d3.sum(pieces, ([a, b]) => d3.pairs(points).filter(([c, d]) => crossing(a, b, c, d)).length);
    if (hits !== (across.includes(road) ? 1 : 0)) return false;
    if (!across.includes(road) && pieces.some(([a, b]) => points.some((p) => nearSegment(p, a, b) < gap))) return false;
  }
  return dots.every(([x, y, r]) => pieces.every(([a, b]) => nearSegment([x, y], a, b) >= r));
}

// pulls a line taut like a string: fixed where it crosses roads, as straight as it can between, `gap` pixels clear
function pullTaut(line, roads, dots, gap = 8) {
  const pieces = roads.flatMap((road) => d3.pairs(road));
  let points = [{at: line[0], fixed: true}];
  for (const [a, b] of d3.pairs(line)) {
    const hits = pieces.map(([c, d]) => crossing(a, b, c, d)).filter(Boolean).sort((h, k) => h.t - k.t);
    points.push(...hits.map((hit) => ({at: hit.at, fixed: true})), {at: b, fixed: false});
  }
  points.at(-1).fixed = true;

  // clear of every road (except at its own fixed ends) and junction
  const clear = (p, q) => pieces.every(([c, d]) => {
    if ((p.fixed && nearSegment(p.at, c, d) < 2 * gap) || (q.fixed && nearSegment(q.at, c, d) < 2 * gap)) return true;
    return !crossing(p.at, q.at, c, d) && Math.min(nearSegment(c, p.at, q.at), nearSegment(d, p.at, q.at),
      nearSegment(p.at, c, d), nearSegment(q.at, c, d)) >= gap;
  }) && dots.every(([x, y, r]) => nearSegment([x, y], p.at, q.at) >= r + gap);

  // skip ahead as far as a straight piece stays clear; twice, both ways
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

// where segments ab and cd cross ({at, t: fraction along ab}), or null
function crossing([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const denominator = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (denominator === 0) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denominator;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denominator;
  return t > 0 && t < 1 && u > 0 && u < 1 ? {at: [ax + t * (bx - ax), ay + t * (by - ay)], t} : null;
}

// distance from point p to segment ab
function nearSegment([px, py], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// a road's flow (for a two-way road, the net of both directions)
function netFlow(step, road) {
  if (!road.twoWay) return step.flow[road.id] ?? 0;
  return Math.abs((step.flow[`${road.id}>`] ?? 0) - (step.flow[`${road.id}<`] ?? 0));
}

// open roads carrying more than with every road open
function reroutedRoads(step) {
  if (closed.size === 0) return [];
  return seattleRoads.filter((road) => !closed.has(road.id) && netFlow(step, road) > netFlow(openFlow, road));
}

// a road's name in a sentence; `exact` adds its junctions where names repeat
function roadName(road, exact = true) {
  if (road.name === "Express lanes") return "the express lanes";
  if (road.name === "Ship Canal Bridge") return "the Ship Canal Bridge";
  if (!exact || seattleRoads.filter((other) => other.name === road.name).length === 1) return road.name;
  const place = (id) => { // a junction's name, or its crossroad
    const {label, roads} = junctionById.get(id);
    return label ? id : roads[0] === road.name ? roads[1] : roads[0];
  };
  return `${road.name} between ${place(road.u)} and ${place(road.v)}`;
}
// "a", "a and b", "a, b and c"
const listing = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// demand: as much as the roads leaving the source can carry
function seattleDemand(direction) {
  const [source] = SEATTLE_ENDS[direction];
  const leaves = (road) => road.twoWay ? road.u === source || road.v === source : (direction === "SB" ? road.u : road.v) === source;
  return d3.sum(seattleRoads.filter(leaves), (road) => roadCapacity(road, direction));
}

// the caption, total and bar for this step
function showSeattleStep(current, finished) {
  let caption;
  const [source, sink] = SEATTLE_ENDS[direction];
  const demand = seattleDemand(direction);
  const short = demand - current.total;
  if (seattleStep === 0) {
    caption = `Suppose traffic leaves ${source} as fast as its freeways allow: ${formatNumber(demand)} vehicles per hour. ` +
      `Each step finds the shortest route to ${sink} that still has unused capacity.`;
    if (closed.size > 0) caption += ` This time, with ${closedNames()} closed.`;
  }
  else if (finished && closed.size > 0) caption = closureCaption(current, source, sink);
  else if (!finished) {
    const added = current.total - seattleSteps[seattleStep - 1].total;
    const names = current.path.map((arc) => roadOf(arc.edge).name).filter((name, i, all) => name !== all[i - 1]); // each name once in a row
    const narrowest = d3.least(current.path, (arc) => arc.residual);
    const full = roadOf(narrowest.edge);
    const place = (id) => { // a junction's name, or its crossroad
      const {label, roads} = junctionById.get(id);
      return label ? id : roads[1] === full.name ? roads[0] : roads[1];
    };
    caption = `Route ${seattleStep}: ${names.join(" → ")}. Adds ${formatNumber(added)}, filling ${full.name} between ${place(narrowest.from)} and ${place(narrowest.to)}.`;
  } else if (short > 0) {
    caption = `No route has unused capacity left: ${formatNumber(current.total)} vehicles per hour reach ${sink}, and ${formatNumber(short)} cannot get through. ` +
      `The full roads crossing the dashed line add up to ${formatNumber(current.total)}, the maximum flow.`;
  } else {
    caption = `No route has unused capacity left, and all ${formatNumber(demand)} vehicles per hour reach ${sink}: ` +
      `the freeways leaving ${source} are the bottleneck. They cross the dashed line, and add up to the maximum flow.`;
  }
  if (finished && closed.size === 0) caption += experimenting ? " Click any road to close it." : " Then experiment: what happens if a road closes?";

  document.getElementById("seattle-caption").textContent = caption;
  document.getElementById("seattle-replay")?.toggleAttribute("hidden", !experimenting || closed.size === 0);
  // at the last step, Next starts the experiment
  const next = document.getElementById("seattle-next");
  next.textContent = finished && !experimenting ? "Experiment!" : "Next";
  next.disabled = experimenting;
  document.getElementById("seattle-prev").disabled = seattleStep === 0 && !experimenting;
  document.getElementById("seattle-total").textContent = `Getting through: ${formatNumber(current.total)} of ${formatNumber(demand)} vehicles/hour`;
  const share = (current.total / demand) * 100;
  document.getElementById("seattle-throughput").style.background = finished && short > 0
    ? `linear-gradient(to right, ${COLORS.flow} ${share}%, ${COLORS.lost} ${share}%)`
    : `linear-gradient(to right, ${COLORS.flow} ${share}%, #e6e6e6 ${share}%)`;
}

// the caption with roads closed
function closureCaption(current, source, sink) {
  const which = closedNames();
  const lost = openFlow.total - current.total;
  const moved = [...new Set(reroutedRoads(current).map((road) => roadName(road, false)))];
  const onto = moved.length === 0 ? "" : moved.length <= 4 ? listing(moved) : `${moved.length} other roads`;
  let text;
  if (current.total === 0) text = `With ${which} closed, no route is left from ${source} to ${sink}.`;
  else if (lost === 0 && !onto) text = `With ${which} closed, nothing changes: The routes found did not need ${closed.size > 1 ? "them" : "it"}.`;
  else if (lost === 0) text = `With ${which} closed, all ${formatNumber(current.total)} vehicles per hour still get through: Traffic shifts onto ${onto} (dark blue).`;
  else {
    text = `With ${which} closed, ${formatNumber(current.total)} vehicles per hour get through: ${formatNumber(lost)} fewer` +
      (onto ? `, even with traffic shifted onto ${onto} (dark blue)` : "") +
      `. The open roads crossing the dashed line in yellow are full, and add up to ${formatNumber(current.total)}, the new maximum flow.`;
  }
  // other roads crossing the line: closed, or one-way the wrong way
  const crossers = seattleRoads.filter((road) => isCut(road, current.reached) && !onCut(road, current.reached));
  const shut = crossers.filter((road) => closed.has(road.id));
  const against = crossers.filter((road) => !closed.has(road.id));
  const names = (roads) => (roads.length <= 2 ? listing(roads.map((road) => roadName(road))) : `${roads.length} other roads`);
  if (current.total > 0 && shut.length > 0) {
    text += ` The closed ${shut.length === 1 ? "road crosses" : "roads cross"} it, too, adding nothing.`;
  }
  if (current.total > 0 && against.length > 0) {
    const one = against.length === 1;
    text += ` ${names(against)} ${one ? "crosses" : "cross"} it, too, but in the other direction, so ${one ? "it does not" : "they do not"} count.`;
  }
  return `${text} ` + (experimenting ? "Click a closed road to reopen it, or replay the steps to see how the algorithm got there."
    : "Experiment again to change which roads are closed.");
}

function closedNames() {
  const closedRoads = seattleRoads.filter((road) => closed.has(road.id));
  return closedRoads.length <= 2 ? listing(closedRoads.map((road) => roadName(road))) : `${closedRoads.length} roads`;
}

function toggleRoad(road) {
  if (closed.has(road.id)) closed.delete(road.id);
  else closed.add(road.id);
  seattleSteps = solveSeattle(direction);
  goToSeattleStep(seattleSteps.length - 1);
}

// leaving the last step ends the experiment
function goToSeattleStep(i) {
  seattleStep = Math.min(seattleSteps.length - 1, Math.max(0, i));
  if (experimenting && seattleStep < seattleSteps.length - 1) return setExperimenting(false);
  drawSeattle();
}

// the experiment: the graph, where the reader can close roads
function setExperimenting(on) {
  experimenting = on;
  setSeattleGraph(on);
}
function setDirection(value) {
  direction = value;
  seattleSteps = solveSeattle(direction);
  openFlow = solveSeattle(direction, new Set()).at(-1);
  goToSeattleStep(0);
}
function seattleNext() {
  if (seattleStep === seattleSteps.length - 1) setExperimenting(true);
  else goToSeattleStep(seattleStep + 1);
}

// ~~ controls ~~
function toggleLink(id) {
  if (destroyed.has(id)) destroyed.delete(id);
  else destroyed.add(id);
  drawMap();
}

document.getElementById("load-example").addEventListener("click", loadExample);
document.getElementById("clear-graph").addEventListener("click", clearGraph);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && selectedNode) selectNode(null);
});

// stepping also clears any selection
function goToStep(i) {
  step = Math.min(views.length - 1, Math.max(0, i));
  selectedNode = null;
  drawDiagrams();
}
document.getElementById("prev").addEventListener("click", () => goToStep(step - 1));
document.getElementById("next").addEventListener("click", () => goToStep(step + 1));

document.getElementById("rail-mode").addEventListener("click", () => setRailStepping(railStep === null));
document.getElementById("rail-prev").addEventListener("click", () => goToRailStep(railStep - 1));
document.getElementById("rail-next").addEventListener("click", () => goToRailStep(railStep + 1));

document.getElementById("clear").addEventListener("click", () => {
  destroyed = new Set();
  drawMap();
});

d3.selectAll("input[name=direction]").on("change", (event) => setDirection(event.target.value));
// during the experiment, Previous undoes it
document.getElementById("seattle-prev").addEventListener("click", () => (experimenting ? setExperimenting(false) : goToSeattleStep(seattleStep - 1)));
document.getElementById("seattle-next").addEventListener("click", seattleNext);
document.getElementById("seattle-replay")?.addEventListener("click", () => goToSeattleStep(0));

window.addEventListener("resize", () => {
  resampled.clear();
  placeNote();
  drawNotePointers();
  drawMap();
  drawSeattle();
});

// ~~ legends ~~
// a row (or column) of color keys after an element; each key: [line, thin, dashed, cut or node; color; label]
function addLegend(element, keys, column = false) {
  const legend = d3.create("div").attr("class", column ? "legend column" : "legend");
  for (const [kind, color, label] of keys) {
    const key = legend.append("span");
    const svg = key.append("svg").attr("width", 30).attr("height", 14).attr("aria-hidden", true);
    if (kind === "node") {
      svg.append("circle").attr("cx", 15).attr("cy", 7).attr("r", 5.5).attr("fill", color).attr("stroke", "black").attr("stroke-width", 1.5);
    } else {
      svg.append("line").attr("x1", 2).attr("x2", 28).attr("y1", 7).attr("y2", 7)
        .attr("stroke", color).attr("stroke-width", kind === "dashed" || kind === "thin" ? 2 : 4).attr("stroke-linecap", "round")
        .attr("stroke-dasharray", kind === "dashed" ? "4 3" : null);
      if (kind === "cut") svg.append("line").attr("x1", 15).attr("x2", 15).attr("y1", 0).attr("y2", 14).call(styleCutLine);
    }
    key.append("span").text(label);
  }
  element?.after(legend.node());
}

addLegend(document.getElementById("map"), [
  ["node", "black", "Source (Moscow)"],
  ["node", "white", "Sinks (destinations)"],
  ["line", COLORS.flow, "Freight"],
  ["line", COLORS.path, "Freight rerouted, or route added"],
  ["thin", COLORS.unused, "No freight"],
  ["line", COLORS.lost, "Destroyed"],
  ["cut", COLORS.cut, "Minimum cut"]
], true);
addLegend(document.getElementById("diagrams"), [
  ["line", COLORS.path, "Path being added"],
  ["dashed", COLORS.backward, "Backward edge (flow that can be undone)"],
  ["node", COLORS.reached, "Reached by the last search"],
  ["cut", COLORS.cut, "Minimum cut"]
]);
addLegend(document.getElementById("seattle-map"), [
  ["node", "black", "Source"],
  ["node", "white", "Sink"],
  ["line", COLORS.flow, "Traffic"],
  ["line", COLORS.path, "Route added, or rerouted"],
  ["thin", COLORS.unused, "No traffic"],
  ["line", COLORS.lost, "Closed"],
  ["cut", COLORS.cut, "Minimum cut"]
]);

// ~~ start ~~
drawDiagrams();
d3.json("data/europe.geojson").then((data) => {
  europe = data;
  drawMap();
});
Promise.all([d3.json("data/seattle.geojson"), d3.json("data/seattle-highways.geojson")]).then(([land, roads]) => {
  for (const road of roads.features) highwayById.set(road.properties.id, road.geometry.coordinates);
  seattle = land;
  drawSeattle();
});