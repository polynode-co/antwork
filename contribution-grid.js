/**
 * @schema 2.10
 * @input cols: number = 53
 * @input rows: number = 7
 * @input cellSize: number = 12
 * @input gap: number = 3
 * @input radius: number = 2
 * @input empty: color = #F1ECE2
 * @input l1: color = #FAD7B6
 * @input l2: color = #F7B380
 * @input l3: color = #F58E50
 * @input l4: color = #FF6D1F
 */

const cols = Math.max(1, Math.floor(pencil.input.cols));
const rows = Math.max(1, Math.floor(pencil.input.rows));
const size = pencil.input.cellSize;
const gap = pencil.input.gap;
const radius = pencil.input.radius;

const colors = [
  pencil.input.empty,
  pencil.input.l1,
  pencil.input.l2,
  pencil.input.l3,
  pencil.input.l4,
];

const nodes = [];

for (let c = 0; c < cols; c++) {
  // Cadence varies across the year: ramp-up in recent weeks, quieter at start
  const trend = c / cols;
  for (let r = 0; r < rows; r++) {
    const x = c * (size + gap);
    const y = r * (size + gap);

    // Weekends (r=0 Sun, r=6 Sat) are quieter
    const weekendDip = r === 0 || r === 6 ? 0.45 : 1.0;
    const noise = Math.random();
    const intensity = noise * weekendDip * (0.55 + trend * 0.85);

    let level;
    if (intensity < 0.22) level = 0;
    else if (intensity < 0.42) level = 1;
    else if (intensity < 0.62) level = 2;
    else if (intensity < 0.82) level = 3;
    else level = 4;

    nodes.push({
      type: "rectangle",
      x,
      y,
      width: size,
      height: size,
      cornerRadius: radius,
      fill: colors[level],
    });
  }
}

return nodes;
