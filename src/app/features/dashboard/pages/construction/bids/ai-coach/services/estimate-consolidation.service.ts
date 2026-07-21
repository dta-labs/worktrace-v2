import { Injectable } from '@angular/core';
import { AiComponentItem, AiEstimate, ProjectSheetInfo } from '../models/estimator.types';

export type AggregationStrategy = 'average' | 'conservative';

@Injectable({ providedIn: 'root' })
export class EstimateConsolidationService {
  consolidateProject(readings: AiEstimate[], sheets: ProjectSheetInfo[], strategy: AggregationStrategy): AiEstimate {
    const base = this.consolidateValues(readings, sheets, strategy);
    const components = this.consolidateComponents(readings, strategy);
    const sum = (types: string[]) => components
      .filter((item) => types.includes(item.type))
      .reduce((total, item) => total + (+item.quantity || 0), 0);
    const weight = (types: string[]) => components
      .filter((item) => types.includes(item.type))
      .reduce((total, item) => total + (+item.weight_kg! || 0), 0);

    return {
      ...base,
      sheets,
      components,
      equipment: {
        package_units: sum(['package_unit']) || base.equipment?.['package_units'] || 0,
        piu_units: sum(['piu']) || base.equipment?.['piu_units'] || 0,
        vav_units: sum(['vav']) || base.equipment?.['vav_units'] || 0,
        fcu_units: sum(['fcu']) || base.equipment?.['fcu_units'] || 0,
        exhaust_fans: sum(['exhaust_fan']) || base.equipment?.['exhaust_fans'] || 0,
      },
      air_distribution: {
        supply_diffusers: sum(['supply_diffuser']) || base.air_distribution?.['supply_diffusers'] || 0,
        return_grilles: sum(['return_grille']) || base.air_distribution?.['return_grilles'] || 0,
        transfer_grilles: sum(['transfer_grille']) || base.air_distribution?.['transfer_grilles'] || 0,
      },
      ductwork_weight_kg: weight(['ductwork']) || base.ductwork_weight_kg,
      piping_weight_kg: weight(['chilled_water_piping', 'refrigerant_piping', 'condensate_piping']) || base.piping_weight_kg,
    };
  }

