const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/automations.js'), 'utf8');
const context = vm.createContext({
  console, Date, Math, Set, Map, setTimeout,
  CSS: { escape: value => value },
  window: { CSS: { escape: value => value }, ibexConfirm: async () => true },
  document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
  globalThis: {},
});
vm.runInContext(source.slice(0, source.lastIndexOf('Ibex.register(')), context);
const Controller = vm.runInContext('AutomationsController', context);

function harness(nodes) {
  const controller = Object.create(Controller.prototype);
  const workflow = controller._normalizeWorkflow({ id: 'wf', title: 'Teste', nodes, edges: [] });
  controller.currentWorkflow = workflow;
  controller._workflows = [workflow];
  controller._activeWfId = 'wf';
  controller._selectedEdgeId = null;
  controller._state = { toastSuccess() {}, toastWarn() {}, toastError() {} };
  controller._storage = { saveAutomation: async () => {} };
  controller._drawLines = () => controller._syncEdges(workflow);
  return { controller, workflow };
}
const node = (id, type = 'action') => ({ id, type, tool: type, x: 10, y: 20, next: [] });

test('four-port direction rules, magnet candidate and cycle/duplicate prevention', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b'), node('c')]);
  const port = (id, direction, position) => {
    const parent = { dataset: { id } };
    return { dataset: { direction, port: position }, closest: selector => selector === '.flow-node' ? parent : null };
  };
  const outA = port('a', 'out', 'right');
  const inB = port('b', 'in', 'top');
  controller._connecting = { port: outA };
  assert.equal(controller._connectionCandidate(port('b', 'out', 'bottom')), null);
  assert.equal(controller._connectionCandidate(outA), null);
  assert.equal(controller._connectionCandidate(inB).targetPort, 'top');
  assert.equal(controller._connectNodes('a', 'b', 'right', 'top'), true);
  assert.equal(controller._connectNodes('a', 'b', 'bottom', 'left'), false);
  assert.equal(controller._connectNodes('b', 'a', 'right', 'top'), false);
  assert.equal(workflow.edges.length, 1);
  assert.equal(workflow.edges[0].targetHandle, 'top');
  controller._connecting = { port: inB };
  assert.equal(controller._connectionCandidate(port('c', 'in', 'left')), null);
  assert.equal(controller._connectionCandidate(port('c', 'out', 'right')).sourceId, 'c');
  controller._selectedEdgeId = workflow.edges[0].id;
  assert.equal(controller._deleteSelectedEdge(), true);
  assert.equal(workflow.edges.length, 0);
  assert.equal(workflow.nodes[0].next.length, 0);
});

test('condition bottom maps to No and legacy connections keep port metadata', () => {
  const { controller, workflow } = harness([node('a', 'condition'), node('b')]);
  assert.equal(controller._connectNodes('a', 'b', 'bottom', 'left'), true);
  assert.equal(workflow.nodes[0].branches.no[0], 'b');
  assert.equal(workflow.edges[0].sourceHandle, 'bottom');
  assert.equal(workflow.edges[0].targetHandle, 'left');
  controller._syncEdges(workflow);
  assert.equal(workflow.edges[0].targetHandle, 'left');
  const legacy = controller._normalizeWorkflow({
    id: 'legacy',
    definition: { nodes: [node('x', 'trigger'), node('y')], edges: [{ id: 'x:next:y', source: 'x', target: 'y', sourceHandle: 'out' }] }
  });
  assert.equal(legacy.nodes[0].next[0], 'y');
  controller._syncEdges(legacy);
  assert.equal(legacy.edges[0].sourceHandle, 'out');
});

test('node drag changes coordinates without creating an edge', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  const element = { dataset: { id: 'a' }, classList: { add() {} } };
  controller._clientToCanvas = (x,y) => ({ x,y });
  controller._selectNode = () => {};
  controller._updateNodePosition = () => {};
  controller._handleMouseDown({
    button: 0, clientX: 20, clientY: 30, pointerId: 1,
    target: { closest: selector => selector === '.flow-node' ? element : null }, preventDefault() {}
  });
  controller._handleMouseMove({ clientX: 45, clientY: 60, preventDefault() {} });
  assert.equal(workflow.nodes[0].x, 35);
  assert.equal(workflow.nodes[0].y, 50);
  assert.equal(workflow.edges.length, 0);
});

test('deleting a node removes all incoming and outgoing connections', async () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b'), node('c')]);
  controller._connectNodes('a', 'b');
  controller._connectNodes('b', 'c');
  controller._activeStepId = 'b';
  controller._closeConfigPanel = () => {};
  controller._renderNodes = () => {};
  controller._renderSidebar = () => {};
  await controller._deleteActiveNode();
  assert.equal(workflow.nodes.length, 2);
  assert.equal(workflow.nodes[0].next.length, 0);
  assert.equal(workflow.edges.length, 0);
});

test('zoom stays bounded and transforms both canvas layers', () => {
  const { controller } = harness([node('a', 'trigger')]);
  const layers = { 'flow-svg-layer': { style: {} }, 'nodes-layer': { style: {} } };
  context.document.getElementById = id => layers[id] || null;
  controller._setZoom(3);
  assert.equal(controller._zoom, 2);
  assert.equal(layers['flow-svg-layer'].style.transform, 'scale(2)');
  assert.equal(layers['nodes-layer'].style.transform, 'scale(2)');
  controller._setZoom(.1);
  assert.equal(controller._zoom, .5);
  context.document.getElementById = () => null;
});

