// Usage: node test/breakpoints.js
// Shots-to-kill / time-to-kill table for every weapon x zone x operative HP (no armour, no falloff).
import { WEAPONS, CHARACTERS } from '../shared/constants.js';
const hps = [...new Set(Object.values(CHARACTERS).map((c) => c.hp))].sort((a, b) => a - b);
const rows = [];
for (const w of Object.values(WEAPONS)) {
  if (w.type !== 'hitscan') continue;
  for (const [zone, mul] of [['head', w.head], ['body', w.body ?? 1], ['legs', w.legs ?? 1]]) {
    const per = w.dmg * mul * w.pellets;
    const stk = hps.map((hp) => Math.ceil(hp / per));
    rows.push({ weapon: w.id, zone, mult: mul, dmgPerShot: +per.toFixed(1), [`STK ${hps.join('/')}`]: stk.join('/'), 'TTK@100hp(s)': +((Math.ceil(100 / per) - 1) * w.interval).toFixed(2), dps: Math.round(per / w.interval) });
  }
}
console.table(rows);
