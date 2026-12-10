// Runs the solve off the main thread so the page stays responsive on large ranges.
// Protocol: post { config, target, maxIters } -> receives { type: 'progress', iter, expl } ... then
// { type: 'done', result } (see exportResult) or { type: 'error', message }. Cancel = worker.terminate().
import { Spot } from './spot.js';
import { Solver, exportResult } from './solver.js';

self.onmessage = async (e) => {
  const { config, target, maxIters } = e.data;
  try {
    const t0 = performance.now();
    const spot = new Spot(config);
    const solver = new Solver(spot);
    let expl = Infinity;
    while (solver.iter < maxIters) {
      solver.run(25);
      if (solver.iter % 50 === 0) {
        expl = solver.exploitability();
        self.postMessage({ type: 'progress', iter: solver.iter, expl });
        if (expl <= target) break;
      }
    }
    const summary = solver.analyze();
    summary.ms = performance.now() - t0;
    self.postMessage({ type: 'done', result: exportResult(spot, summary) });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
