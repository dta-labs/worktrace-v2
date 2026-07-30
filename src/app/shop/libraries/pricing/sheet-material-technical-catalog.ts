import { GaugeStandard } from '../../models/pricing-catalog.models';

export interface MaterialGaugeStandard {
  materialCode: string;
  gaugeStandard: GaugeStandard;
  gaugeNumber: number;
  gaugeLabel: string;
  thicknessInches: number;
  standardWeightLbPerSqFt?: number;
}

export const STANDARD_MATERIAL_TECHNICAL_DEFAULTS: Record<string, {
  gaugeStandard: GaugeStandard;
  densityLbPerCubicInch?: number;
}> = {
  galvanized_steel: { gaugeStandard: 'GALVANIZED_SHEET_GAUGE', densityLbPerCubicInch: 0.283 },
  black_iron: { gaugeStandard: 'MANUFACTURERS_STANDARD_GAUGE', densityLbPerCubicInch: 0.283 },
  stainless_steel: { gaugeStandard: 'UNITED_STATES_STANDARD_GAUGE', densityLbPerCubicInch: 0.289 },
  aluminum: { gaugeStandard: 'DIRECT_THICKNESS', densityLbPerCubicInch: 0.0975 },
  duct_board: { gaugeStandard: 'DIRECT_THICKNESS' }
};

function rows(
  materialCode: string,
  gaugeStandard: GaugeStandard,
  values: Array<[number, number, number?]>
): MaterialGaugeStandard[] {
  return values.map(([gaugeNumber, thicknessInches, standardWeightLbPerSqFt]) => ({
    materialCode,
    gaugeStandard,
    gaugeNumber,
    gaugeLabel: `${gaugeNumber} ga`,
    thicknessInches,
    standardWeightLbPerSqFt
  }));
}

export const MATERIAL_GAUGE_STANDARDS: MaterialGaugeStandard[] = [
  ...rows('galvanized_steel', 'GALVANIZED_SHEET_GAUGE', [
    [30, 0.0157], [28, 0.0187], [26, 0.0217, 1], [24, 0.0276],
    [22, 0.0336], [20, 0.0396], [18, 0.0516], [16, 0.0635]
  ]),
  ...rows('stainless_steel', 'UNITED_STATES_STANDARD_GAUGE', [
    [26, 0.01875], [24, 0.025], [22, 0.03125], [20, 0.0375], [18, 0.05], [16, 0.0625]
  ]),
  ...rows('black_iron', 'MANUFACTURERS_STANDARD_GAUGE', [
    [20, 0.0359], [18, 0.0478], [16, 0.0598], [14, 0.0747], [12, 0.1046], [10, 0.1345]
  ])
];
