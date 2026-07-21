export interface SmacnaConfig {
  // Map gauge name -> thickness in millimeters. Intentionally empty by default
  // so gauge lookups are configurable by the caller (do not hardcode gauges).
  gaugeToThicknessMm: Record<string, number>;

  // Material physical properties and cost settings
  materialDensityKgPerM3: number; // e.g. 7850 for steel
  materialCostPerKg: number; // currency per kg

  // Labor settings
  laborHoursPerM2: number; // hours per square meter
  laborRatePerHour: number; // currency per hour

  // Connection weight multiplier as a fraction of sheet weight (configurable)
  connectionWeightFactor: number;

  // Whether to include end plates by default for rectangular ducts
  includeEndPlatesByDefault?: boolean;
}

export interface RectangularDuctInput {
  widthMm: number; // internal width
  heightMm: number; // internal height
  lengthMm: number; // length of duct

  // Gauge string (looked up in SmacnaConfig.gaugeToThicknessMm). If the gauge
  // key is not present in config, caller must provide `thicknessMm`.
  gauge?: string;

  // Optional direct thickness override in millimeters. Used if gauge is
  // missing from config or caller prefers explicit thickness.
  thicknessMm?: number;

  // Optional: whether to include end plates for this calculation
  includeEndPlates?: boolean;
}

export interface SmacnaResult {
  developedAreaM2: number;
  sheetWeightKg: number;
  connectionWeightKg: number;
  totalWeightKg: number;
  materialCost: number;
  laborHours: number;
  laborCost: number;
}

// Generic interface that future fitting engines should implement
export interface FittingEngine<TInput = any> {
  calculate(input: TInput, config: SmacnaConfig): SmacnaResult;
}
