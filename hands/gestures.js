// What a set of 21 hand landmarks is doing. Points are { x, y, z }.
const span = (points, a, b) =>
  Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y, (points[a].z || 0) - (points[b].z || 0));

// Flat distances only: the depth of a fingertip is mostly guesswork. The palm's
// width stands in for its length when the hand tips toward the camera.
export function pinchRatio(points, aspect = 1) {
  // Normalized camera coordinates have different units on the two axes.
  const flat = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
  const palm = Math.max(flat(0, 9), flat(5, 17) * 1.2);
  return flat(4, 8) / Math.max(1e-6, palm);
}

export function jointAngle(a, b, c) {
  const u = [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)];
  const v = [c.x - b.x, c.y - b.y, (c.z || 0) - (b.z || 0)];
  const size = Math.hypot(...u) * Math.hypot(...v);
  if (size < 1e-10) return 180;
  const cosine = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / size;
  return (Math.acos(Math.min(1, Math.max(-1, cosine))) * 180) / Math.PI;
}

// A straight index finger that stands out from the middle one. Once pointing,
// the other fingers may relax a little.
export function isPointing(points, already = false) {
  const straight = jointAngle(points[5], points[6], points[7]) > 137;
  return straight && span(points, 12, 0) < span(points, 8, 0) * (already ? 0.95 : 0.85);
}

export function palmCenter(points) {
  const ids = [0, 5, 9, 13, 17];
  return {
    x: ids.reduce((sum, i) => sum + points[i].x, 0) / ids.length,
    y: ids.reduce((sum, i) => sum + points[i].y, 0) / ids.length,
  };
}

export const pinchPoint = (points) => ({
  x: (points[4].x + points[8].x) / 2,
  y: (points[4].y + points[8].y) / 2,
});
