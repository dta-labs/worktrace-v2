import { inject, Injectable } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, collection, collectionData, doc, docData, getDoc, getDocs, limit, query, serverTimestamp, setDoc, writeBatch } from '@angular/fire/firestore';
import { combineLatest, map, Observable } from 'rxjs';
import {
  InsulationRate,
  MaterialThicknessRate,
  ShopInsulationProduct,
  ShopMaterialCatalogItem,
  ShopMachine,
  ShopPricingCatalogBundle,
  ShopPricingDefaults
} from '../models/pricing-catalog.models';
import {
  DEFAULT_SHOP_INSULATION_PRODUCTS,
  DEFAULT_SHOP_INSULATION_RATES,
  DEFAULT_SHOP_PRICING_DEFAULTS
} from '../libraries/pricing/default-shop-pricing-catalog';
import { STARTER_SHOP_MATERIAL_RATES, STARTER_SHOP_MATERIALS } from '../libraries/pricing/starter-materials-catalog';
import { ShopPricingAdminService } from '../../core/services/shop-pricing-admin.service';

interface PricingHistoryEntry {
  id: string;
  catalogType: 'materialRate' | 'insulationRate' | 'laborRate' | 'overheadRate' | 'electricityRate' | 'machineRate';
  targetId: string;
  previousValue: Record<string, unknown>;
  nextValue: Record<string, unknown>;
  changedAt: unknown;
  changedBy?: string;
  effectiveDate?: string | null;
  reason?: string;
}

@Injectable({ providedIn: 'root' })
export class ShopPricingCatalogService {
  readonly defaultsPath = 'settings/shopPricingDefaults';
  readonly materialsPath = 'settings/shopPricing/shopMaterials';
  readonly materialRatesPath = 'settings/shopPricing/shopMaterialRates';
  private readonly fs = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly pricingAdmin = inject(ShopPricingAdminService);
  private seedPromise: Promise<void> | null = null;

  private materialsRef = collection(this.fs, 'settings', 'shopPricing', 'shopMaterials');
  private materialRatesRef = collection(this.fs, 'settings', 'shopPricing', 'shopMaterialRates');
  private insulationProductsRef = collection(this.fs, 'settings', 'shopPricing', 'shopInsulationProducts');
  private insulationRatesRef = collection(this.fs, 'settings', 'shopPricing', 'shopInsulationRates');
  private machinesRef = collection(this.fs, 'settings', 'shopPricing', 'shopMachines');
  private historyRef = collection(this.fs, 'settings', 'shopPricing', 'shopPricingHistory');
  private defaultsRef = doc(this.fs, 'settings', 'shopPricingDefaults');

  ensureSeedData(): Promise<void> {
    if (this.seedPromise) {
      return this.seedPromise;
    }

    this.seedPromise = this.ensureSeedDataInternal().finally(() => {
      this.seedPromise = null;
    });
    return this.seedPromise;
  }

  private async ensureSeedDataInternal(): Promise<void> {
    const materialCheck = await getDocs(query(this.materialsRef, limit(1)));
    if (!materialCheck.empty) {
      return;
    }

    if (!await this.pricingAdmin.isCurrentUserAdmin()) {
      return;
    }

    await this.loadStarterMaterialsCatalog();
  }

  async loadStarterMaterialsCatalogIfEmpty(): Promise<{ createdMaterials: number; createdRates: number; skipped: boolean }> {
    return this.loadStarterMaterialsCatalog();
  }

