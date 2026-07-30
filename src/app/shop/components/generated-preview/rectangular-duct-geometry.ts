export interface GeometryPoint {
  x: number;
  y: number;
}

export interface DimensionLine {
  start: GeometryPoint;
  end: GeometryPoint;
  extensionStart: GeometryPoint;
  extensionEnd: GeometryPoint;
  label: GeometryPoint;
}

export interface RectangularDuctGeometry {
  widthA: number;
  heightB: number;
  lengthL: number;
  scale: number;
  projectedBoundingWidth: number;
  projectedBoundingHeight: number;
  vectors: {
    width: GeometryPoint;
    height: GeometryPoint;
    length: GeometryPoint;
  };
  paths: {
    top: string;
    left: string;
    right: string;
  };
  points: {
    frontBottomLeft: GeometryPoint;
    frontBottomRight: GeometryPoint;
    frontTopLeft: GeometryPoint;
    frontTopRight: GeometryPoint;
    backBottomLeft: GeometryPoint;
    backBottomRight: GeometryPoint;
    backTopLeft: GeometryPoint;
    backTopRight: GeometryPoint;
  };
  dimensions: {
    widthA: DimensionLine;
    heightB: DimensionLine;
    lengthL: DimensionLine;
  };
  endView: {
    box: { x: number; y: number; width: number; height: number };
    title: GeometryPoint;
    section: { x: number; y: number; width: number; height: number };
    widthLine: { start: GeometryPoint; end: GeometryPoint; label: GeometryPoint };
    heightLine: { start: GeometryPoint; end: GeometryPoint; label: GeometryPoint };
  };
  renderedSectionRatio: number;
}

export interface RectangularDuctGeometryInput {
  widthA: number;
  heightB: number;
  lengthL: number;
  viewportWidth: number;
  viewportHeight: number;
  margins?: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
}

const DEFAULT_MARGINS = {
  left: 22,
  right: 18,
  top: 34,
  bottom: 18
};

