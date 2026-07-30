import { MaterialThicknessRate, ShopMaterialCatalogItem } from '../../models/pricing-catalog.models';

const EFFECTIVE_DATE = '2026-07-22';
const EMPTY_COSTS = {
  costPerLb: null,
  costPerSqFt: null,
  costPerSheet: null,
  sheetWidthInches: null,
  sheetLengthInches: null,
  weightLbPerSqFt: null,
  wastePercent: 0,
  pricingReady: false,
  active: true,
  effectiveDate: EFFECTIVE_DATE
} as const;

export const STARTER_SHOP_MATERIALS: ShopMaterialCatalogItem[] = [
  { id: 'galvanized_steel', code: 'galvanized_steel', name: 'Galvanized Steel', category: 'metal', pricingBasis: 'cost_per_lb', currency: 'USD', active: true, effectiveDate: EFFECTIVE_DATE, gaugeStandard: 'GALVANIZED_SHEET_GAUGE', densityLbPerCubicInch: 0.283 },
  { id: 'stainless_steel', code: 'stainless_steel', name: 'Stainless Steel', category: 'metal', pricingBasis: 'cost_per_lb', currency: 'USD', active: true, effectiveDate: EFFECTIVE_DATE, gaugeStandard: 'UNITED_STATES_STANDARD_GAUGE', densityLbPerCubicInch: 0.289 },
  { id: 'aluminum', code: 'aluminum', name: 'Aluminum', category: 'metal', pricingBasis: 'cost_per_lb', currency: 'USD', active: true, effectiveDate: EFFECTIVE_DATE, gaugeStandard: 'DIRECT_THICKNESS', densityLbPerCubicInch: 0.0975 },
  { id: 'black_iron', code: 'black_iron', name: 'Black Iron', category: 'metal', pricingBasis: 'cost_per_lb', currency: 'USD', active: true, effectiveDate: EFFECTIVE_DATE, gaugeStandard: 'MANUFACTURERS_STANDARD_GAUGE', densityLbPerCubicInch: 0.283 },
  { id: 'duct_board', code: 'duct_board', name: 'Duct Board', category: 'board', pricingBasis: 'cost_per_sheet', currency: 'USD', active: true, effectiveDate: EFFECTIVE_DATE, gaugeStandard: 'DIRECT_THICKNESS' }
];

function gaugeRate(materialId: string, gaugeNumber: number): MaterialThicknessRate {
  return {
    ...EMPTY_COSTS,
    id: `${materialId}_${gaugeNumber}ga`,
    materialId,
    materialCode: materialId,
    gaugeLabel: `${gaugeNumber} ga`,
    gaugeNumber,
    thicknessInches: null,
    thicknessSource: 'standard_table',
    weightSource: materialId === 'galvanized_steel' && gaugeNumber === 26 ? 'configured_override' : 'density_calculation',
    pricingBasis: 'cost_per_lb'
  };
}

function thicknessRate(materialId: 'aluminum' | 'duct_board', thicknessInches: number): MaterialThicknessRate {
  const suffix = String(thicknessInches).replace('.', '_');
  return {
    ...EMPTY_COSTS,
    id: `${materialId}_${suffix}`,
    materialId,
    materialCode: materialId,
    gaugeLabel: null,
    gaugeNumber: null,
    thicknessInches,
    thicknessSource: 'direct_thickness',
    weightSource: materialId === 'duct_board' ? 'product_spec' : 'density_calculation',
    pricingBasis: materialId === 'duct_board' ? 'cost_per_sheet' : 'cost_per_lb'
  };
}

export const STARTER_SHOP_MATERIAL_RATES: MaterialThicknessRate[] = [
  ...[30, 28, 26, 24, 22, 20, 18, 16].map(gauge => gaugeRate('galvanized_steel', gauge)),
  ...[26, 24, 22, 20, 18, 16].map(gauge => gaugeRate('stainless_steel', gauge)),
  ...[0.025, 0.032, 0.04, 0.05, 0.063].map(thickness => thicknessRate('aluminum', thickness)),
  ...[20, 18, 16, 14, 12, 10].map(gauge => gaugeRate('black_iron', gauge)),
  ...[1, 1.5, 2].map(thickness => thicknessRate('duct_board', thickness))
].map(rate => rate.id === 'galvanized_steel_26ga' ? { ...rate, weightLbPerSqFt: 1 } : rate);
