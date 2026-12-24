// Greedy label placement: boxes earlier in the list win; a box is kept when it overlaps no kept box.

export interface Box {
  id: string;
  /** Left and top edge, px. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export function declutter(boxes: Box[]): Set<string> {
  const kept: Box[] = [];
  const ids = new Set<string>();
  for (const b of boxes) {
    if (kept.some((k) => b.x < k.x + k.w && k.x < b.x + b.w && b.y < k.y + k.h && k.y < b.y + b.h)) continue;
    kept.push(b);
    ids.add(b.id);
  }
  return ids;
}
