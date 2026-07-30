import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildRectangularDuctGeometry } from './rectangular-duct-geometry';

function ratioClose(actual: number, expected: number, tolerance = 0.03): boolean {
  const delta = Math.abs(actual - expected);
  return delta <= tolerance;
}

describe('buildRectangularDuctGeometry', () => {
  it('keeps front section ratio for A=30, B=82 in end view', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: 30,
      heightB: 82,
      lengthL: 59,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const sectionRatio = geometry.endView.section.height / geometry.endView.section.width;
    assert.equal(ratioClose(sectionRatio, 82 / 30, 0.0001), true);
  });

  it('flips proportion when width is larger than height', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: 82,
      heightB: 30,
      lengthL: 59,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const sectionRatio = geometry.endView.section.height / geometry.endView.section.width;
    assert.equal(sectionRatio < 1, true);
    assert.equal(ratioClose(sectionRatio, 30 / 82, 0.0001), true);
  });

  it('renders a square section when A equals B', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: 30,
      heightB: 30,
      lengthL: 59,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const sectionRatio = geometry.endView.section.height / geometry.endView.section.width;
    assert.equal(ratioClose(sectionRatio, 1, 0.0001), true);
  });

  it('shows larger projected depth vector for longer ducts with same A and B', () => {
    const shortGeometry = buildRectangularDuctGeometry({
      widthA: 30,
      heightB: 12,
      lengthL: 10,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const longGeometry = buildRectangularDuctGeometry({
      widthA: 30,
      heightB: 12,
      lengthL: 120,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const shortProjectedLength = Math.hypot(shortGeometry.vectors.length.x, shortGeometry.vectors.length.y);
    const longProjectedLength = Math.hypot(longGeometry.vectors.length.x, longGeometry.vectors.length.y);

    assert.equal(longProjectedLength > shortProjectedLength, true);
  });

  it('supports decimal dimensions and keeps ratio stability', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: 30.5,
      heightB: 82.25,
      lengthL: 59.75,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const sectionRatio = geometry.endView.section.height / geometry.endView.section.width;
    assert.equal(ratioClose(sectionRatio, 82.25 / 30.5, 0.0001), true);
  });

  it('sanitizes invalid values and still yields finite geometry', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: Number.NaN,
      heightB: -4,
      lengthL: Number.POSITIVE_INFINITY,
      viewportWidth: 520,
      viewportHeight: 340
    });

    assert.equal(Number.isFinite(geometry.scale), true);
    assert.equal(geometry.widthA > 0, true);
    assert.equal(geometry.heightB > 0, true);
    assert.equal(geometry.lengthL > 0, true);
  });

  it('keeps projected geometry inside viewport bounds', () => {
    const geometry = buildRectangularDuctGeometry({
      widthA: 200,
      heightB: 180,
      lengthL: 220,
      viewportWidth: 520,
      viewportHeight: 340
    });

    const points = Object.values(geometry.points);
    const minX = Math.min(...points.map(point => point.x));
    const maxX = Math.max(...points.map(point => point.x));
    const minY = Math.min(...points.map(point => point.y));
    const maxY = Math.max(...points.map(point => point.y));

    assert.equal(minX >= 0, true);
    assert.equal(maxX <= 520, true);
    assert.equal(minY >= 0, true);
    assert.equal(maxY <= 340, true);
  });
});
