export type MaterialPricingBasis =
  | 'cost_per_lb'
  | 'cost_per_sq_ft'
  | 'cost_per_sheet'
  | 'manual';

export type InsulationPricingBasis =
  | 'cost_per_sq_ft'
  | 'cost_per_roll'
  | 'cost_per_board'
  | 'manual';

export type InsulationApplication = 'internal' | 'external' | 'board' | 'other';
export type InsulationAreaSource = 'calculated' | 'manual';
export type SyncRatePolicy = 'use_saved_order_rates' | 'refresh_with_current_catalog_rates';
export type ShopMaterialCategory = 'metal' | 'board' | 'other';
export type GaugeStandard =
  | 'GALVANIZED_SHEET_GAUGE'
  | 'MANUFACTURERS_STANDARD_GAUGE'
  | 'UNITED_STATES_STANDARD_GAUGE'
  | 'BROWN_AND_SHARPE'
  | 'DIRECT_THICKNESS'
  | 'CUSTOM';
export type ThicknessSource = 'standard_table' | 'direct_thickness' | 'configured_override' | 'manual';
export type WeightSource = 'standard_table' | 'density_calculation' | 'configured_override' | 'product_spec' | 'manual';

export interface ShopPricingAuditInfo {
  createdAt?: unknown;
  createdBy?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface ShopMaterialCatalogItem extends ShopPricingAuditInfo {
  id: string;
  code: string;
  name: string;
  category: ShopMaterialCategory;
  description?: string;
  active: boolean;
  pricingBasis: MaterialPricingBasis;
  currency: string;
  supplier?: string;
  effectiveDate?: string;
  expirationDate?: string;
  notes?: string;
  gaugeStandard?: GaugeStandard;
  densityLbPerCubicInch?: number | null;
}

export interface MaterialThicknessRate extends ShopPricingAuditInfo {
  id: string;
  materialId: string;
  materialCode?: string;
  gaugeLabel?: string | null;
  gaugeNumber?: number | null;
  thicknessInches?: number | null;
  thicknessMm?: number | null;
  weightLbPerSqFt?: number | null;
  pricingBasis?: MaterialPricingBasis;
  costPerLb?: number | null;
  costPerSqFt?: number | null;
  costPerSheet?: number | null;
  sheetWidthInches?: number | null;
  sheetLengthInches?: number | null;
  wastePercent: number;
  pricingReady: boolean;
  manualPricingConfirmed?: boolean;
  active: boolean;
  effectiveDate?: string;
  expirationDate?: string | null;
  supplier?: string;
  notes?: string;
  thicknessSource?: ThicknessSource;
  weightSource?: WeightSource;
  densitySnapshot?: number | null;
  technicalStandardSnapshot?: GaugeStandard | null;
  technicalCalculatedAt?: string | null;
  technicalOverrideEnabled?: boolean;
  technicalOverrideReason?: string | null;
  technicalOverrideBy?: string | null;
  technicalOverrideAt?: string | null;
}

export interface ShopInsulationProduct extends ShopPricingAuditInfo {
  id: string;
  code: string;
  name: string;
  insulationType: InsulationApplication | 'none';
  manufacturer?: string;
  description?: string;
  active: boolean;
  pricingBasis: InsulationPricingBasis;
  costRate?: number;
  thicknessInches?: number;
  rValue?: string;
  density?: number;
  facing?: string;
  widthInches?: number;
  rollLengthFeet?: number;
  wastePercent: number;
  laborMinutesPerSqFt: number;
  effectiveDate?: string;
  expirationDate?: string;
  notes?: string;
}

export interface InsulationRate extends ShopPricingAuditInfo {
  id: string;
  insulationProductId: string;
  thicknessInches?: number;
  costPerSqFt?: number;
  costPerRoll?: number;
  costPerBoard?: number;
  laborMinutesPerSqFt: number;
  wastePercent: number;
  active: boolean;
  effectiveDate?: string;
  expirationDate?: string;
}

export interface ShopPricingDefaults extends ShopPricingAuditInfo {
  defaultProfitMarginPercent: number;
  defaultTaxRatePercent: number;
  defaultTaxable: boolean;
  defaultMaterialId?: string;
  defaultGaugeLabel?: string;
  defaultBoardThicknessRateId?: string;
  defaultInsulationProductId?: string;
  defaultWastePercent: number;
  defaultShopLaborRate: number;
  laborCostSettings?: {
    baseLaborRatePerHour?: number | null;
    laborBurdenPercent: number;
    loadedLaborRatePerHour?: number | null;
    rateOrigin: 'legacy_default' | 'configured';
    rateMode?: 'BASE_WITH_BURDEN' | 'LOADED_RATE';
    effectiveDate?: string;
  };
  overheadSettings?: {
    allocationMethod: 'PER_DIRECT_LABOR_HOUR' | 'PERCENT_OF_DIRECT_LABOR_COST';
    ratePerLaborHour?: number | null;
    percentOfDirectLabor?: number | null;
    minimumPerOrder: number;
    effectiveDate?: string;
  };
  machineEnergySettings?: {
    electricityRatePerKwh?: number | null;
    effectiveDate?: string;
  };
  currency: string;
  connectionRates: {
    tdfPerLinearFt: number;
    tdcPerLinearFt: number;
    slipEach: number;
    driveEach: number;
  };
  reinforcementRates: {
    cornerEach: number;
    screwEach: number;
    cleatEach: number;
    tieRodEach: number;
    gClipEach: number;
  };
}

export interface ShopMachine extends ShopPricingAuditInfo {
  id: string;
  machineId: string;
  code: string;
  name: string;
  category: string;
  active: boolean;
  powerKw?: number | null;
  loadFactorPercent?: number | null;
  maintenanceCostPerHour?: number | null;
  depreciationCostPerHour?: number | null;
  consumablesCostPerHour?: number | null;
  manualHourlyRate?: number | null;
  calculatedEnergyCostPerHour?: number;
  calculatedMachineRatePerHour?: number;
  rateMode: 'AUTO_CALCULATED' | 'MANUAL_RATE';
  effectiveDate?: string;
  pricingReady: boolean;
}

export interface PricingIssue {
  code:
    | 'MATERIAL_RATE_MISSING'
    | 'MATERIAL_RATE_INACTIVE'
    | 'MATERIAL_RATE_INCOMPLETE'
    | 'MATERIAL_SELECTION_MISSING'
    | 'MATERIAL_BASIS_INCOMPLETE'
    | 'INSULATION_RATE_MISSING'
    | 'INSULATION_SELECTION_INCOMPLETE'
    | 'INVALID_WEIGHT_OR_AREA'
    | 'INVALID_QUANTITY'
    | 'INVALID_COST_RATE'
    | 'LABOR_TIME_MISSING'
    | 'LABOR_RATE_MISSING'
    | 'OVERHEAD_RATE_MISSING'
    | 'MACHINE_ROUTING_MISSING'
    | 'MACHINE_RATE_MISSING';
  pieceId?: string;
  pieceLabel?: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface PieceCostBreakdown {
  pieceId: string;
  pieceLabel: string;
  materialName: string;
  gaugeLabel?: string;
  materialRateId?: string;
  rateSource?: 'Current Catalog Rate' | 'Saved Order Rate';
  quantity: number;
  areaSqFt: number;
  weightLb: number;
  pricingBasis: MaterialPricingBasis;
  rate: number;
  wastePercent: number;
  metalCost: number;
  insulationType?: string;
  insulationThicknessInches?: number;
  insulationCost: number;
  insulationLaborCost: number;
  connectionsCost: number;
  reinforcementCost: number;
  total: number;
}

export interface FabricationCostBreakdown {
  metalMaterialCost: number;
  insulationMaterialCost: number;
  insulationLaborCost: number;
  connectionsCost: number;
  reinforcementCost: number;
  fabricationLaborCost: number;
  machineCost: number;
  packagingCost: number;
  directLaborHours: number;
  baseLaborRate: number;
  laborBurdenPercent: number;
  loadedLaborRate: number;
  overheadCost: number;
  totalMaterialCost: number;
  totalInternalCost: number;
  issues: PricingIssue[];
  pieceBreakdowns: PieceCostBreakdown[];
}

export interface ShopPricingCatalogBundle {
  materials: ShopMaterialCatalogItem[];
  materialRates: MaterialThicknessRate[];
  insulationProducts: ShopInsulationProduct[];
  insulationRates: InsulationRate[];
  machines: ShopMachine[];
  defaults: ShopPricingDefaults;
}
