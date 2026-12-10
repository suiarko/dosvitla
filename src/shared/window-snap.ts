export interface WidgetGeometry {
  platform: 'mac' | 'win';
  width: number;
  height: number;
  devExtraHeight: number;
  outerMargin: number;
  gridStepX: number;
  gridStepY: number;
  snapThreshold: number;
  cornerRadius: number;
}

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapResult {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
}

/**
 * Standard desktop widget dimensions:
 * - macOS / iOS (Apple WidgetKit systemMedium): 364 x 170 pt (2 x 170 small + 24pt gutter), 16pt margin, 22pt radius
 * - Windows 11 (Fluent 4px-grid Medium card): 360 x 180 px, 12px margin, 12px radius
 */
export function getWidgetGeometry(platform: NodeJS.Platform = process.platform): WidgetGeometry {
  if (platform === 'darwin') {
    return {
      platform: 'mac',
      width: 364,
      height: 170,
      devExtraHeight: 30,
      outerMargin: 16,
      gridStepX: 194, // 170 (systemSmall) + 24 (standard Sonoma/Sequoia widget gutter)
      gridStepY: 194, // 170 (systemSmall/Medium height) + 24 gutter
      snapThreshold: 24,
      cornerRadius: 22,
    };
  }

  return {
    platform: 'win',
    width: 360,
    height: 180,
    devExtraHeight: 30,
    outerMargin: 12,
    gridStepX: 184, // 4px-aligned Windows 11 desktop widget column step
    gridStepY: 192, // 180 + 12px gutter
    snapThreshold: 24,
    cornerRadius: 12,
  };
}

function findNearestAnchor(value: number, anchors: number[], threshold: number): {
  value: number;
  snapped: boolean;
} {
  let best = value;
  let bestDist = threshold + 1;

  for (const anchor of anchors) {
    const dist = Math.abs(value - anchor);
    if (dist <= threshold && dist < bestDist) {
      bestDist = dist;
      best = anchor;
    }
  }

  return { value: best, snapped: bestDist <= threshold };
}

export function clampToWorkArea(bounds: RectBounds, workArea: RectBounds): { x: number; y: number } {
  const minX = workArea.x;
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - bounds.width);
  const minY = workArea.y;
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - bounds.height);

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, bounds.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, bounds.y))),
  };
}

/**
 * Magnetically snaps the widget window to screen edges, corners, and standard
 * macOS/Windows desktop widget grid slots when within `geometry.snapThreshold`.
 */
export function computeSnappedPosition(
  bounds: RectBounds,
  workArea: RectBounds,
  geometry: WidgetGeometry,
  snapEnabled: boolean,
): SnapResult {
  const clamped = clampToWorkArea(bounds, workArea);
  if (!snapEnabled) {
    return { x: clamped.x, y: clamped.y, snappedX: false, snappedY: false };
  }

  const minX = workArea.x;
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - bounds.width);
  const minY = workArea.y;
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - bounds.height);

  const xAnchors: number[] = [];
  for (let x = workArea.x + geometry.outerMargin; x <= maxX; x += geometry.gridStepX) {
    xAnchors.push(Math.round(x));
  }
  for (
    let x = workArea.x + workArea.width - geometry.outerMargin - bounds.width;
    x >= minX;
    x -= geometry.gridStepX
  ) {
    xAnchors.push(Math.round(x));
  }

  const yAnchors: number[] = [];
  for (let y = workArea.y + geometry.outerMargin; y <= maxY; y += geometry.gridStepY) {
    yAnchors.push(Math.round(y));
  }
  for (
    let y = workArea.y + workArea.height - geometry.outerMargin - bounds.height;
    y >= minY;
    y -= geometry.gridStepY
  ) {
    yAnchors.push(Math.round(y));
  }

  const resX = findNearestAnchor(clamped.x, xAnchors, geometry.snapThreshold);
  const resY = findNearestAnchor(clamped.y, yAnchors, geometry.snapThreshold);

  return {
    x: Math.min(maxX, Math.max(minX, resX.value)),
    y: Math.min(maxY, Math.max(minY, resY.value)),
    snappedX: resX.snapped,
    snappedY: resY.snapped,
  };
}
