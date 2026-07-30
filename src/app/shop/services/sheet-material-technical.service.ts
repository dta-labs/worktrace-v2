import { Injectable } from '@angular/core';
import {
  GaugeStandard,
  MaterialThicknessRate,
  ShopMaterialCatalogItem,
  ThicknessSource,
  WeightSource
} from '../models/pricing-catalog.models';
import {
  MATERIAL_GAUGE_STANDARDS,
  STANDARD_MATERIAL_TECHNICAL_DEFAULTS
} from '../libraries/pricing/sheet-material-technical-catalog';

export interface TechnicalRateResolution {
  thicknessInches: number | null;
  weightLbPerSqFt: number | null;
  thicknessSource: ThicknessSource;
  weightSource: WeightSource;
  densitySnapshot: number | null;
  technicalStandardSnapshot: GaugeStandard;
  technicalCalculatedAt: string;
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class SheetMaterialTechnicalService {
  defaultsFor(materialCode: string): { gaugeStandard: GaugeStandard; densityLbPerCubicInch?: number } | undefined {
    return STANDARD_MATERIAL_TECHNICAL_DEFAULTS[this.normalizeCode(materialCode)];
  }

  calculateWeightLbPerSqFt(thicknessInches: number, densityLbPerCubicInch: number): number {
    const result = thicknessInches * densityLbPerCubicInch * 144;
    return Math.round((result + Number.EPSILON) * 1000) / 1000;
  }

  resolve(rate: MaterialThicknessRate, material: ShopMaterialCatalogItem): TechnicalRateResolution {
    const materialCode = this.normalizeCode(material.code || rate.materialCode || material.id);
    const defaults = this.defaultsFor(materialCode);
    const gaugeStandard = material.gaugeStandard || defaults?.gaugeStandard || 'CUSTOM';
    const density = this.positiveNumber(material.densityLbPerCubicInch) ?? this.positiveNumber(defaults?.densityLbPerCubicInch);
    const calculatedAt = new Date().toISOString();

    if (rate.technicalOverrideEnabled) {
      const thickness = this.positiveNumber(rate.thicknessInches);
      const weight = this.positiveNumber(rate.weightLbPerSqFt);
      return {
        thicknessInches: thickness,
        weightLbPerSqFt: weight,
        thicknessSource: 'configured_override',
        weightSource: 'configured_override',
        densitySnapshot: density,
        technicalStandardSnapshot: gaugeStandard,
        technicalCalculatedAt: calculatedAt,
        error: thickness == null
          ? `Standard thickness is missing for ${material.name} / ${rate.gaugeLabel || 'rate'}.`
          : weight == null
            ? (materialCode === 'duct_board'
              ? `Product weight is missing for Duct Board / ${thickness} inch.`
              : `Technical weight is missing for ${material.name} / ${rate.gaugeLabel || 'rate'}.`)
            : undefined
      };
    }

    if (materialCode === 'duct_board') {
      const thickness = this.positiveNumber(rate.thicknessInches);
      const weight = this.positiveNumber(rate.weightLbPerSqFt);
      return {
        thicknessInches: thickness,
        weightLbPerSqFt: weight,
        thicknessSource: 'direct_thickness',
        weightSource: weight == null ? 'product_spec' : (rate.weightSource === 'configured_override' ? 'configured_override' : 'product_spec'),
        densitySnapshot: null,
        technicalStandardSnapshot: 'DIRECT_THICKNESS',
        technicalCalculatedAt: calculatedAt,
        error: weight == null ? `Product weight is missing for Duct Board / ${thickness ?? ''} inch.` : undefined
      };
    }

    if (gaugeStandard === 'DIRECT_THICKNESS') {
      const thickness = this.positiveNumber(rate.thicknessInches);
      const weight = thickness != null && density != null ? this.calculateWeightLbPerSqFt(thickness, density) : null;
      return {
        thicknessInches: thickness,
        weightLbPerSqFt: weight,
        thicknessSource: 'direct_thickness',
        weightSource: 'density_calculation',
        densitySnapshot: density,
        technicalStandardSnapshot: gaugeStandard,
        technicalCalculatedAt: calculatedAt,
        error: density == null ? `Material density is missing for ${material.name}.` : undefined
      };
    }

    const gaugeNumber = this.gaugeNumber(rate);
    const standard = MATERIAL_GAUGE_STANDARDS.find(row =>
      row.materialCode === materialCode
      && row.gaugeStandard === gaugeStandard
      && row.gaugeNumber === gaugeNumber
    );
    if (!standard) {
      return {
        thicknessInches: null,
        weightLbPerSqFt: null,
        thicknessSource: 'standard_table',
        weightSource: 'density_calculation',
        densitySnapshot: density,
        technicalStandardSnapshot: gaugeStandard,
        technicalCalculatedAt: calculatedAt,
        error: `Standard thickness is missing for ${material.name} / ${rate.gaugeLabel || `${gaugeNumber ?? ''}ga`}.`
      };
    }

    const configuredWeight = this.positiveNumber(standard.standardWeightLbPerSqFt);
    const weight = configuredWeight ?? (density == null ? null : this.calculateWeightLbPerSqFt(standard.thicknessInches, density));
    return {
      thicknessInches: standard.thicknessInches,
      weightLbPerSqFt: weight,
      thicknessSource: 'standard_table',
      weightSource: configuredWeight != null ? 'configured_override' : 'density_calculation',
      densitySnapshot: density,
      technicalStandardSnapshot: gaugeStandard,
      technicalCalculatedAt: calculatedAt,
      error: weight == null ? `Material density is missing for ${material.name}.` : undefined
    };
  }

  private gaugeNumber(rate: MaterialThicknessRate): number | null {
    const explicit = this.positiveNumber(rate.gaugeNumber);
    if (explicit != null) return explicit;
    const match = String(rate.gaugeLabel || '').match(/(\d+(?:\.\d+)?)/);
    return match ? Number(match[1]) : null;
  }

  private normalizeCode(value: string): string {
    return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  }

  private positiveNumber(value: unknown): number | null {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }
}
