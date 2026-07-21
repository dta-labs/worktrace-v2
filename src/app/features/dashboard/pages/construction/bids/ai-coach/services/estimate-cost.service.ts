import { Injectable } from '@angular/core';
import { AiComponentItem, AiEstimate, EstimateDivision, EstimateResult, ProjectParameters } from '../models/estimator.types';

@Injectable({ providedIn: 'root' })
export class EstimateCostService {
  calculate(ai: AiEstimate, project: ProjectParameters, readings: AiEstimate[], components: AiComponentItem[]): EstimateResult {
    const tons = ai.tonnage_total || 5;
    const equipment = ai.equipment || {};
    const air = ai.air_distribution || {};
    const factors = ai.ductwork_factors || {};
    const piping = ai.piping || {};

    const line = (description: string, quantity: number, unitCost: number) => ({
      description,
      quantity,
      unitCost,
      total: quantity * unitCost,
    });

    const installHours = Math.round(tons * 40);
    const demoHours = ai.demo_hours_estimate || Math.round(tons * 5);
    const days = ai.installation_days_estimate || 10;
    const hotel = Math.max(0, days - 2) * Math.ceil(project.crewSize / 2) * project.hotelRate;
    const meals = days * project.crewSize * project.mealRate;
    const gas = ((project.milesFromShop * 2) + days * 30) / project.mpg * project.gasPrice;

    const labor = [
      line('Install & Grill-Out Crew', installHours, 47),
      line('Demolition', demoHours, 47),
      line('Hotel / Per diem', 1, hotel + meals),
      line('Truck expense', 1, gas),
    ];

    const equipmentLines = [
      line('Package RTU', equipment['package_units'] || 0, 2500 * Math.max(1, tons / Math.max(1, equipment['package_units'] || 1))),
      line('PIU', equipment['piu_units'] || 0, 2800),
      line('VAV Box', equipment['vav_units'] || 0, 3200),
      line('FCU CHW', equipment['fcu_units'] || 0, 8500),
      line('Exhaust fan', equipment['exhaust_fans'] || 0, 1800),
    ].filter((item) => item.quantity);

    const complexity = ai.ductwork_complexity === 'high' ? 1.5 : ai.ductwork_complexity === 'low' ? 0.7 : 1;
    const diffuserCount = (+air['supply_diffusers']! || 0) + (+air['return_grilles']! || 0) + (+air['transfer_grilles']! || 0);

    const ductKg = ai.ductwork_weight_kg || components.filter((i) => i.type === 'ductwork').reduce((sum, i) => sum + (i.weight_kg || 0), 0);
    const pipeKg = ai.piping_weight_kg || components.filter((i) => i.type.includes('piping')).reduce((sum, i) => sum + (i.weight_kg || 0), 0);

    const materials = [
      ...(ductKg ? [line('Duct metal by weight (kg)', ductKg, 8.2)] : [line('Duct metal lot', 1, 2020 * complexity)]),
      line('Snaplock pipe & fittings', 1, 910 * complexity),
      ...(pipeKg ? [line('Pipe material by weight (kg)', pipeKg, 9.5)] : []),
      line('Grilles & diffusers', 1, 2300 * Math.max(1, diffuserCount / 20)),
      line('Controls & wiring', 1, 700),
      line('Insulation', 1, 535),
      line('Miscellaneous materials', 1, 1500),
      ...(factors['needs_flex_duct'] === false ? [] : [line('Flex duct', 1, 360)]),
      ...(piping['refrigeration_lines_needed'] === false ? [] : [line('Refrigeration lines', 1, 3000)]),
    ];

    const rentals = [line('Jack rental', 1, 800), ...(ai.needs_high_lift ? [line('High lift', 1, 1500)] : [])];
    const subcontractors = ai.needs_test_balance === false ? [] : [line('Independent Test & Balance', 1, 4500)];

    const divisions: EstimateDivision[] = [
      ['DIVISION 10 - LABOR', labor],
      ['DIVISION 30 - EQUIPMENT', equipmentLines],
      ['DIVISION 40 - MATERIALS', materials],
      ['DIVISION 50 - RENTALS', rentals],
      ['DIVISION 60 - SUBCONTRACTS', subcontractors],
    ].map(([name, lines]) => ({
      name: name as string,
      lines: lines as ReturnType<typeof line>[],
      total: (lines as ReturnType<typeof line>[]).reduce((sum, item) => sum + item.total, 0),
    }));

    const material = equipmentLines.concat(materials).reduce((sum, item) => sum + item.total, 0);
    const laborCost = labor.reduce((sum, item) => sum + item.total, 0);
    const rental = rentals.reduce((sum, item) => sum + item.total, 0);
    const subcontract = subcontractors.reduce((sum, item) => sum + item.total, 0);
    const tax = material * project.salesTaxRate / 100;
    const beforeIndirect = material + laborCost + rental + subcontract * 1.0909 + tax;
    const indirect = beforeIndirect * project.indirectRate / 100;
    const profit = (beforeIndirect + indirect) * project.profitRate / 100;

    return {
      project,
      takeoff: ai,
      aiReadings: readings,
      sheets: ai.sheets ?? [],
      components,
      divisions,
      totals: {
        material,
        labor: laborCost,
        rental,
        subcontract,
        tax,
        indirect,
        profit,
        grandTotal: beforeIndirect + indirect + profit,
      },
      technicalNotes: ai.technical_notes || '',
      warnings: ai.warnings || [],
    };
  }
}
