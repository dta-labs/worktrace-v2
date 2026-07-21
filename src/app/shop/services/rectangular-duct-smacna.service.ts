import { Injectable } from '@angular/core';
import { SmacnaCheckInput, SmacnaCheckResult } from '../models/smacna.models';

@Injectable({ providedIn: 'root' })
export class RectangularDuctSmacnaService {
  checkRectangularDuct(input: SmacnaCheckInput): SmacnaCheckResult {
    const missingFields: SmacnaCheckResult['missingFields'] = [];

    if (input.width <= 0) missingFields.push('width');
    if (input.height <= 0) missingFields.push('height');
    if (input.length <= 0) missingFields.push('length');
    if (!input.gauge?.trim()) missingFields.push('gauge');
    if (!input.material?.trim()) missingFields.push('material');
    if (!input.constructionType?.trim()) missingFields.push('constructionType');
    if (!input.pressureClass) missingFields.push('pressureClass');
    if (!input.pressureMode) missingFields.push('pressureMode');
    if (!input.inletConnection) missingFields.push('inletConnection');
    if (!input.outletConnection) missingFields.push('outletConnection');
    if (!input.seamType?.trim()) missingFields.push('seamType');

    const hasMissingFields = missingFields.length > 0;

    const notes = hasMissingFields
      ? ['SMACNA check requires all required fields before review.']
      : ['SMACNA table lookup is not implemented yet. Manual review required before fabrication approval.'];

    return {
      status: hasMissingFields ? 'Unverified' : 'Needs Review',
      constructionClass: 'Pending Calculation',
      reinforcementClass: 'Pending Calculation',
      reinforcementRequired: null,
      missingFields,
      warnings: [
        {
          code: hasMissingFields ? 'SMACNA_MANUAL_REVIEW_REQUIRED' : 'SMACNA_TABLE_NOT_IMPLEMENTED',
          message: hasMissingFields
            ? 'Required inputs are missing. Manual review is required.'
            : 'SMACNA table lookup is not implemented yet. Manual review required before fabrication approval.'
        }
      ],
      errors: missingFields.map(field => ({
        code: 'SMACNA_MISSING_REQUIRED_INPUT',
        field,
        message: `Missing required input: ${field}`
      })),
      recommendation: {
        reinforcementRequired: null,
        type: 'Pending Calculation',
        size: 'Pending Calculation',
        spacing: 'Pending Calculation'
      },
      notes
    };
  }
}