  async loadStarterMaterialsCatalog(): Promise<{ createdMaterials: number; createdRates: number; skipped: boolean }> {
    const existingMaterials = await getDocs(this.materialsRef);
    const existingRates = await getDocs(this.materialRatesRef);

    const existingMaterialIds = new Set(existingMaterials.docs.map(item => item.id));
    const existingRateIds = new Set(existingRates.docs.map(item => item.id));
    const batch = writeBatch(this.fs);
    const actor = this.currentActor();
    let createdMaterials = 0;
    let createdRates = 0;

    for (const material of STARTER_SHOP_MATERIALS) {
      if (existingMaterialIds.has(material.id)) {
        continue;
      }
      const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterials', material.id);
      batch.set(target, this.clean({
        ...material,
        createdAt: serverTimestamp(),
        createdBy: actor,
        updatedAt: serverTimestamp(),
        updatedBy: actor
      }) as Record<string, unknown>);
      createdMaterials += 1;
    }

    for (const rate of STARTER_SHOP_MATERIAL_RATES) {
      if (existingRateIds.has(rate.id)) {
        continue;
      }
      const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterialRates', rate.id);
      batch.set(target, this.clean({
        ...rate,
        createdAt: serverTimestamp(),
        createdBy: actor,
        updatedAt: serverTimestamp(),
        updatedBy: actor
      }) as Record<string, unknown>);
      createdRates += 1;
    }

    if (createdMaterials || createdRates) {
      await batch.commit();
    }
    return { createdMaterials, createdRates, skipped: createdMaterials === 0 && createdRates === 0 };
  }

  async loadStandardMaterialRates(materialId: string): Promise<{ createdRates: number; skipped: boolean; deactivatedRateIds: string[] }> {
    const starterRates = STARTER_SHOP_MATERIAL_RATES.filter(rate => rate.materialId === materialId);
    if (!starterRates.length) {
      return { createdRates: 0, skipped: true, deactivatedRateIds: [] };
    }

    const existingRates = await getDocs(this.materialRatesRef);
    const ratesForMaterial = existingRates.docs
      .map(item => this.normalizeMaterialRate({ id: item.id, ...item.data() }))
      .filter(rate => rate.materialId === materialId);
    const existingGaugeNumbers = new Set(ratesForMaterial
      .map(rate => this.materialRateGaugeNumber(rate))
      .filter((gauge): gauge is number => gauge != null));
    const missingRates = starterRates.filter(rate => {
      const gauge = this.materialRateGaugeNumber(rate);
      return gauge == null || !existingGaugeNumbers.has(gauge);
    });
    const invalidStainlessRates = materialId === 'stainless_steel'
      ? ratesForMaterial.filter(rate => this.isEmptyGaugeOrThickness(rate) && rate.active !== false)
      : [];

    const batch = writeBatch(this.fs);
    const actor = this.currentActor();
    for (const rate of invalidStainlessRates) {
      const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterialRates', rate.id);
      batch.set(target, this.clean({
        active: false,
        updatedAt: serverTimestamp(),
        updatedBy: actor
      }) as Record<string, unknown>, { merge: true });
    }
    for (const rate of missingRates) {
      const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterialRates', rate.id);
      batch.set(target, this.clean({
        ...rate,
        createdAt: serverTimestamp(),
        createdBy: actor,
        updatedAt: serverTimestamp(),
        updatedBy: actor
      }) as Record<string, unknown>);
    }
    if (missingRates.length || invalidStainlessRates.length) {
      await batch.commit();
    }
    return {
      createdRates: missingRates.length,
      skipped: missingRates.length === 0 && invalidStainlessRates.length === 0,
      deactivatedRateIds: invalidStainlessRates.map(rate => rate.id)
    };
  }

  watchMaterials$(): Observable<ShopMaterialCatalogItem[]> {
    return collectionData(this.materialsRef, { idField: 'id' }).pipe(
      map(rows => rows.map(row => this.normalizeMaterial(row as Record<string, unknown>)))
    );
  }

  watchMaterialRates$(): Observable<MaterialThicknessRate[]> {
    return collectionData(this.materialRatesRef, { idField: 'id' }).pipe(
      map(rows => rows.map(row => this.normalizeMaterialRate(row as Record<string, unknown>)))
    );
  }

  watchMaterialsCatalog$(): Observable<{ materials: ShopMaterialCatalogItem[]; materialRates: MaterialThicknessRate[] }> {
    return combineLatest([this.watchMaterials$(), this.watchMaterialRates$()]).pipe(
      map(([materials, materialRates]) => ({ materials, materialRates }))
    );
  }

