import { ShopPricingCatalogService } from './shop-pricing-catalog.service';
import { ShopPricingCatalogBundle } from '../models/pricing-catalog.models';
import { DEFAULT_SHOP_PRICING_DEFAULTS } from '../libraries/pricing/default-shop-pricing-catalog';

describe('ShopPricingCatalogService material rate resolution', () => {
  const service = Object.create(ShopPricingCatalogService.prototype) as ShopPricingCatalogService;
  const catalog: ShopPricingCatalogBundle = {
    materials: [{ id: 'galvanized_steel', code: 'galvanized_steel', name: 'Galvanized Steel', category: 'metal', active: true, pricingBasis: 'cost_per_lb', currency: 'USD' }],
    materialRates: [{ id: 'galvanized_steel_26ga', materialId: 'galvanized_steel', materialCode: 'galvanized_steel', gaugeNumber: 26, gaugeLabel: '26 ga', thicknessInches: 0.0217, weightLbPerSqFt: 1, pricingBasis: 'cost_per_lb', costPerLb: 3, wastePercent: 12, pricingReady: true, active: true }],
    insulationProducts: [], insulationRates: [], machines: [], defaults: DEFAULT_SHOP_PRICING_DEFAULTS
  };

  for (const gauge of ['26', '26ga', '26 ga', '26 GA']) {
    it(`resolves legacy gauge ${gauge}`, () => {
      expect(service.resolveMaterialRateForPiece(catalog, { materialCode: 'Galvanized Steel', gauge })?.id).toBe('galvanized_steel_26ga');
    });
  }

  it('prefers an exact saved rate ID', () => {
    expect(service.resolveMaterialRateForPiece(catalog, { materialRateId: 'galvanized_steel_26ga', materialCode: 'wrong', gauge: '99' })?.id).toBe('galvanized_steel_26ga');
  });

  it('builds the same canonical key for legacy gauge labels', () => {
    expect(service.buildMaterialRateKey('Galvanized Steel', '26ga')).toBe('galvanized_steel|gauge:26');
    expect(service.buildMaterialRateKey('galvanized-steel', '26 ga')).toBe('galvanized_steel|gauge:26');
  });
});
