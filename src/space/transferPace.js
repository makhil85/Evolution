// Use flight data even when the HUD is collapsed or the cue is translated.
export function transferPace(plan, aligned, cruise) {
  if (!plan || !['wait', 'point'].includes(plan.phase) || !Number.isFinite(plan.tau)) return cruise;
  const seconds = plan.tau;
  if (seconds <= 5 || (seconds <= 120 && (!aligned || Math.abs(plan.err ?? 0) > 0.45))) return 0;
  return seconds > 600 ? 4 : seconds > 120 ? 3 : seconds > 30 ? 2 : 1;
}