  private consolidateValues(readings: AiEstimate[], sheets: ProjectSheetInfo[], strategy: AggregationStrategy): AiEstimate {
    const number = (select: (item: AiEstimate) => number | undefined) => this.aggregateNumbers(readings.map(select), strategy);
    const bool = (select: (item: AiEstimate) => boolean | undefined) => readings.some((item) => select(item) === true);
    const confidence = (select: (item: AiEstimate) => number | undefined) => this.average(readings.map(select));
    const order = ['low', 'medium', 'high'] as const;
    const complexities = readings
      .map((item) => item.ductwork_complexity ?? 'medium')
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));

    const complexity = strategy === 'conservative'
      ? complexities.at(-1) ?? 'medium'
      : complexities[Math.floor(complexities.length / 2)] ?? 'medium';

    return {
      sheets,
      components: this.consolidateComponents(readings, strategy),
      tonnage_total: number((item) => item.tonnage_total),
      ductwork_weight_kg: number((item) => item.ductwork_weight_kg),
      piping_weight_kg: number((item) => item.piping_weight_kg),
      equipment: {
        package_units: number((i) => i.equipment?.['package_units']),
        piu_units: number((i) => i.equipment?.['piu_units']),
        vav_units: number((i) => i.equipment?.['vav_units']),
        fcu_units: number((i) => i.equipment?.['fcu_units']),
        exhaust_fans: number((i) => i.equipment?.['exhaust_fans']),
      },
      air_distribution: {
        supply_diffusers: number((i) => i.air_distribution?.['supply_diffusers']),
        return_grilles: number((i) => i.air_distribution?.['return_grilles']),
        transfer_grilles: number((i) => i.air_distribution?.['transfer_grilles']),
      },
      ductwork_complexity: complexity,
      ductwork_factors: {
        needs_spiral_duct: bool((i) => i.ductwork_factors?.['needs_spiral_duct']),
        needs_flex_duct: bool((i) => i.ductwork_factors?.['needs_flex_duct']),
        needs_liner: bool((i) => i.ductwork_factors?.['needs_liner']),
      },
      piping: {
        refrigeration_lines_needed: bool((i) => i.piping?.['refrigeration_lines_needed'] as boolean | undefined),
        condensate_piping_ft: number((i) => i.piping?.['condensate_piping_ft'] as number | undefined),
      },
      demo_hours_estimate: number((i) => i.demo_hours_estimate),
      installation_days_estimate: number((i) => i.installation_days_estimate),
      needs_high_lift: bool((i) => i.needs_high_lift),
      needs_test_balance: bool((i) => i.needs_test_balance),
      technical_notes: readings.map((i) => i.technical_notes).filter(Boolean).join(' | '),
      warnings: [...new Set(readings.flatMap((i) => i.warnings ?? []))],
      confidence: {
        tonnage_total: confidence((i) => i.confidence?.tonnage_total),
        equipment: {
          package_units: confidence((i) => i.confidence?.equipment?.['package_units']),
          piu_units: confidence((i) => i.confidence?.equipment?.['piu_units']),
          vav_units: confidence((i) => i.confidence?.equipment?.['vav_units']),
          fcu_units: confidence((i) => i.confidence?.equipment?.['fcu_units']),
          exhaust_fans: confidence((i) => i.confidence?.equipment?.['exhaust_fans']),
        },
        air_distribution: {
          supply_diffusers: confidence((i) => i.confidence?.air_distribution?.['supply_diffusers']),
          return_grilles: confidence((i) => i.confidence?.air_distribution?.['return_grilles']),
          transfer_grilles: confidence((i) => i.confidence?.air_distribution?.['transfer_grilles']),
        },
        ductwork_complexity: confidence((i) => i.confidence?.ductwork_complexity),
        demo_hours_estimate: confidence((i) => i.confidence?.demo_hours_estimate),
        installation_days_estimate: confidence((i) => i.confidence?.installation_days_estimate),
        needs_high_lift: confidence((i) => i.confidence?.needs_high_lift),
        needs_test_balance: confidence((i) => i.confidence?.needs_test_balance),
      },
    };
  }

  private consolidateComponents(readings: AiEstimate[], strategy: AggregationStrategy): AiComponentItem[] {
    const map = new Map<string, AiComponentItem>();
    for (const item of readings.flatMap((reading) => reading.components ?? [])) {
      const key = [
        item.type,
        item.tag || item.label || '',
        item.raw_annotation || item.description || '',
        item.system || '',
        item.plan_reference || '',
        item.occurrence_source || '',
      ]
        .map((v) => String(v).trim().toLowerCase())
        .join('|');

      const current = map.get(key);
      if (!current) {
        map.set(key, { ...item });
        continue;
      }

      current.quantity = strategy === 'conservative'
        ? Math.max(current.quantity || 0, item.quantity || 0)
        : Math.round(((current.quantity + item.quantity) / 2) * 10) / 10;
      current.confidence = this.average([current.confidence, item.confidence]);
      current.notes = [current.notes, item.notes].filter(Boolean).join(' | ');
    }

    const values = [...map.values()];
    const planKeys = new Set(
      values
        .filter((i) => i.occurrence_source === 'plan' && (i.tag || i.label))
        .map((i) => `${i.type}|${i.tag || i.label}`.toLowerCase())
    );

    return values
      .filter((i) => i.occurrence_source !== 'schedule' || !planKeys.has(`${i.type}|${i.tag || i.label}`.toLowerCase()))
      .sort((a, b) => a.type.localeCompare(b.type));
  }

  private aggregateNumbers(values: Array<number | undefined>, strategy: AggregationStrategy): number {
    const valid = values.filter((value): value is number => Number.isFinite(value));
    if (!valid.length) {
      return 0;
    }
    const result = strategy === 'conservative'
      ? Math.max(...valid)
      : valid.reduce((sum, value) => sum + value, 0) / valid.length;
    return Math.round(result * 10) / 10;
  }

  private average(values: Array<number | undefined>): number {
    const valid = values.filter((value): value is number => Number.isFinite(value));
    return valid.length
      ? Math.round((valid.reduce((sum, value) => sum + value, 0) / valid.length) * 100) / 100
      : 0;
  }
}