test('snap finds nearby ports and cancellation never creates a connection', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  const owner = { dataset: { id: 'a' } };
  const start = {
    dataset: { direction: 'out', port: 'right' },
    closest: selector => selector === '.flow-node' ? owner : null,
    getBoundingClientRect: () => ({ left: 40, top: 40, width: 12, height: 12 })
  };
  const target = {
    dataset: { direction: 'in', port: 'top' },
    closest: selector => selector === '.flow-node' ? { dataset: { id: 'b' } } : null,
    getBoundingClientRect: () => ({ left: 90, top: 90, width: 12, height: 12 })
  };
  context.document.elementFromPoint = () => null;
  context.document.querySelectorAll = selector => selector === '#nodes-layer .node-port' ? [start, target] : [];
  context.document.body = { classList: { remove() {} } };
  assert.equal(controller._portAt(100, 96), target);
  assert.equal(controller._portAt(140, 96), target);
  assert.equal(controller._portAt(200, 96), null);
  controller._connecting = { port: start, sourceId: 'a' };
  controller._handleMouseUp({ type: 'pointercancel', clientX: 96, clientY: 96 });
  assert.equal(workflow.edges.length, 0);
  context.document.querySelectorAll = () => [];
});

test('new node chooses the nearest existing box for automatic connection', () => {
  const { controller } = harness([]);
  const far = { ...node('far'), x: 10, y: 10 };
  const near = { ...node('near'), x: 360, y: 180 };
  assert.equal(controller._nearestNode([far, near], 600, 180).id, 'near');
  assert.equal(controller._nearestNode([], 600, 180), null);
});

test('dragging from an output to a nearby input persists the edge', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  const captures = [];
  const canvas = { setPointerCapture: id => captures.push(id), releasePointerCapture: id => captures.push(-id) };
  const makePort = (id, direction, position, left) => ({
    dataset: { direction, port: position },
    closest: selector => selector === '.flow-node' ? { dataset: { id }, classList: { add() {} } } : null,
    getBoundingClientRect: () => ({ left, top: 90, width: 20, height: 20 })
  });
  const source = makePort('a', 'out', 'right', 20);
  const target = makePort('b', 'in', 'left', 190);
  context.document.body = { classList: { add() {}, remove() {} } };
  context.document.getElementById = id => id === 'builder-canvas' ? canvas : null;
  context.document.elementFromPoint = () => null;
  context.document.querySelector = () => null;
  context.document.querySelectorAll = selector => selector === '#nodes-layer .node-port' ? [source, target] : [];
  controller._clientToCanvas = () => ({ x: 0, y: 0 });
  controller._drawTemporaryConnection = () => {};
  controller._handleMouseDown({ button: 0, pointerId: 7, clientX: 30, clientY: 100, target: { closest: selector => selector === '.node-port' ? source : null }, preventDefault() {}, stopPropagation() {} });
  controller._handleMouseUp({ type: 'pointerup', clientX: 235, clientY: 100 });
  assert.equal(workflow.edges.length, 1);
  assert.equal(workflow.edges[0].source, 'a');
  assert.equal(workflow.edges[0].target, 'b');
  assert.deepEqual(captures, [7, -7]);
  context.document.querySelectorAll = () => [];
  context.document.getElementById = () => null;
});

test('pan scrolls the canvas without touching nodes or connections', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  const canvas = { scrollLeft: 100, scrollTop: 80 };
  context.document.getElementById = () => canvas;
  controller._isPanning = true;
  controller._panOffset = { x: 50, y: 50 };
  controller._handleMouseMove({ clientX: 70, clientY: 60, preventDefault() {} });
  assert.equal(canvas.scrollLeft, 80);
  assert.equal(canvas.scrollTop, 70);
  assert.equal(workflow.edges.length, 0);
  context.document.getElementById = () => null;
});

test('connected edge geometry follows moved nodes', () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  controller._connectNodes('a', 'b');
  const start = controller._nodeAnchor(workflow.nodes[0], 'right');
  const before = controller._edgeCurve(start, { ...controller._nodeAnchor(workflow.nodes[1], 'top'), port: 'top' }, 'right');
  workflow.nodes[1].x += 120;
  workflow.nodes[1].y += 80;
  const after = controller._edgeCurve(start, { ...controller._nodeAnchor(workflow.nodes[1], 'top'), port: 'top' }, 'right');
  assert.notEqual(before, after);
  assert.equal(workflow.edges.length, 1);
});

test('connection and disconnection are sent to persistence', async () => {
  const { controller, workflow } = harness([node('a', 'trigger'), node('b')]);
  const snapshots = [];
  controller._storage.saveAutomation = async wf => snapshots.push(JSON.stringify(wf.edges));
  controller._connectNodes('a', 'b', 'right', 'left');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(JSON.parse(snapshots.at(-1))[0].targetHandle, 'left');
  const restored = controller._normalizeWorkflow(JSON.parse(JSON.stringify(workflow)));
  controller._syncEdges(restored);
  assert.equal(restored.edges[0].targetHandle, 'left');
  controller._selectedEdgeId = workflow.edges[0].id;
  controller._deleteSelectedEdge();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(JSON.parse(snapshots.at(-1)).length, 0);
});
