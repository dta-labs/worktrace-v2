import { Injectable } from '@angular/core';
import { GAUGE_WEIGHT_TABLE } from '../engines/shared/gauge-weight.table';

@Injectable({ providedIn: 'root' })
export class MaterialDensityService {
  // densities[material][gauge] => lb/ft2
  private densities: Record<string, Record<string, number>> = {
    Galvanized: Object.fromEntries(Object.entries(GAUGE_WEIGHT_TABLE).map(([g, r]) => [g, r.lbFt2]))
  };

  constructor() {}

  getDensity(material = 'Galvanized', gauge = '26'): number {
    const m = this.densities[material] ?? this.densities['Galvanized'];
    return m?.[String(gauge)] ?? m?.['26'] ?? 1.0;
  }

  // Allow runtime override if needed by other services
  setDensity(material: string, gauge: string, lbFt2: number) {
    if (!this.densities[material]) this.densities[material] = {};
    this.densities[material][gauge] = lbFt2;
  }

  getNote(material = 'Galvanized', gauge = '26'): string {
    const rec = GAUGE_WEIGHT_TABLE[String(gauge)];
    return rec?.note ?? '';
  }

  getSource(gauge = '26') {
    const rec = GAUGE_WEIGHT_TABLE[String(gauge)];
    return rec?.source ?? 'PLACEHOLDER';
  }
}
