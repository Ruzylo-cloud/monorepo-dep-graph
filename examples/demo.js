const { buildGraph, topologicalOrder, affected, toDot } = require("../dist/index.js");

// 5 fake workspace packages. "ui" -> "core" -> "utils" -> "ui" forms a cycle.
const workspacePackages = [
  { path: "packages/utils", pkg: { name: "utils", dependencies: { ui: "workspace:*" } } },
  { path: "packages/core", pkg: { name: "core", dependencies: { utils: "workspace:*" } } },
  { path: "packages/ui", pkg: { name: "ui", dependencies: { core: "workspace:*" } } },
  { path: "packages/api", pkg: { name: "api", dependencies: { core: "workspace:*" } } },
  { path: "packages/app", pkg: { name: "app", dependencies: { ui: "workspace:*", api: "workspace:*" } } },
];

const graph = buildGraph(workspacePackages);

console.log("--- Topological order (cyclic graph) ---");
const topo = topologicalOrder(graph);
console.log(topo);
if (topo.order.length !== 0) {
  throw new Error("demo assertion failed: expected empty order for cyclic graph");
}
if (!topo.cycle) {
  throw new Error("demo assertion failed: expected a named cycle");
}
console.log(`Cycle named: ${topo.cycle.cycle.join(" -> ")}`);
const cycleMembers = new Set(topo.cycle.cycle);
if (!cycleMembers.has("ui") || !cycleMembers.has("core") || !cycleMembers.has("utils")) {
  throw new Error("demo assertion failed: expected cycle to include ui, core, utils");
}

console.log("\n--- Now break the cycle and show a clean build order ---");
workspacePackages[0].pkg.dependencies = {}; // utils no longer depends on ui
const cleanGraph = buildGraph(workspacePackages);
const cleanTopo = topologicalOrder(cleanGraph);
console.log(cleanTopo.order);
if (cleanTopo.cycle) throw new Error("demo assertion failed: expected no cycle after fix");
if (cleanTopo.order.indexOf("utils") > cleanTopo.order.indexOf("core")) {
  throw new Error("demo assertion failed: utils must build before core");
}
if (cleanTopo.order.indexOf("app") !== cleanTopo.order.length - 1) {
  throw new Error("demo assertion failed: app should build last");
}

console.log("\n--- Affected set (on the clean graph): who is downstream of 'utils'? ---");
const affectedSet = affected(cleanGraph, "utils");
console.log([...affectedSet]);
if (!affectedSet.has("core") || !affectedSet.has("ui") || !affectedSet.has("api") || !affectedSet.has("app")) {
  throw new Error("demo assertion failed: expected core/ui/api/app all downstream of utils");
}

console.log("\n--- DOT export ---");
console.log(toDot(cleanGraph));

console.log("\nDemo assertions passed.");
