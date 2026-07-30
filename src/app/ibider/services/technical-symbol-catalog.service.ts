import { Injectable } from '@angular/core';

export interface TechnicalSymbol {
  id: string;
  componentType: string;
  name: string;
  view: 'plan';
  standard: string;
  dataUrl: string;
}

type SymbolShape = 'duct' | 'transition' | 'elbow' | 'tee' | 'diffuser' | 'grille' | 'box' | 'fan' | 'thermostat' | 'pipe' | 'damper' | 'control' | 'note';

const DEFINITIONS: Record<string, [string, SymbolShape]> = {
  ductwork: ['Ducto rectangular', 'duct'], flex_duct: ['Ducto flexible', 'pipe'],
  transition: ['Transición', 'transition'], size_change: ['Cambio de sección', 'transition'], reducer: ['Reductor', 'transition'],
  elbow: ['Codo', 'elbow'], tee: ['Tee', 'tee'], tap: ['Derivación / tap', 'tee'],
  supply_diffuser: ['Difusor de suministro', 'diffuser'], return_grille: ['Rejilla de retorno', 'grille'],
  transfer_grille: ['Rejilla de transferencia', 'grille'], vav: ['Caja VAV', 'box'], vsv: ['Caja VSV', 'box'],
  piu: ['Unidad PIU', 'box'], fcu: ['Fan coil', 'box'], package_unit: ['Unidad paquete / RTU', 'box'],
  exhaust_fan: ['Extractor', 'fan'], thermostat: ['Termostato', 'thermostat'],
  chilled_water_piping: ['Tubería CHW', 'pipe'], refrigerant_piping: ['Tubería refrigerante', 'pipe'],
  condensate_piping: ['Drenaje de condensado', 'pipe'], damper: ['Compuerta', 'damper'],
  control_device: ['Dispositivo de control', 'control'], note: ['Nota de plano', 'note'], other: ['Componente HVAC', 'control'],
};

@Injectable({ providedIn: 'root' })
export class TechnicalSymbolCatalogService {
  private readonly catalog = new Map(Object.entries(DEFINITIONS).map(([type, [name, shape]]) => {
    const symbol: TechnicalSymbol = {
      id: `hvac-plan-${type}`, componentType: type, name, view: 'plan',
      standard: 'iBider HVAC plan-symbol catalog v1', dataUrl: this.svgDataUrl(name, shape),
    };
    return [type, symbol];
  }));

  find(componentType: string): TechnicalSymbol {
    return this.catalog.get(componentType) ?? this.catalog.get('other')!;
  }

  all(): TechnicalSymbol[] { return [...this.catalog.values()]; }

  private svgDataUrl(label: string, shape: SymbolShape): string {
    const shapes: Record<SymbolShape, string> = {
      duct: '<rect x="24" y="52" width="152" height="56"/><path d="M24 80h152M45 68L27 80l18 12m110-24 18 12-18 12"/>',
      transition: '<path d="M25 50h48l54 20h48v40h-48L73 90H25zM73 50v40m54-20v40"/>',
      elbow: '<path d="M28 112V72c0-28 18-44 46-44h48v42H82c-8 0-12 4-12 12v30zM28 88h42M98 28v42"/>',
      tee: '<path d="M22 54h156v52H22zM76 106h48v35H76zM50 70 30 80l20 10m100-20 20 10-20 10m-60 32 10 15 10-15"/>',
      diffuser: '<rect x="43" y="30" width="114" height="100"/><path d="m43 30 114 100m0-100L43 130m22-80h70v60H65z"/>',
      grille: '<rect x="35" y="38" width="130" height="84"/><path d="M52 38v84m18-84v84m18-84v84m18-84v84m18-84v84m18-84v84"/>',
      box: '<rect x="35" y="38" width="130" height="84" rx="4"/><path d="M15 80h20m130 0h20M56 58h88v44H56z"/><text x="100" y="87" text-anchor="middle" font-size="18">HVAC</text>',
      fan: '<circle cx="100" cy="80" r="48"/><circle cx="100" cy="80" r="7"/><path d="M100 73c-13-33 12-38 27-23 10 11-4 26-27 23m7 7c33-13 38 12 23 27-11 10-26-4-23-27m-7 7c13 33-12 38-27 23-10-11 4-26 27-23m-7-7c-33 13-38-12-23-27 11-10 26 4 23 27"/>',
      thermostat: '<circle cx="100" cy="80" r="42"/><text x="100" y="91" text-anchor="middle" font-size="32">T</text>',
      pipe: '<path d="M18 68h164M18 92h164M45 58 25 80l20 22m110-44 20 22-20 22"/>',
      damper: '<path d="M20 65h160M20 95h160M76 48l48 64m0-64-48 64"/>',
      control: '<rect x="48" y="34" width="104" height="92" rx="8"/><circle cx="100" cy="80" r="25"/><path d="M100 55v50M75 80h50"/>',
      note: '<path d="M55 25h70l25 25v85H55zM125 25v25h25M72 72h60M72 92h60M72 112h42"/>',
    };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 180"><rect width="200" height="180" fill="#f8fafc"/><g fill="none" stroke="#0f172a" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${shapes[shape]}</g><text x="100" y="166" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" fill="#334155">${label}</text></svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }
}
