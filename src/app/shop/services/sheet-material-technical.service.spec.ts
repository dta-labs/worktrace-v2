import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { MaterialThicknessRate, ShopMaterialCatalogItem } from '../models/pricing-catalog.models';
import { SheetMaterialTechnicalService } from './sheet-material-technical.service';

const service = new SheetMaterialTechnicalService();

function material(id: string): ShopMaterialCatalogItem {
  const defaults = service.defaultsFor(id);
  return {
    id,
    code: id,
    name: id.replace(/_/g, ' '),
    category: id === 'duct_board' ? 'board' : 'metal',
    active: true,
    pricingBasis: id === 'duct_board' ? 'cost_per_sheet' : 'cost_per_lb',
    currency: 'USD',
    gaugeStandard: defaults?.gaugeStandard,
    densityLbPerCubicInch: defaults?.densityLbPerCubicInch
  };
}

function rate(materialId: string, gaugeLabel: string, thicknessInches: number | null = null): MaterialThicknessRate {
  return {
    id: `${materialId}_${gaugeLabel}`,
    materialId,
    materialCode: materialId,
    gaugeLabel,
    thicknessInches,
    wastePercent: 0,
    pricingReady: false,
    active: true
  };
}

describe('SheetMaterialTechnicalService', () => {
  it('preserves the configured Galvanized 26ga weight', () => {
    const result = service.resolve(rate('galvanized_steel', '26 ga'), material('galvanized_steel'));
    assert.equal(result.thicknessInches, 0.0217);
    assert.equal(result.weightLbPerSqFt, 1);
    assert.equal(result.weightSource, 'configured_override');
  });

  it('uses the Black Iron table for 10ga', () => {
    const result = service.resolve(rate('black_iron', '10 ga'), material('black_iron'));
    assert.equal(result.thicknessInches, 0.1345);
    assert.equal(result.weightLbPerSqFt, 5.481);
  });

  it('uses the Stainless Steel table instead of galvanized values', () => {
    const result = service.resolve(rate('stainless_steel', '26 ga'), material('stainless_steel'));
    assert.equal(result.thicknessInches, 0.01875);
    assert.equal(result.weightLbPerSqFt, 0.78);
  });

  it('calculates Aluminum weight from direct thickness', () => {
    const result = service.resolve(rate('aluminum', '0.032"', 0.032), material('aluminum'));
    assert.equal(result.thicknessInches, 0.032);
    assert.equal(result.weightLbPerSqFt, 0.449);
  });

  it('does not apply metal density to Duct Board', () => {
    const result = service.resolve(rate('duct_board', '1"', 1), material('duct_board'));
    assert.equal(result.weightLbPerSqFt, null);
    assert.match(result.error || '', /Product weight is missing/);
  });

  it('preserves an administrative override', () => {
    const overridden = {
      ...rate('stainless_steel', '26 ga'),
      thicknessInches: 0.02,
      weightLbPerSqFt: 0.9,
      technicalOverrideEnabled: true,
      technicalOverrideReason: 'Verified supplier specification'
    };
    const result = service.resolve(overridden, material('stainless_steel'));
    assert.equal(result.thicknessInches, 0.02);
    assert.equal(result.weightLbPerSqFt, 0.9);
    assert.equal(result.thicknessSource, 'configured_override');
    assert.equal(result.weightSource, 'configured_override');
  });
});
