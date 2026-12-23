// The shape a cover is shown in, as width over height. Most books are near
// enough 2:3 to be trimmed to it, which keeps a shelf even. Picture books
// come square, or wider than they're tall, and trimming those cuts the
// title off, so they're shown whole.
export const BOOK_SHAPE = 2 / 3;
// Past this the trim would take more than a sliver off each side
const WIDEST_TRIMMED = 0.75;

export function coverShape(width: number, height: number) {
  if (!(width > 0 && height > 0)) return BOOK_SHAPE;
  const ratio = width / height;
  return ratio > WIDEST_TRIMMED ? ratio : BOOK_SHAPE;
}
