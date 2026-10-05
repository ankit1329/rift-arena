import { NavGrid } from '../server/nav.js';
const nav = new NavGrid();
console.log('nodes', nav.nodes.length, 'build ms', nav.buildTime);
const tests = [
  [[-66, 0, -20], [0, 12, 0], 'spawn -> tower top'],
  [[-66, 0, -20], [54, 4, 0], 'spawn -> ruins mezzanine'],
  [[66, 0, 24], [-18, 6, -68.5], 'spawn -> forge roof'],
  [[0, 0, 30], [25, 6, 60], 'plaza -> ice tower'],
  [[0, 0, 30], [-56, 9, 0], 'plaza -> hilltop'],
  [[-30, 0, -40], [30, 0, -62], 'across lava via bridge'],
];
for (const [a, b, name] of tests) {
  const s = nav.nearest(...a, 3), g = nav.nearest(b[0], b[1] + 0.5, b[2], 3);
  const t0 = performance.now();
  const p = nav.findPath(s, g);
  console.log(name, s, g, p ? `len=${p.length}` : 'NO PATH', (performance.now() - t0).toFixed(1) + 'ms', g >= 0 ? `goalY=${nav.nodes[g].y.toFixed(1)}` : '');
}
