import { Injectable } from '@angular/core';
import {
  SmacnaConfig,
  RectangularDuctInput,
  SmacnaResult,
  FittingEngine,
} from '../models/smacna/smacna.interfaces';

@Injectable({ providedIn: 'root' })
export class SmacnaCalculationService {
  // Default values for physical constants and rates. These are safe
  // defaults but still fully configurable via the `config` parameter in
  // calculation calls. Gauge-to-thickness mapping is intentionally left
  // empty to avoid hardcoding gauge multipliers.
  private readonly defaultConfig: Partial<SmacnaConfig> = {
    gaugeToThicknessMm: {},
    materialDensityKgPerM3: 7850, // steel (kg/m3)
    materialCostPerKg: 0, // currency per kg, caller should set
    laborHoursPerM2: 0.05, // example: 0.05 hours per m2 (configurable)
    laborRatePerHour: 0, // currency per hour, caller should set
    connectionWeightFactor: 0.05, // 5% of sheet weight as default connection allowance
    includeEndPlatesByDefault: false,
  };

  constructor() {}

  // Public dispatcher: allows selecting calculation type in future
  calculateRectangular(
    input: RectangularDuctInput,
    config: Partial<SmacnaConfig> = {}
  ): SmacnaResult {
    const cfg: SmacnaConfig = this.mergeConfig(config);

    const thicknessMm = this.resolveThicknessMm(input, cfg);

    const widthM = input.widthMm / 1000;
    const heightM = input.heightMm / 1000;
    const lengthM = input.lengthMm / 1000;

    // Perimeter (wrap-around) * length -> developed area for the side walls
    const perimeterM = 2 * (widthM + heightM);
    let developedAreaM2 = perimeterM * lengthM;

    const includeEnds =
      input.includeEndPlates ?? cfg.includeEndPlatesByDefault ?? false;
    if (includeEnds) {
      developedAreaM2 += 2 * widthM * heightM;
    }

    const thicknessM = thicknessMm / 1000;

    // Sheet weight = area (m2) * thickness (m) * density (kg/m3)
    const sheetWeightKg = developedAreaM2 * thicknessM * cfg.materialDensityKgPerM3;

    // Connection / fittings weight is configured as a fraction of sheet weight
    const connectionWeightKg = sheetWeightKg * cfg.connectionWeightFactor;

    const totalWeightKg = sheetWeightKg + connectionWeightKg;

    const materialCost = totalWeightKg * cfg.materialCostPerKg;

    const laborHours = developedAreaM2 * cfg.laborHoursPerM2;
    const laborCost = laborHours * cfg.laborRatePerHour;

    return {
      developedAreaM2: this.round(developedAreaM2, 6),
      sheetWeightKg: this.round(sheetWeightKg, 4),
      connectionWeightKg: this.round(connectionWeightKg, 4),
      totalWeightKg: this.round(totalWeightKg, 4),
      materialCost: this.round(materialCost, 4),
      laborHours: this.round(laborHours, 4),
      laborCost: this.round(laborCost, 4),
    };
  }

  // Allow future fitting engines to be registered/used; simple example
  // signature so other implementations can be swapped in.
  useFittingEngine<TInput>(engine: FittingEngine<TInput>, input: TInput, config: SmacnaConfig): SmacnaResult {
    return engine.calculate(input, config);
  }

  private mergeConfig(partial: Partial<SmacnaConfig>): SmacnaConfig {
    return {
      gaugeToThicknessMm: partial.gaugeToThicknessMm ?? this.defaultConfig.gaugeToThicknessMm ?? {},
      materialDensityKgPerM3:
        partial.materialDensityKgPerM3 ?? this.defaultConfig.materialDensityKgPerM3!,
      materialCostPerKg: partial.materialCostPerKg ?? this.defaultConfig.materialCostPerKg!,
      laborHoursPerM2: partial.laborHoursPerM2 ?? this.defaultConfig.laborHoursPerM2!,
      laborRatePerHour: partial.laborRatePerHour ?? this.defaultConfig.laborRatePerHour!,
      connectionWeightFactor:
        partial.connectionWeightFactor ?? this.defaultConfig.connectionWeightFactor!,
      includeEndPlatesByDefault:
        partial.includeEndPlatesByDefault ?? this.defaultConfig.includeEndPlatesByDefault,
    } as SmacnaConfig;
  }

  private resolveThicknessMm(input: RectangularDuctInput, cfg: SmacnaConfig): number {
    if (input.thicknessMm && input.thicknessMm > 0) {
      return input.thicknessMm;
    }

    if (input.gauge) {
      const thickness = cfg.gaugeToThicknessMm[input.gauge];
      if (thickness && thickness > 0) {
        return thickness;
      }
      throw new Error(
        `Gauge '${input.gauge}' not found in supplied SmacnaConfig.gaugeToThicknessMm and no thickness provided.`
      );
    }

    throw new Error('No thickness provided: supply `thicknessMm` or a `gauge` present in config.');
  }

  private round(value: number, decimals: number): number {
    const p = Math.pow(10, decimals);
    return Math.round(value * p) / p;
  }
}
