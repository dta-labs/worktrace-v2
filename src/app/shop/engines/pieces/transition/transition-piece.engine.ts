import { Injectable } from '@angular/core';
import { FabricationPiece, TransitionVariant } from '../../../models/shop.models';
import { PieceCalculationResult, PieceDrawingResult, PieceEngine } from '../../../models/engine.models';
import { MaterialDensityService } from '../../../services/material-density.service';
import { ConnectionEngineService } from '../../connection/connection-engine.service';
import { inchesToFeet2, n, round1 } from '../../shared/shop-math';

@Injectable({ providedIn: 'root' })
export class TransitionPieceEngine implements PieceEngine {
  constructor(private connectionEngine: ConnectionEngineService, private density: MaterialDensityService) {}

  readonly engineId = 'transition.rectangular.v1';
  readonly family = 'Transition';
  readonly variant = 'Rectangular';

  canHandle(piece: FabricationPiece): boolean {
    return piece.builderKind === 'transition' && piece.fittingId === 'transition';
  }

  calculate(piece: FabricationPiece): PieceCalculationResult {
    const widthA = n(piece.dimensions, 'widthA');
    const heightA = n(piece.dimensions, 'heightA');
    const widthB = n(piece.dimensions, 'widthB');
    const heightB = n(piece.dimensions, 'heightB');
    const length = n(piece.dimensions, 'length');
    const offsetX = n(piece.dimensions, 'offsetX') || 0;
    const offsetY = n(piece.dimensions, 'offsetY') || 0;

    const variant = (piece.variant as TransitionVariant) || 'Centered';

    const developedAreaIn2 = this.calculateDevelopedArea(
      widthA, heightA, widthB, heightB, length, offsetX, offsetY, variant
    );
    const developedAreaFt2 = inchesToFeet2(developedAreaIn2);

    const material = (piece.material as string) || 'Galvanized';
    const gauge = String(piece.gauge || '26');
    const densityLbFt2 = this.density.getDensity(material, gauge);
    const sheetWeightLb = developedAreaFt2 * densityLbFt2;

    const connection = this.connectionEngine.calculate(piece);
    const connectionWeightLb = connection.totalAddedWeightLb;
    const weightLb = sheetWeightLb + connectionWeightLb;

    return {
      areaFt2: round1(developedAreaFt2),
      developedAreaFt2: round1(developedAreaFt2),
      weightLb: round1(weightLb),
      materialLbFt2: densityLbFt2,
      sheetWeightLb: round1(sheetWeightLb),
      connectionWeightLb: round1(connectionWeightLb),
      reinforcementWeightLb: 0,
      connection,
      wasteFactor: 1,
      smacna: {
        status: 'unverified',
        source: this.density.getSource(gauge) === 'SMT_CALIBRATION' ? 'SMT_INTERNAL' : 'SHOP_PLACEHOLDER',
        message: 'Geometry and weight calculated. SMACNA construction validation is pending until the official table data is entered.',
        ruleReference: 'SMACNA 4th Edition table reference pending',
        selectedValue: `${piece.gauge}ga`,
        overrideRequired: false
      },
      notes: [
        `Transition (${variant}): ${widthA}×${heightA}" inlet to ${widthB}×${heightB}" outlet, L=${length}".`,
        `Developed area = ${round1(developedAreaFt2)} ft². Sheet weight: ${round1(sheetWeightLb)} lb. Connection weight: ${round1(connectionWeightLb)} lb.`,
        this.density.getNote(material, gauge),
        ...connection.notes
      ]
    };
  }

  draw(piece: FabricationPiece): PieceDrawingResult {
    // Drawing support can be added later; use existing generated-preview component for now
    return {
      viewBox: '0 0 620 420',
      labels: []
    };
  }

  /**
   * Calculate developed area for transition in square inches.
   * Handles all transition variants: Centered, Flat Top/Bottom, Flat Left/Right.
   */
  private calculateDevelopedArea(
    widthA: number, heightA: number, widthB: number, heightB: number,
    length: number, offsetX: number, offsetY: number, variant: TransitionVariant
  ): number {
    // Calculate slant lengths for diagonal faces
    const horizontalDiff = Math.abs(widthA - widthB) / 2 + Math.abs(offsetX);
    const verticalDiff = Math.abs(heightA - heightB) / 2 + Math.abs(offsetY);

    const topBottomSlant = Math.sqrt(length * length + horizontalDiff * horizontalDiff);
    const leftRightSlant = Math.sqrt(length * length + verticalDiff * verticalDiff);

    let topArea = 0, bottomArea = 0, leftArea = 0, rightArea = 0;

    switch (variant) {
      case 'Flat Top':
        // Top is flat rectangle, bottom is trapezoid
        topArea = Math.max(widthA, widthB) * length;
        bottomArea = ((widthA + widthB) / 2) * topBottomSlant;
        leftArea = ((heightA + heightB) / 2) * leftRightSlant;
        rightArea = ((heightA + heightB) / 2) * leftRightSlant;
        break;

      case 'Flat Bottom':
        // Bottom is flat rectangle, top is trapezoid
        topArea = ((widthA + widthB) / 2) * topBottomSlant;
        bottomArea = Math.max(widthA, widthB) * length;
        leftArea = ((heightA + heightB) / 2) * leftRightSlant;
        rightArea = ((heightA + heightB) / 2) * leftRightSlant;
        break;

      case 'Flat Left':
        // Left side is flat rectangle, right is trapezoid
        topArea = ((widthA + widthB) / 2) * topBottomSlant;
        bottomArea = ((widthA + widthB) / 2) * topBottomSlant;
        leftArea = Math.max(heightA, heightB) * length;
        rightArea = ((heightA + heightB) / 2) * leftRightSlant;
        break;

      case 'Flat Right':
        // Right side is flat rectangle, left is trapezoid
        topArea = ((widthA + widthB) / 2) * topBottomSlant;
        bottomArea = ((widthA + widthB) / 2) * topBottomSlant;
        leftArea = ((heightA + heightB) / 2) * leftRightSlant;
        rightArea = Math.max(heightA, heightB) * length;
        break;

      case 'Centered':
      default:
        // All four faces are trapezoids
        topArea = ((widthA + widthB) / 2) * topBottomSlant;
        bottomArea = ((widthA + widthB) / 2) * topBottomSlant;
        leftArea = ((heightA + heightB) / 2) * leftRightSlant;
        rightArea = ((heightA + heightB) / 2) * leftRightSlant;
        break;
    }

    return topArea + bottomArea + leftArea + rightArea;
  }
}
