/** How an image sits in the preview: `scale` 1 fits it whole; `x`/`y` move its centre away from the stage's centre, in px. */
export interface ZoomView { scale: number; x: number; y: number }
export interface Point { x: number; y: number }
/** The stage's size on screen and the image's own size. */
export interface ZoomFrame { width: number; height: number; imageWidth: number; imageHeight: number }

export const FIT: ZoomView = { scale: 1, x: 0, y: 0 };
export const MAX_ZOOM = 8;

function limit(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Move the image, but never past its own edge; a side that fits stays centred. */
export function pan(view: ZoomView, dx: number, dy: number, frame: ZoomFrame): ZoomView {
  const fit = Math.min(frame.width / frame.imageWidth, frame.height / frame.imageHeight);
  const spareX = Math.max(0, (frame.imageWidth * fit * view.scale - frame.width) / 2);
  const spareY = Math.max(0, (frame.imageHeight * fit * view.scale - frame.height) / 2);
  return { scale: view.scale, x: limit(view.x + dx, 0 - spareX, spareX), y: limit(view.y + dy, 0 - spareY, spareY) };
}

/** Zoom by `factor`, keeping the spot under `point` (measured from the stage's centre) in place. */
export function zoomAt(view: ZoomView, factor: number, point: Point, frame: ZoomFrame): ZoomView {
  const scale = limit(view.scale * factor, 1, MAX_ZOOM);
  const ratio = scale / view.scale;
  return pan({ scale, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio }, 0, 0, frame);
}

/** Which way a finger swiped: 1 for the next image, -1 for the previous, 0 when it was not a sideways swipe. */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}
