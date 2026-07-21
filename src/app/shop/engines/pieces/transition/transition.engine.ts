import { Injectable } from '@angular/core';
import { FabricationPiece } from '../../../models/shop.models';
import { PieceCalculationResult, PieceDrawingResult, PieceEngine, SmacnaValidationResult } from '../../../models/engine.models';
import { ConnectionEngineService } from '../../connection/connection-engine.service';
import { MaterialDensityService } from '../../../services/material-density.service';
import { inchesToFeet2, n, round1 } from '../../shared/shop-math';

@Injectable({ providedIn: 'root' })
export class TransitionEngine implements PieceEngine {
  constructor(private connectionEngine: ConnectionEngineService, private density: MaterialDensityService) {}

  readonly engineId = 'transition.rectangular.v1';
  readonly family = 'Transition';
  readonly variant = 'Rectangular Transition';

  canHandle(piece: FabricationPiece): boolean {
    return piece.builderKind === 'transition' || piece.fittingId === 'transition';
  }

  calculate(piece: FabricationPiece): PieceCalculationResult {
    const widthA = n(piece.dimensions, 'widthA');
    const heightA = n(piece.dimensions, 'heightA');
    const widthB = n(piece.dimensions, 'widthB');
    const heightB = n(piece.dimensions, 'heightB');
    const length = n(piece.dimensions, 'length');
    const offsetX = n(piece.dimensions, 'offsetX');
    const offsetY = n(piece.dimensions, 'offsetY');

    const material = (piece.material as string) || 'Galvanized';
    const gauge = String(piece.gauge || '26');
    const densityLbFt2 = this.density.getDensity(material, gauge);
    const validation = this.validateGeometry(piece);

    const topSlant = Math.sqrt(Math.pow(length, 2) + Math.pow((heightA - heightB) / 2 + offsetY, 2));
    const bottomSlant = Math.sqrt(Math.pow(length, 2) + Math.pow((heightA - heightB) / 2 - offsetY, 2));
    const leftSlant = Math.sqrt(Math.pow(length, 2) + Math.pow((widthA - widthB) / 2 + offsetX, 2));
    const rightSlant = Math.sqrt(Math.pow(length, 2) + Math.pow((widthA - widthB) / 2 - offsetX, 2));

    const topAreaIn2 = ((widthA + widthB) / 2) * topSlant;
    const bottomAreaIn2 = ((widthA + widthB) / 2) * bottomSlant;
    const leftAreaIn2 = ((heightA + heightB) / 2) * leftSlant;
    const rightAreaIn2 = ((heightA + heightB) / 2) * rightSlant;

    const developedAreaFt2 = inchesToFeet2(topAreaIn2 + bottomAreaIn2 + leftAreaIn2 + rightAreaIn2);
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
      // wasteFactor removed: sheet weight = developed area * material density
      smacna: validation,
      notes: [
        'Dedicated transition engine. Area is calculated as four trapezoid faces with independent top, bottom, left, and right slants.',
        `Offsets used: X=${offsetX}" / Y=${offsetY}".`,
        `Sheet weight: ${round1(sheetWeightLb)} lb. Connection weight: ${round1(connectionWeightLb)} lb.`,
        this.density.getNote(material, gauge),
        ...connection.notes
      ]
    };
  }

  draw(piece: FabricationPiece): PieceDrawingResult {
    const offsetX = n(piece.dimensions, 'offsetX');
    const offsetY = n(piece.dimensions, 'offsetY');
    const xShift = piece.horizontalDirection === 'Left' ? -offsetX * 3 : offsetX * 3;
    const yShift = piece.verticalDirection === 'Up' ? -offsetY * 4 : offsetY * 4;

    return {
      viewBox: '0 0 360 210',
      svgPath: `M35 70 H220 V155 H35 Z M${150 + xShift} ${90 + yShift} H315 V140 H${150 + xShift} Z M35 70 L${150 + xShift} ${90 + yShift} M220 70 L315 90 M35 155 L${150 + xShift} ${140 + yShift} M220 155 L315 140`,
      labels: [
        { x: 45, y: 58, text: `A1 ${n(piece.dimensions, 'widthA')}" / B1 ${n(piece.dimensions, 'heightA')}"` },
        { x: 165 + xShift, y: 82 + yShift, text: `A2 ${n(piece.dimensions, 'widthB')}" / B2 ${n(piece.dimensions, 'heightB')}"` },
        { x: 135, y: 190, text: `L ${n(piece.dimensions, 'length')}"` }
      ]
    };
  }

  private validateGeometry(piece: FabricationPiece): SmacnaValidationResult {
    const widthA = n(piece.dimensions, 'widthA');
    const heightA = n(piece.dimensions, 'heightA');
    const widthB = n(piece.dimensions, 'widthB');
    const heightB = n(piece.dimensions, 'heightB');
    const length = n(piece.dimensions, 'length');
    const offsetX = n(piece.dimensions, 'offsetX');
    const offsetY = n(piece.dimensions, 'offsetY');
    const maxX = Math.abs(widthA - widthB) / 2;
    const maxY = Math.abs(heightA - heightB) / 2;
    const errors: string[] = [];

    if (widthA <= 0 || heightA <= 0 || widthB <= 0 || heightB <= 0 || length <= 0) {
      errors.push('All transition dimensions must be greater than 0.');
    }

    if (offsetX < 0 || offsetY < 0) errors.push('Offset cannot be negative.');
    if (offsetX > maxX) errors.push(`Horizontal offset ${offsetX}" exceeds maximum ${round1(maxX)}".`);
    if (offsetY > maxY) errors.push(`Vertical offset ${offsetY}" exceeds maximum ${round1(maxY)}".`);

    if (errors.length) {
      return {
        status: 'nonCompliant',
        source: 'SMT_INTERNAL',
        message: errors.join(' '),
        ruleReference: 'SHOP transition geometry validation v1',
        selectedValue: `${piece.variant || 'Transition'} X=${offsetX}" Y=${offsetY}"`,
        requiredValue: `Max X=${round1(maxX)}" / Max Y=${round1(maxY)}"`,
        overrideRequired: true
      };
    }

    return {
      status: 'unverified',
      source: 'SMT_INTERNAL',
      message: 'Transition geometry passed internal offset validation. SMACNA construction table validation is pending.',
      ruleReference: 'SHOP transition geometry validation v1',
      selectedValue: `${piece.variant || 'Transition'} X=${offsetX}" Y=${offsetY}"`,
      requiredValue: `Max X=${round1(maxX)}" / Max Y=${round1(maxY)}"`,
      overrideRequired: false
    };
  }
}