function toFinitePositive(value: unknown, fallback = 1): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function plus(a: GeometryPoint, b: GeometryPoint): GeometryPoint {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scalePoint(point: GeometryPoint, factor: number): GeometryPoint {
  return { x: point.x * factor, y: point.y * factor };
}

function pathFrom(points: GeometryPoint[]): string {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ') + ' Z';
}

export function buildRectangularDuctGeometry(input: RectangularDuctGeometryInput): RectangularDuctGeometry {
  const widthA = toFinitePositive(input.widthA);
  const heightB = toFinitePositive(input.heightB);
  const lengthL = toFinitePositive(input.lengthL);

  const viewportWidth = toFinitePositive(input.viewportWidth, 520);
  const viewportHeight = toFinitePositive(input.viewportHeight, 340);
  const margins = {
    ...DEFAULT_MARGINS,
    ...(input.margins ?? {})
  };

  const endViewWidth = Math.max(132, Math.min(170, viewportWidth * 0.28));
  const viewGap = 12;

  const isoArea = {
    x: margins.left,
    y: margins.top,
    width: Math.max(180, viewportWidth - margins.left - margins.right - endViewWidth - viewGap),
    height: Math.max(140, viewportHeight - margins.top - margins.bottom)
  };

  const widthVector: GeometryPoint = { x: widthA, y: 0 };
  const heightVector: GeometryPoint = { x: 0, y: -heightB };
  const lengthVector: GeometryPoint = { x: lengthL * 0.65, y: -lengthL * 0.35 };

  const origin: GeometryPoint = { x: 0, y: 0 };

  const frontBottomLeft = origin;
  const frontBottomRight = plus(origin, widthVector);
  const frontTopLeft = plus(origin, heightVector);
  const frontTopRight = plus(frontBottomRight, heightVector);

  const backBottomLeft = plus(frontBottomLeft, lengthVector);
  const backBottomRight = plus(frontBottomRight, lengthVector);
  const backTopLeft = plus(frontTopLeft, lengthVector);
  const backTopRight = plus(frontTopRight, lengthVector);

  const projectedPoints = [
    frontBottomLeft,
    frontBottomRight,
    frontTopLeft,
    frontTopRight,
    backBottomLeft,
    backBottomRight,
    backTopLeft,
    backTopRight
  ];

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of projectedPoints) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }

  const projectedBoundingWidth = Math.max(1, maxX - minX);
  const projectedBoundingHeight = Math.max(1, maxY - minY);

  const scale = Math.min(
    isoArea.width / projectedBoundingWidth,
    isoArea.height / projectedBoundingHeight
  );

  const translateX = isoArea.x + (isoArea.width - projectedBoundingWidth * scale) / 2 - minX * scale;
  const translateY = isoArea.y + (isoArea.height - projectedBoundingHeight * scale) / 2 - minY * scale;

  const project = (point: GeometryPoint): GeometryPoint => ({
    x: point.x * scale + translateX,
    y: point.y * scale + translateY
  });

  const pFrontBottomLeft = project(frontBottomLeft);
  const pFrontBottomRight = project(frontBottomRight);
  const pFrontTopLeft = project(frontTopLeft);
  const pFrontTopRight = project(frontTopRight);
  const pBackBottomLeft = project(backBottomLeft);
  const pBackBottomRight = project(backBottomRight);
  const pBackTopLeft = project(backTopLeft);
  const pBackTopRight = project(backTopRight);

  const widthOffset = { x: 0, y: 24 };
  const heightOffset = { x: -24, y: 0 };
  const lengthOffset = { x: -8, y: -22 };

  const widthStart = plus(pFrontBottomLeft, widthOffset);
  const widthEnd = plus(pFrontBottomRight, widthOffset);
  const heightStart = plus(pFrontBottomLeft, heightOffset);
  const heightEnd = plus(pFrontTopLeft, heightOffset);
  const lengthStart = plus(pFrontTopLeft, lengthOffset);
  const lengthEnd = plus(pBackTopLeft, lengthOffset);

  const endView = {
    box: {
      x: viewportWidth - margins.right - endViewWidth,
      y: margins.top,
      width: endViewWidth,
      height: viewportHeight - margins.top - margins.bottom
    }
  };

  const sectionScale = Math.min(
    (endView.box.width - 42) / widthA,
    (endView.box.height - 64) / heightB
  );

  const sectionWidth = widthA * sectionScale;
  const sectionHeight = heightB * sectionScale;

  const sectionX = endView.box.x + (endView.box.width - sectionWidth) / 2;
  const sectionY = endView.box.y + (endView.box.height - sectionHeight) / 2;

  return {
    widthA,
    heightB,
    lengthL,
    scale,
    projectedBoundingWidth,
    projectedBoundingHeight,
    vectors: {
      width: scalePoint(widthVector, scale),
      height: scalePoint(heightVector, scale),
      length: scalePoint(lengthVector, scale)
    },
    paths: {
      top: pathFrom([pFrontTopLeft, pFrontTopRight, pBackTopRight, pBackTopLeft]),
      left: pathFrom([pFrontBottomLeft, pFrontTopLeft, pBackTopLeft, pBackBottomLeft]),
      right: pathFrom([pFrontBottomRight, pFrontTopRight, pBackTopRight, pBackBottomRight])
    },
    points: {
      frontBottomLeft: pFrontBottomLeft,
      frontBottomRight: pFrontBottomRight,
      frontTopLeft: pFrontTopLeft,
      frontTopRight: pFrontTopRight,
      backBottomLeft: pBackBottomLeft,
      backBottomRight: pBackBottomRight,
      backTopLeft: pBackTopLeft,
      backTopRight: pBackTopRight
    },
    dimensions: {
      widthA: {
        start: widthStart,
        end: widthEnd,
        extensionStart: pFrontBottomLeft,
        extensionEnd: pFrontBottomRight,
        label: {
          x: (widthStart.x + widthEnd.x) / 2,
          y: widthStart.y + 18
        }
      },
      heightB: {
        start: heightStart,
        end: heightEnd,
        extensionStart: pFrontBottomLeft,
        extensionEnd: pFrontTopLeft,
        label: {
          x: heightStart.x - 14,
          y: (heightStart.y + heightEnd.y) / 2 + 5
        }
      },
      lengthL: {
        start: lengthStart,
        end: lengthEnd,
        extensionStart: pFrontTopLeft,
        extensionEnd: pBackTopLeft,
        label: {
          x: (lengthStart.x + lengthEnd.x) / 2,
          y: Math.min(lengthStart.y, lengthEnd.y) - 8
        }
      }
    },
    endView: {
      box: endView.box,
      title: {
        x: endView.box.x + 12,
        y: endView.box.y + 20
      },
      section: {
        x: sectionX,
        y: sectionY,
        width: sectionWidth,
        height: sectionHeight
      },
      widthLine: {
        start: {
          x: sectionX,
          y: sectionY + sectionHeight + 16
        },
        end: {
          x: sectionX + sectionWidth,
          y: sectionY + sectionHeight + 16
        },
        label: {
          x: sectionX + sectionWidth / 2,
          y: sectionY + sectionHeight + 34
        }
      },
      heightLine: {
        start: {
          x: sectionX - 14,
          y: sectionY
        },
        end: {
          x: sectionX - 14,
          y: sectionY + sectionHeight
        },
        label: {
          x: sectionX - 22,
          y: sectionY + sectionHeight / 2 + 4
        }
      }
    },
    renderedSectionRatio: sectionHeight / sectionWidth
  };
}