  async loadMaterialsCatalog(): Promise<{ materials: ShopMaterialCatalogItem[]; materialRates: MaterialThicknessRate[] }> {
    const materials = await this.loadMaterials();
    const materialRates = await this.loadMaterialRates();
    return {
      materials,
      materialRates
    };
  }

  async loadMaterials(): Promise<ShopMaterialCatalogItem[]> {
    const snapshot = await getDocs(this.materialsRef);
    return snapshot.docs.map(item => this.normalizeMaterial({ id: item.id, ...item.data() }));
  }

  async loadMaterialRates(): Promise<MaterialThicknessRate[]> {
    const snapshot = await getDocs(this.materialRatesRef);
    return snapshot.docs.map(item => this.normalizeMaterialRate({ id: item.id, ...item.data() }));
  }

  watchInsulationProducts$(): Observable<ShopInsulationProduct[]> {
    return collectionData(this.insulationProductsRef, { idField: 'id' }).pipe(
      map(rows => (rows as ShopInsulationProduct[]).filter(item => item.active !== false))
    );
  }

  watchInsulationRates$(): Observable<InsulationRate[]> {
    return collectionData(this.insulationRatesRef, { idField: 'id' }).pipe(
      map(rows => (rows as InsulationRate[]).filter(item => item.active !== false))
    );
  }

  watchDefaults$(): Observable<ShopPricingDefaults> {
    return docData(this.defaultsRef).pipe(
      map(row => ({ ...DEFAULT_SHOP_PRICING_DEFAULTS, ...(row as Partial<ShopPricingDefaults> | undefined) }))
    ) as Observable<ShopPricingDefaults>;
  }

  watchCatalog$(): Observable<ShopPricingCatalogBundle> {
    return combineLatest([
      this.watchMaterials$(),
      this.watchMaterialRates$(),
      this.watchInsulationProducts$(),
      this.watchInsulationRates$(),
      this.watchMachines$(),
      this.watchDefaults$()
    ]).pipe(
      map(([materials, materialRates, insulationProducts, insulationRates, machines, defaults]) => ({
        materials,
        materialRates,
        insulationProducts: insulationProducts.length ? insulationProducts : DEFAULT_SHOP_INSULATION_PRODUCTS,
        insulationRates: insulationRates.length ? insulationRates : DEFAULT_SHOP_INSULATION_RATES,
        machines,
        defaults
      }))
    );
  }

  resolveMaterialById(catalog: ShopPricingCatalogBundle, materialId?: string): ShopMaterialCatalogItem | undefined {
    if (!materialId) return undefined;
    return catalog.materials.find(item => item.id === materialId);
  }

  normalizeMaterialKey(value: unknown): string {
    const text = String(value || '').toLowerCase().trim();
    if (!text) return '';

    if (['galvanized', 'galvanized steel', 'galvanized_steel', 'galvanized-steel'].includes(text)) return 'galvanized_steel';
    if (['stainless', 'stainless steel', 'stainless_steel', 'stainless-steel'].includes(text)) return 'stainless_steel';
    if (['aluminium', 'aluminum', 'aluminium sheet'].includes(text)) return 'aluminum';
    if (['black iron', 'black_iron', 'black-iron'].includes(text)) return 'black_iron';
    if (['duct board', 'ductboard', 'duct_board', 'duct-board'].includes(text)) return 'duct_board';

    return text.replace(/[\s-]+/g, '_');
  }

  normalizeGaugeNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = String(value ?? '').toLowerCase().match(/\d+(?:[.,]\d+)?/);
    if (!match) return null;
    const result = Number(match[0].replace(',', '.'));
    return Number.isFinite(result) ? result : null;
  }

  normalizeThickness(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 1_000_000) / 1_000_000;
    const cleaned = String(value ?? '').trim().replace(',', '.').replace(/[^0-9.]/g, '');
    if (!cleaned) return null;
    const result = Number(cleaned);
    return Number.isFinite(result) ? Math.round(result * 1_000_000) / 1_000_000 : null;
  }

  buildMaterialRateKey(materialCode: unknown, gauge: unknown, thickness?: unknown): string {
    const code = this.normalizeMaterialKey(materialCode);
    const gaugeNumber = this.normalizeGaugeNumber(gauge);
    if (gaugeNumber != null) return `${code}|gauge:${gaugeNumber}`;
    const normalizedThickness = this.normalizeThickness(thickness);
    return normalizedThickness != null ? `${code}|thickness:${normalizedThickness}` : code;
  }

  isBoardMaterial(material?: Pick<ShopMaterialCatalogItem, 'id' | 'code' | 'name' | 'category'>): boolean {
    if (!material) return false;
    const category = String(material.category || '').toLowerCase().trim();
    if (category === 'board') return true;

    const normalizedCode = this.normalizeMaterialKey(material.code);
    const normalizedId = this.normalizeMaterialKey(material.id);
    const normalizedName = this.normalizeMaterialKey(material.name);
    return normalizedCode === 'duct_board' || normalizedId === 'duct_board' || normalizedName === 'duct_board';
  }

  getActiveMaterialRatesForMaterial(catalog: ShopPricingCatalogBundle, materialId?: string): MaterialThicknessRate[] {
    if (!materialId) return [];
    return (catalog.materialRates || [])
      .map(rate => this.withComputedRateState(rate))
      .filter(rate => rate.active !== false && rate.materialId === materialId);
  }

  resolveMaterialRate(catalog: ShopPricingCatalogBundle, materialId: string, gaugeLabel?: string, asOfDate?: string): MaterialThicknessRate | undefined {
    const anchorDate = asOfDate || new Date().toISOString().slice(0, 10);
    const material = catalog.materials.find(item => item.id === materialId);
    const isBoard = this.isBoardMaterial(material);
    const gaugeNumber = this.normalizeGaugeNumber(gaugeLabel);
    const materialCode = this.normalizeMaterialKey(material?.code || material?.id || materialId);

    return catalog.materialRates
      .filter(rate => rate.materialId === materialId && rate.active !== false)
      .filter(rate => {
        if (gaugeNumber == null) return true;
        if (isBoard) {
          return true;
        }
        const rateCode = this.normalizeMaterialKey(rate.materialCode || rate.materialId);
        return rateCode === materialCode && this.normalizeGaugeNumber(rate.gaugeNumber ?? rate.gaugeLabel) === gaugeNumber;
      })
      .filter(rate => this.isRateEffective(rate.effectiveDate, rate.expirationDate, anchorDate))
      .sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || ''))[0];
  }

  resolveMaterialRateForPiece(catalog: ShopPricingCatalogBundle, input: {
    materialRateId?: string;
    materialId?: string;
    materialCode?: string;
    materialName?: string;
    gauge?: unknown;
    gaugeNumber?: unknown;
    thicknessInches?: unknown;
  }, asOfDate?: string): MaterialThicknessRate | undefined {
    const anchorDate = asOfDate || new Date().toISOString().slice(0, 10);
    const activeEffective = catalog.materialRates.filter(rate => rate.active !== false && this.isRateEffective(rate.effectiveDate, rate.expirationDate, anchorDate));
    if (input.materialRateId) {
      const exact = activeEffective.find(rate => rate.id === input.materialRateId);
      if (exact) return exact;
    }
    const code = this.normalizeMaterialKey(input.materialCode || input.materialId || input.materialName);
    const candidates = activeEffective.filter(rate => this.normalizeMaterialKey(rate.materialCode || rate.materialId) === code);
    const gauge = this.normalizeGaugeNumber(input.gaugeNumber ?? input.gauge);
    if (gauge != null) {
      const byGauge = candidates.find(rate => this.normalizeGaugeNumber(rate.gaugeNumber ?? rate.gaugeLabel) === gauge);
      if (byGauge) return byGauge;
    }
    const thickness = this.normalizeThickness(input.thicknessInches);
    if (thickness != null) {
      const byThickness = candidates.find(rate => this.normalizeThickness(rate.thicknessInches) === thickness);
      if (byThickness) return byThickness;
    }
    return activeEffective.find(rate => {
      const legacyMaterial = this.normalizeMaterialKey(rate.materialCode || rate.materialId) === code;
      const legacyGauge = gauge == null || this.normalizeGaugeNumber(rate.gaugeLabel) === gauge;
      return legacyMaterial && legacyGauge;
    });
  }

  resolveInsulationRate(catalog: ShopPricingCatalogBundle, insulationProductId: string, thicknessInches?: number, asOfDate?: string): InsulationRate | undefined {
    const anchorDate = asOfDate || new Date().toISOString().slice(0, 10);
    return catalog.insulationRates
      .filter(rate => rate.insulationProductId === insulationProductId)
      .filter(rate => thicknessInches == null || rate.thicknessInches == null || Number(rate.thicknessInches) === Number(thicknessInches))
      .filter(rate => this.isRateEffective(rate.effectiveDate, rate.expirationDate, anchorDate))
      .sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || ''))[0];
  }

  async saveDefaults(partial: Partial<ShopPricingDefaults>): Promise<void> {
    const previousSnapshot = await getDoc(this.defaultsRef);
    const previous = (previousSnapshot.data() || {}) as ShopPricingDefaults;
    await setDoc(this.defaultsRef, this.clean({
      ...partial,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentActor()
    }) as Record<string, unknown>, { merge: true });
    const tracked: Array<{ key: keyof ShopPricingDefaults; type: PricingHistoryEntry['catalogType'] }> = [
      { key: 'laborCostSettings', type: 'laborRate' },
      { key: 'overheadSettings', type: 'overheadRate' },
      { key: 'machineEnergySettings', type: 'electricityRate' }
    ];
    for (const item of tracked) {
      const nextValue = partial[item.key];
      if (nextValue == null || JSON.stringify(previous[item.key]) === JSON.stringify(nextValue)) continue;
      const nextRecord = nextValue as Record<string, unknown>;
      await this.writeRateHistory({
        id: `${item.type}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        catalogType: item.type,
        targetId: this.defaultsPath,
        previousValue: (previous[item.key] || {}) as Record<string, unknown>,
        nextValue: nextRecord,
        effectiveDate: (nextRecord['effectiveDate'] as string | undefined) || new Date().toISOString().slice(0, 10),
        reason: 'Labor & Machines configuration update'
      });
    }
  }

  async saveMaterial(item: ShopMaterialCatalogItem): Promise<void> {
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterials', item.id);
    await setDoc(target, this.clean({
      ...item,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentActor()
    }) as Record<string, unknown>, { merge: true });
  }

  async saveMaterialRate(item: MaterialThicknessRate): Promise<void> {
    if (item.technicalOverrideEnabled && !String(item.technicalOverrideReason || '').trim()) {
      throw new Error('Enter a reason for overriding technical values.');
    }
    const normalizedItem = this.withComputedRateState({
      ...item,
      technicalOverrideReason: item.technicalOverrideEnabled ? String(item.technicalOverrideReason).trim() : null,
      technicalOverrideBy: item.technicalOverrideEnabled ? (item.technicalOverrideBy || this.currentActor()) : null,
      technicalOverrideAt: item.technicalOverrideEnabled ? (item.technicalOverrideAt || new Date().toISOString()) : null
    });
    if (this.isEmptyGaugeOrThickness(normalizedItem)) {
      throw new Error('Enter a gauge or thickness');
    }
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopMaterialRates', item.id);
    await setDoc(target, this.clean({
      ...normalizedItem,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentActor()
    }) as Record<string, unknown>, { merge: true });
  }

  async saveInsulationProduct(item: ShopInsulationProduct): Promise<void> {
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopInsulationProducts', item.id);
    await setDoc(target, this.clean({
      ...item,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentActor()
    }) as Record<string, unknown>, { merge: true });
  }

  async saveInsulationRate(item: InsulationRate): Promise<void> {
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopInsulationRates', item.id);
    await setDoc(target, this.clean({
      ...item,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentActor()
    }) as Record<string, unknown>, { merge: true });
  }

  async writeRateHistory(entry: Omit<PricingHistoryEntry, 'changedAt'>): Promise<void> {
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopPricingHistory', entry.id);
    await setDoc(target, this.clean({
      ...entry,
      changedAt: serverTimestamp(),
      changedBy: entry.changedBy || this.currentActor()
    }) as Record<string, unknown>, { merge: true });
  }

  private isRateEffective(effectiveDate?: string, expirationDate?: string | null, targetDate?: string): boolean {
    const at = targetDate || new Date().toISOString().slice(0, 10);
    if (effectiveDate && effectiveDate > at) {
      return false;
    }
    if (expirationDate && expirationDate < at) {
      return false;
    }
    return true;
  }

  withComputedMachineRate(machine: ShopMachine, electricityRatePerKwh?: number | null): ShopMachine {
    const energy = Number(machine.powerKw ?? 0) * (Number(machine.loadFactorPercent ?? 0) / 100) * Number(electricityRatePerKwh ?? 0);
    const automatic = energy + Number(machine.maintenanceCostPerHour ?? 0) + Number(machine.depreciationCostPerHour ?? 0) + Number(machine.consumablesCostPerHour ?? 0);
    const finalRate = machine.rateMode === 'MANUAL_RATE' ? Number(machine.manualHourlyRate ?? 0) : automatic;
    const pricingReady = machine.rateMode === 'MANUAL_RATE'
      ? this.isPositive(machine.manualHourlyRate)
      : this.isPositive(electricityRatePerKwh) && this.isPositive(machine.powerKw) && Number(machine.loadFactorPercent ?? -1) >= 0;
    return { ...machine, calculatedEnergyCostPerHour: this.round(energy), calculatedMachineRatePerHour: this.round(finalRate), pricingReady } as ShopMachine;
  }

  async saveMachine(item: ShopMachine, electricityRatePerKwh?: number | null): Promise<void> {
    const target = doc(this.fs, 'settings', 'shopPricing', 'shopMachines', item.id);
    const previousSnapshot = await getDoc(target);
    const previous = (previousSnapshot.data() || {}) as Record<string, unknown>;
    const computed = this.withComputedMachineRate(item, electricityRatePerKwh);
    await setDoc(target, this.clean({ ...computed, updatedAt: serverTimestamp(), updatedBy: this.currentActor() }) as Record<string, unknown>, { merge: true });
    await this.writeRateHistory({
      id: `machineRate_${item.id}_${Date.now()}`,
      catalogType: 'machineRate',
      targetId: item.id,
      previousValue: previous,
      nextValue: this.clean(computed) as Record<string, unknown>,
      effectiveDate: item.effectiveDate || new Date().toISOString().slice(0, 10),
      reason: 'Machine rate configuration update'
    });
  }

  async loadStarterMachineCatalog(): Promise<number> {
    const starter = [
      ['plasma_table', 'Plasma Cutting Table'], ['coil_line', 'Coil Line'], ['shear', 'Sheet Metal Shear'], ['brake', 'Sheet Metal Brake'],
      ['pittsburgh_machine', 'Pittsburgh Machine'], ['tdf_rollformer', 'TDF Roll Former'], ['lockformer', 'Lockformer'],
      ['beader', 'Beading Machine'], ['spot_welder', 'Spot Welder'], ['hand_fabrication', 'Manual / Hand Fabrication']
    ];
    const existing = new Set((await getDocs(this.machinesRef)).docs.map(item => item.id));
    const batch = writeBatch(this.fs);
    let created = 0;
    for (const [id, name] of starter) {
      if (existing.has(id)) continue;
      batch.set(doc(this.fs, 'settings', 'shopPricing', 'shopMachines', id), this.clean({
        id, machineId: id, code: id, name, category: 'fabrication', active: true, rateMode: 'AUTO_CALCULATED',
        powerKw: null, loadFactorPercent: null, maintenanceCostPerHour: null, depreciationCostPerHour: null,
        consumablesCostPerHour: null, manualHourlyRate: null, pricingReady: false,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: this.currentActor(), updatedBy: this.currentActor()
      }) as Record<string, unknown>);
      created++;
    }
    if (created) await batch.commit();
    return created;
  }

  watchMachines$(): Observable<ShopMachine[]> {
    return collectionData(this.machinesRef, { idField: 'id' }).pipe(
      map(rows => rows.map(row => this.withComputedMachineRate(row as ShopMachine)))
    );
  }

  async loadMachines(): Promise<ShopMachine[]> {
    const snapshot = await getDocs(this.machinesRef);
    return snapshot.docs.map(item => this.withComputedMachineRate({ id: item.id, ...item.data() } as ShopMachine));
  }

  private isEmptyGaugeOrThickness(rate: MaterialThicknessRate): boolean {
    return this.nullableString(rate.gaugeLabel) == null
      && this.nullableNumber(rate.gaugeNumber) == null
      && this.nullableNumber(rate.thicknessInches) == null;
  }

  private materialRateGaugeNumber(rate: MaterialThicknessRate): number | null {
    const explicitGauge = this.nullableNumber(rate.gaugeNumber);
    if (explicitGauge != null) {
      return explicitGauge;
    }
    const label = this.nullableString(rate.gaugeLabel);
    const match = label?.match(/^\s*(\d+(?:\.\d+)?)\s*(?:ga(?:uge)?)?\s*$/i);
    return match ? Number(match[1]) : null;
  }

  async loadDefaults(): Promise<ShopPricingDefaults> {
    try {
      const snapshot = await getDoc(this.defaultsRef);
      return {
        ...DEFAULT_SHOP_PRICING_DEFAULTS,
        ...(snapshot.exists() ? snapshot.data() as Partial<ShopPricingDefaults> : {})
      };
    } catch (error: any) {
      console.error('[SHOP CATALOG LOAD FAILURE]', {
        operation: 'load-defaults',
        path: this.defaultsPath,
        code: error?.code,
        message: error?.message,
        error
      });
      throw error;
    }
  }

  private normalizeMaterial(data: Record<string, unknown>): ShopMaterialCatalogItem {
    const id = String(data['id'] ?? '').trim();
    return {
      ...(data as unknown as ShopMaterialCatalogItem),
      id,
      code: String(data['code'] ?? id),
      name: String(data['name'] ?? data['code'] ?? id),
      category: data['category'] === 'board' ? 'board' : data['category'] === 'other' ? 'other' : 'metal',
      pricingBasis: this.normalizeMaterialPricingBasis(data['pricingBasis']),
      currency: String(data['currency'] ?? 'USD'),
      active: data['active'] !== false,
      effectiveDate: this.normalizeDate(data['effectiveDate'])
    };
  }

  private normalizeMaterialRate(data: Record<string, unknown>): MaterialThicknessRate {
    const id = String(data['id'] ?? '').trim();
    return this.withComputedRateState({
      ...(data as unknown as MaterialThicknessRate),
      id,
      materialId: String(data['materialId'] ?? ''),
      materialCode: String(data['materialCode'] ?? data['materialId'] ?? ''),
      pricingBasis: this.normalizeMaterialPricingBasis(data['pricingBasis']),
      wastePercent: this.nullableNumber(data['wastePercent']) ?? 0,
      pricingReady: data['pricingReady'] === true,
      active: data['active'] !== false,
      effectiveDate: this.normalizeDate(data['effectiveDate'])
    });
  }

  private normalizeMaterialPricingBasis(value: unknown): ShopMaterialCatalogItem['pricingBasis'] {
    const normalized = String(value ?? '').trim().toLowerCase().replace(/[-\s]+/g, '_');
    if (normalized === 'cost_per_sq_ft' || normalized === 'costpersqft') return 'cost_per_sq_ft';
    if (normalized === 'cost_per_sheet' || normalized === 'costpersheet') return 'cost_per_sheet';
    if (normalized === 'manual') return 'manual';
    return 'cost_per_lb';
  }

  private normalizeDate(value: unknown): string | undefined {
    try {
      if (value == null || value === '') return undefined;
      if (typeof value === 'string') {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString().slice(0, 10);
      }
      if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10);
      if (typeof value === 'object' && typeof (value as { toDate?: unknown }).toDate === 'function') {
        const parsed = (value as { toDate: () => Date }).toDate();
        return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString().slice(0, 10);
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private clean(value: unknown): unknown {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (Array.isArray(value)) {
      return value.map(item => this.clean(item)).filter(item => item !== undefined);
    }
    if (typeof value === 'object') {
      const objectValue = value as Record<string, unknown>;
      const output: Record<string, unknown> = {};
      for (const key of Object.keys(objectValue)) {
        const next = this.clean(objectValue[key]);
        if (next !== undefined) {
          output[key] = next;
        }
      }
      return output;
    }
    return value;
  }

  withComputedRateState(rate: MaterialThicknessRate, material?: ShopMaterialCatalogItem): MaterialThicknessRate {
    const pricingBasis = rate.pricingBasis || material?.pricingBasis || 'cost_per_lb';
    const thicknessInches = this.nullableNumber(rate.thicknessInches);
    const thicknessMm = this.nullableNumber(rate.thicknessMm) ?? (thicknessInches != null ? this.round(thicknessInches * 25.4, 3) : null);

    return {
      ...rate,
      materialCode: rate.materialCode || material?.code,
      pricingBasis,
      gaugeLabel: this.nullableString(rate.gaugeLabel),
      gaugeNumber: this.nullableNumber(rate.gaugeNumber),
      thicknessInches,
      thicknessMm,
      weightLbPerSqFt: this.nullableNumber(rate.weightLbPerSqFt),
      costPerLb: this.nullableNumber(rate.costPerLb),
      costPerSqFt: this.nullableNumber(rate.costPerSqFt),
      costPerSheet: this.nullableNumber(rate.costPerSheet),
      sheetWidthInches: this.nullableNumber(rate.sheetWidthInches),
      sheetLengthInches: this.nullableNumber(rate.sheetLengthInches),
      pricingReady: this.isMaterialRatePricingReady(rate, material),
      manualPricingConfirmed: rate.manualPricingConfirmed === true,
      expirationDate: this.nullableString(rate.expirationDate)
    };
  }

  isMaterialRatePricingReady(rate: MaterialThicknessRate, material?: ShopMaterialCatalogItem): boolean {
    const basis = rate.pricingBasis || material?.pricingBasis || 'cost_per_lb';
    if (basis === 'cost_per_lb') {
      return this.isPositive(rate.costPerLb)
        && this.isPositive(rate.thicknessInches)
        && this.isPositive(rate.weightLbPerSqFt);
    }
    if (basis === 'cost_per_sq_ft') {
      return this.isPositive(rate.costPerSqFt);
    }
    if (basis === 'cost_per_sheet') {
      return this.isPositive(rate.costPerSheet)
        && this.isPositive(rate.sheetWidthInches)
        && this.isPositive(rate.sheetLengthInches);
    }
    return rate.manualPricingConfirmed === true;
  }

  private isPositive(value: unknown): boolean {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0;
  }

  private nullableString(value: unknown): string | null {
    const text = String(value ?? '').trim();
    return text ? text : null;
  }

  private nullableNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private round(value: number, decimals = 2): number {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
  }

  private currentActor(): string {
    return this.auth.currentUser?.email || 'shop-user';
  }
}
