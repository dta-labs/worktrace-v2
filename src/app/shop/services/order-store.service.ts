import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Auth } from '@angular/fire/auth';
import {
  Firestore,
  collection,
  collectionData,
  deleteDoc,
  doc,
  docData,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc
} from '@angular/fire/firestore';
import { BehaviorSubject, Observable, catchError, map, of, throwError } from 'rxjs';
import { FabricationOrder, FabricationOrderPricing, FabricationOrderStatus } from '../models/shop.models';
import { environment } from '../../../environments/environment';

export interface ShopSaveResult {
  synced: boolean;
  savedLocally: boolean;
}

@Injectable({ providedIn: 'root' })
export class OrderStoreService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly collectionName = 'shopOrders';
  private readonly localStorageKey = 'wt-shop-orders-local-drafts-v1';
  private readonly localModeSubject = new BehaviorSubject<boolean>(false);
  private readonly localModeMessageSubject = new BehaviorSubject<string>('');
  readonly localMode$ = this.localModeSubject.asObservable();
  readonly localModeMessage$ = this.localModeMessageSubject.asObservable();

  list(): Observable<FabricationOrder[]> {
    const ref = collection(this.firestore, this.collectionName);
    const q = query(ref, orderBy('updatedAt', 'desc'));
    return collectionData(q, { idField: 'id' }).pipe(
      map(rows => rows.map(row => this.normalizeOrder(row as Partial<FabricationOrder>))),
      catchError(error => {
        if (!this.handleFirestoreFailure(error)) {
          return throwError(() => error);
        }
        return of(this.getLocalOrders());
      })
    );
  }

  get(id: string): Observable<FabricationOrder | undefined> {
    const ref = doc(this.firestore, this.collectionName, id);
    return docData(ref, { idField: 'id' }).pipe(
      map(row => row ? this.normalizeOrder(row as Partial<FabricationOrder>) : undefined),
      catchError(error => {
        if (!this.handleFirestoreFailure(error)) {
          return throwError(() => error);
        }
        const order = this.getLocalOrders().find(item => item.id === id);
        return of(order);
      })
    );
  }

  async saveDraft(order: FabricationOrder): Promise<ShopSaveResult> {
    const normalized = this.prepareOrder(order, 'Draft');
    const cleanOrder = this.removeUndefinedDeep(this.normalizeInvalidNumbersDeep(normalized)) as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      ...cleanOrder,
      status: 'Draft',
      updatedAt: serverTimestamp(),
      updatedBy: this.currentUserEmail()
    };

    if (!environment.production) {
      console.debug('[SHOP] Draft payload', payload);
    }

    try {
      await setDoc(doc(this.firestore, this.collectionName, normalized.id), payload, { merge: true });
      return { synced: true, savedLocally: false };
    } catch (error) {
      if (!this.handleFirestoreFailure(error)) {
        throw error;
      }
      const localDraft: FabricationOrder = this.normalizeOrder({
        ...(cleanOrder as Partial<FabricationOrder>),
        status: 'Draft',
        updatedAt: new Date().toISOString(),
        updatedBy: this.currentUserEmail()
      });

      try {
        this.upsertLocalOrder(localDraft);
        return { synced: false, savedLocally: true };
      } catch (localError) {
        console.error('[SHOP] Local draft fallback failed', localError);
        throw error;
      }
    }
  }

  async save(order: FabricationOrder): Promise<ShopSaveResult> {
    const normalized = this.prepareOrder(order, order.status);
    const cleanOrder = this.removeUndefinedDeep(this.normalizeInvalidNumbersDeep(normalized)) as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      ...cleanOrder,
      updatedAt: serverTimestamp(),
      updatedBy: this.currentUserEmail()
    };

    if (!environment.production) {
      console.debug('[SHOP] Draft payload', payload);
    }

    try {
      await setDoc(doc(this.firestore, this.collectionName, normalized.id), payload, { merge: true });
      return { synced: true, savedLocally: false };
    } catch (error) {
      if (!this.handleFirestoreFailure(error)) {
        throw error;
      }
      const localDraft: FabricationOrder = this.normalizeOrder({
        ...(cleanOrder as Partial<FabricationOrder>),
        updatedAt: new Date().toISOString(),
        updatedBy: this.currentUserEmail()
      });

      try {
        this.upsertLocalOrder(localDraft);
        return { synced: false, savedLocally: true };
      } catch (localError) {
        console.error('[SHOP] Local draft fallback failed', localError);
        throw error;
      }
    }
  }

  async updateStatus(order: FabricationOrder, status: FabricationOrderStatus): Promise<void> {
    const ref = doc(this.firestore, this.collectionName, order.id);
    const extra: Record<string, unknown> = {};

    if (status === 'Pending Approval') extra['submittedAt'] = serverTimestamp();
    if (status === 'Approved') {
      extra['approvedAt'] = serverTimestamp();
      extra['approvedBy'] = this.currentUserEmail();
    }
    if (status === 'In Production') extra['productionAt'] = serverTimestamp();
    if (status === 'Completed') extra['completedAt'] = serverTimestamp();

    try {
      await updateDoc(ref, {
        status,
        updatedAt: serverTimestamp(),
        updatedBy: this.currentUserEmail(),
        ...extra
      });
    } catch (error) {
      if (!this.handleFirestoreFailure(error)) {
        throw error;
      }
      const current = this.getLocalOrders().find(item => item.id === order.id) ?? this.normalizeOrder(order);
      const now = new Date().toISOString();
      const updated: FabricationOrder = {
        ...current,
        status,
        updatedAt: now,
        updatedBy: this.currentUserEmail(),
        submittedAt: status === 'Pending Approval' || status === 'Submitted' ? now : current.submittedAt,
        approvedAt: status === 'Approved' ? now : current.approvedAt,
        approvedBy: status === 'Approved' ? this.currentUserEmail() : current.approvedBy,
        productionAt: status === 'In Production' || status === 'Production' ? now : current.productionAt,
        completedAt: status === 'Completed' ? now : current.completedAt
      };
      this.upsertLocalOrder(updated);
    }
  }

  async delete(orderId: string): Promise<void> {
    try {
      await deleteDoc(doc(this.firestore, this.collectionName, orderId));
    } catch (error) {
      if (!this.handleFirestoreFailure(error)) {
        throw error;
      }
      const next = this.getLocalOrders().filter(order => order.id !== orderId);
      this.writeLocalOrders(next);
    }
  }

  newOrder(): FabricationOrder {
    const id = this.newId();
    return {
      id,
      orderNumber: id,
      source: 'fabricationOnly',
      estimateId: null,
      bidId: null,
      orderType: 'Fabrication Only',
      revision: 0,
      isLocked: false,
      projectId: null,
      projectName: '',
      customerId: '',
      customerName: '',
      requestedBy: '',
      dateRequired: '',
      status: 'Draft',
      totalArea: 0,
      totalWeight: 0,
      totalAreaFt2: 0,
      totalWeightLb: 0,
      totalPieces: 0,
      createdAt: new Date().toISOString(),
      createdBy: this.currentUserEmail(),
      pricing: this.defaultPricing(),
      pieces: []
    };
  }

  private defaultPricing(): FabricationOrderPricing {
    return {
      materialCost: 0,
      fabricationLaborCost: 0,
      machineCost: 0,
      directLaborHours: 0,
      baseLaborRate: 0,
      laborBurdenPercent: 0,
      loadedLaborRate: 0,
      overheadCost: 0,
      connectionsCost: 0,
      reinforcementCost: 0,
      packagingCost: 0,
      deliveryCost: 0,
      otherCharges: 0,
      totalInternalCost: 0,
      profitMarginPercent: 22.5,
      profitAmount: 0,
      sellingPriceBeforeTax: 0,
      taxable: true,
      taxExempt: false,
      taxRatePercent: 0,
      taxableSubtotal: 0,
      salesTaxAmount: 0,
      finalSellingPrice: 0,
      customerFabricationPrice: 0,
      customerDeliveryOther: 0,
      customerSubtotal: 0,
      customerSalesTax: 0,
      customerFinalApprovedPrice: 0,
      syncRatePolicy: 'refresh_with_current_catalog_rates',
      catalogSyncStatus: 'issues',
      pricingIssues: [],
      pieceCostBreakdowns: [],
      pricingConfirmed: false,
      manualOverride: {
        enabled: false,
        finalPrice: 0,
        reason: ''
      }
    };
  }

  private normalizePricing(pricing: Partial<FabricationOrderPricing> | undefined): FabricationOrderPricing {
    const defaults = this.defaultPricing();
    const defaultsOverride = defaults.manualOverride ?? { enabled: false, finalPrice: 0, reason: '' };
    const source = pricing ?? {};
    return {
      ...defaults,
      ...source,
      profitMarginPercent: this.sanitizeFiniteNumber(source.profitMarginPercent, defaults.profitMarginPercent),
      taxRatePercent: this.sanitizeFiniteNumber(source.taxRatePercent, defaults.taxRatePercent),
      manualOverride: {
        enabled: source.manualOverride?.enabled ?? defaultsOverride.enabled,
        finalPrice: this.sanitizeFiniteNumber(source.manualOverride?.finalPrice, 0),
        reason: source.manualOverride?.reason ?? defaultsOverride.reason,
        updatedAt: source.manualOverride?.updatedAt,
        updatedBy: source.manualOverride?.updatedBy
      },
      insulationMaterialCost: this.sanitizeFiniteNumber(source.insulationMaterialCost, defaults.insulationMaterialCost ?? 0),
      metalMaterialCost: this.sanitizeFiniteNumber(source.metalMaterialCost, defaults.metalMaterialCost ?? 0),
      insulationLaborCost: this.sanitizeFiniteNumber(source.insulationLaborCost, defaults.insulationLaborCost ?? 0),
      syncRatePolicy: source.syncRatePolicy ?? defaults.syncRatePolicy,
      catalogSyncStatus: source.catalogSyncStatus ?? defaults.catalogSyncStatus,
      pricingIssues: Array.isArray(source.pricingIssues) ? source.pricingIssues : [],
      pieceCostBreakdowns: Array.isArray(source.pieceCostBreakdowns) ? source.pieceCostBreakdowns : []
    };
  }

  private prepareOrder(order: FabricationOrder, status: FabricationOrderStatus): FabricationOrder {
    const id = this.requireValidOrderId(order.id);
    const source = order.source || 'fabricationOnly';
    const pieces = (order.pieces || []).map(piece => this.sanitizePieceNumbers(piece));
    const normalizedSourceRefs = this.normalizeSourceReferences({
      source,
      customerId: order.customerId || '',
      customerName: order.customerName || '',
      projectId: order.projectId ?? null,
      projectName: order.projectName || '',
      bidId: order.bidId ?? null,
      estimateId: order.estimateId ?? null
    });

    return {
      ...order,
      id,
      orderNumber: order.orderNumber || id,
      source,
      estimateId: normalizedSourceRefs.estimateId,
      bidId: normalizedSourceRefs.bidId,
      orderType: order.orderType || 'Fabrication Only',
      revision: order.revision ?? 0,
      isLocked: order.isLocked ?? false,
      projectId: normalizedSourceRefs.projectId,
      customerId: normalizedSourceRefs.customerId,
      customerName: normalizedSourceRefs.customerName,
      projectName: normalizedSourceRefs.projectName,
      requestedBy: order.requestedBy || '',
      dateRequired: order.dateRequired || '',
      status,
      pieces,
      totalArea: this.round(pieces.reduce((sum, p) => sum + (p.estimatedAreaFt2 || 0), 0)),
      totalWeight: this.round(pieces.reduce((sum, p) => sum + (p.estimatedWeightLb || 0), 0)),
      totalAreaFt2: this.round(pieces.reduce((sum, p) => sum + (p.estimatedAreaFt2 || 0), 0)),
      totalWeightLb: this.round(pieces.reduce((sum, p) => sum + (p.estimatedWeightLb || 0), 0)),
      totalPieces: pieces.reduce((sum, p) => sum + Number(p.quantity || 1), 0),
      createdAt: order.createdAt || new Date().toISOString(),
      createdBy: order.createdBy || this.currentUserEmail()
    };
  }

  private requireValidOrderId(id: unknown): string {
    const value = String(id ?? '').trim();
    if (!value) {
      throw this.createFirestoreLikeError('invalid-argument', 'Fabrication order id is required.');
    }
    if (value.includes('/')) {
      throw this.createFirestoreLikeError('invalid-argument', 'Fabrication order id is invalid.');
    }
    return value;
  }

  private normalizeSourceReferences(input: {
    source: FabricationOrder['source'];
    customerId: string;
    customerName: string;
    projectId: string | null;
    projectName: string;
    bidId: string | null;
    estimateId: string | null;
  }): {
    customerId: string;
    customerName: string;
    projectId: string | null;
    projectName: string;
    bidId: string | null;
    estimateId: string | null;
  } {
    const customerId = input.customerId.trim();
    const customerName = input.customerName.trim();
    const projectName = input.projectName.trim();
    const projectId = input.projectId ? String(input.projectId).trim() || null : null;
    const bidId = input.bidId ? String(input.bidId).trim() || null : null;
    const estimateId = input.estimateId ? String(input.estimateId).trim() || null : null;

    if (!customerId || !customerName) {
      throw this.createFirestoreLikeError('invalid-argument', 'Customer is required to save this fabrication order.');
    }

    if (input.source === 'fabricationOnly') {
      return {
        customerId,
        customerName,
        projectId: null,
        projectName,
        bidId: null,
        estimateId: null
      };
    }

    if (input.source === 'project') {
      if (!projectId) {
        throw this.createFirestoreLikeError('invalid-argument', 'Project is required when source is From Project.');
      }
      return {
        customerId,
        customerName,
        projectId,
        projectName,
        bidId: null,
        estimateId: null
      };
    }

    if (!bidId && !estimateId) {
      throw this.createFirestoreLikeError('invalid-argument', 'Bid or estimate reference is required when source is From Estimate / Bid.');
    }

    return {
      customerId,
      customerName,
      projectId,
      projectName,
      bidId,
      estimateId
    };
  }

  private sanitizePieceNumbers(piece: FabricationOrder['pieces'][number]): FabricationOrder['pieces'][number] {
    return {
      ...piece,
      gauge: piece.gauge ?? null,
      quantity: this.sanitizeFiniteNumber(piece.quantity, 1),
      dimensions: this.sanitizeDimensions(piece.dimensions),
      estimatedAreaFt2: this.sanitizeOptionalFiniteNumber(piece.estimatedAreaFt2),
      estimatedWeightLb: this.sanitizeOptionalFiniteNumber(piece.estimatedWeightLb),
      developedAreaFt2: this.sanitizeOptionalFiniteNumber(piece.developedAreaFt2),
      materialLbFt2: this.sanitizeOptionalFiniteNumber(piece.materialLbFt2),
      sheetWeightLb: this.sanitizeOptionalFiniteNumber(piece.sheetWeightLb),
      connectionWeightLb: this.sanitizeOptionalFiniteNumber(piece.connectionWeightLb),
      reinforcementWeightLb: this.sanitizeOptionalFiniteNumber(piece.reinforcementWeightLb),
      laborMinutes: this.sanitizeOptionalFiniteNumber(piece.laborMinutes),
      manualLaborHours: this.sanitizeOptionalFiniteNumber(piece.manualLaborHours),
      manualMachineMinutes: this.sanitizeOptionalFiniteNumber(piece.manualMachineMinutes),
      machineOperations: piece.machineOperations?.map(operation => ({
        ...operation,
        setupMinutes: this.sanitizeFiniteNumber(operation.setupMinutes, 0),
        runMinutesPerPiece: this.sanitizeFiniteNumber(operation.runMinutesPerPiece, 0)
      })),
      materialCost: this.sanitizeOptionalFiniteNumber(piece.materialCost),
      laborCost: this.sanitizeOptionalFiniteNumber(piece.laborCost),
      totalCost: this.sanitizeOptionalFiniteNumber(piece.totalCost),
      thickness: this.sanitizeOptionalFiniteNumber(piece.thickness),
      thicknessInches: this.sanitizeOptionalFiniteNumber(piece.thicknessInches),
      thicknessInchesSnapshot: this.sanitizeOptionalFiniteNumber(piece.thicknessInchesSnapshot),
      gaugeNumberSnapshot: this.sanitizeOptionalFiniteNumber(piece.gaugeNumberSnapshot),
      thicknessMm: this.sanitizeOptionalFiniteNumber(piece.thicknessMm),
      weightLbPerSqFtSnapshot: this.sanitizeOptionalFiniteNumber(piece.weightLbPerSqFtSnapshot),
      thicknessSourceSnapshot: piece.thicknessSourceSnapshot,
      weightSourceSnapshot: piece.weightSourceSnapshot,
      materialRateSnapshot: this.sanitizeOptionalFiniteNumber(piece.materialRateSnapshot),
      costPerLbSnapshot: this.sanitizeOptionalFiniteNumber(piece.costPerLbSnapshot),
      wastePercentSnapshot: this.sanitizeOptionalFiniteNumber(piece.wastePercentSnapshot),
      sheetWidthInchesSnapshot: this.sanitizeOptionalFiniteNumber(piece.sheetWidthInchesSnapshot),
      sheetLengthInchesSnapshot: this.sanitizeOptionalFiniteNumber(piece.sheetLengthInchesSnapshot),
      materialCostSnapshot: this.sanitizeOptionalFiniteNumber(piece.materialCostSnapshot),
      reinforcementSpacing: this.sanitizeOptionalFiniteNumber(piece.reinforcementSpacing),
      reinforcementQty: this.sanitizeOptionalFiniteNumber(piece.reinforcementQty),
      tieRodQty: this.sanitizeOptionalFiniteNumber(piece.tieRodQty),
      insulation: piece.insulation
        ? {
            ...piece.insulation,
            thicknessInches: this.sanitizeOptionalFiniteNumber(piece.insulation.thicknessInches),
            costRateSnapshot: this.sanitizeOptionalFiniteNumber(piece.insulation.costRateSnapshot),
            wastePercentSnapshot: this.sanitizeOptionalFiniteNumber(piece.insulation.wastePercentSnapshot),
            laborMinutesPerSqFtSnapshot: this.sanitizeOptionalFiniteNumber(piece.insulation.laborMinutesPerSqFtSnapshot),
            insulatedAreaSqFt: this.sanitizeOptionalFiniteNumber(piece.insulation.insulatedAreaSqFt),
            materialCost: this.sanitizeOptionalFiniteNumber(piece.insulation.materialCost),
            laborCost: this.sanitizeOptionalFiniteNumber(piece.insulation.laborCost)
          }
        : undefined
    };
  }

  private sanitizeDimensions(dimensions: Record<string, string | number>): Record<string, string | number> {
    const result: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(dimensions || {})) {
      if (typeof value === 'number') {
        result[key] = Number.isFinite(value) ? value : 0;
      } else {
        result[key] = value;
      }
    }
    return result;
  }

  private sanitizeFiniteNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private sanitizeOptionalFiniteNumber(value: unknown): number | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  private normalizeInvalidNumbersDeep(value: unknown): unknown {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }

    if (Array.isArray(value)) {
      return value.map(item => this.normalizeInvalidNumbersDeep(item));
    }

    if (!this.isPlainObject(value)) {
      return value;
    }

    return Object.entries(value).reduce<Record<string, unknown>>((result, [key, item]) => {
      result[key] = this.normalizeInvalidNumbersDeep(item);
      return result;
    }, {});
  }

  private removeUndefinedDeep(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value
        .map(item => this.removeUndefinedDeep(item))
        .filter(item => item !== undefined);
    }

    if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
      return undefined;
    }

    if (!this.isPlainObject(value)) {
      return value;
    }

    return Object.entries(value).reduce<Record<string, unknown>>((result, [key, item]) => {
      if (item !== undefined) {
        result[key] = this.removeUndefinedDeep(item);
      }
      return result;
    }, {});
  }

  private isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object') {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  private createFirestoreLikeError(code: string, message: string): Error & { code: string } {
    const error = new Error(message) as Error & { code: string };
    error.code = code;
    return error;
  }

  private normalizeOrder(order: Partial<FabricationOrder>): FabricationOrder {
    return {
      id: order.id || this.newId(),
      orderNumber: order.orderNumber || order.id || this.newId(),
      source: order.source || 'fabricationOnly',
      estimateId: order.estimateId ?? null,
      bidId: order.bidId ?? null,
      projectName: order.projectName || '',
      orderType: order.orderType || 'Fabrication Only',
      revision: order.revision ?? 0,
      isLocked: order.isLocked ?? false,
      projectId: order.projectId ?? null,
      customerId: order.customerId || '',
      customerName: order.customerName || '',
      requestedBy: order.requestedBy || '',
      dateRequired: order.dateRequired || '',
      status: order.status || 'Draft',
      totalArea: order.totalArea || order.totalAreaFt2 || 0,
      totalWeight: order.totalWeight || order.totalWeightLb || 0,
      totalAreaFt2: order.totalAreaFt2 || 0,
      totalWeightLb: order.totalWeightLb || 0,
      totalPieces: order.totalPieces || (order.pieces?.length ?? 0),
      finalFabricationPrice: order.finalFabricationPrice || 0,
      manufacturingCost: order.manufacturingCost || 0,
      createdAt: this.dateToString(order.createdAt),
      createdBy: order.createdBy || '',
      updatedAt: this.dateToString(order.updatedAt),
      updatedBy: order.updatedBy || '',
      submittedAt: this.dateToString(order.submittedAt),
      approvedAt: this.dateToString(order.approvedAt),
      approvedBy: order.approvedBy || '',
      productionAt: this.dateToString(order.productionAt),
      completedAt: this.dateToString(order.completedAt),
      pricing: this.normalizePricing(order.pricing),
      pieces: order.pieces || []
    };
  }

  private dateToString(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toISOString();
    }
    return String(value);
  }

  private currentUserEmail(): string {
    return this.auth.currentUser?.email || 'system';
  }

  private newId(): string {
    const date = new Date();
    const y = String(date.getFullYear()).slice(-2);
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const time = String(date.getTime()).slice(-5);
    return `FAB-${y}${m}${d}-${time}`;
  }

  private round(value: number): number {
    return Math.round(value * 10) / 10;
  }

  private handleFirestoreFailure(error: unknown): boolean {
    const firebaseError = this.getFirebaseError(error);
    console.error('[SHOP] Firestore operation failed', {
      code: firebaseError?.code,
      message: firebaseError?.message,
      error
    });

    const code = this.normalizeErrorCode(firebaseError?.code);

    if (!environment.production && code === 'permission-denied') {
      console.error('[SHOP] Firestore permission denied', {
        uid: this.auth.currentUser?.uid,
        email: this.auth.currentUser?.email,
        code: firebaseError?.code,
        message: firebaseError?.message
      });
    }

    if (!code || !this.shouldUseLocalFallback(code)) {
      return false;
    }

    if (!this.localModeSubject.value) {
      this.localModeSubject.next(true);
    }
    this.localModeMessageSubject.next(this.messageForFirestoreCode(code));
    return true;
  }

  private shouldUseLocalFallback(code: string): boolean {
    return code === 'unavailable';
  }

  private messageForFirestoreCode(code: string): string {
    if (code === 'permission-denied') {
      return 'Your account does not have permission to access fabrication orders.';
    }
    if (code === 'unauthenticated') {
      return 'Your session is not authenticated. Sign in again.';
    }
    if (code === 'unavailable') {
      return 'Firestore is temporarily unavailable. Local draft mode is active.';
    }
    return 'Fabrication orders could not be synchronized with Firestore.';
  }

  private normalizeErrorCode(code: unknown): string {
    if (typeof code !== 'string') {
      return '';
    }
    const trimmed = code.trim();
    if (!trimmed) {
      return '';
    }
    const slashIndex = trimmed.lastIndexOf('/');
    return slashIndex >= 0 ? trimmed.slice(slashIndex + 1) : trimmed;
  }

  private getFirebaseError(error: unknown): { code?: string; message?: string } | null {
    if (!error || typeof error !== 'object') {
      return null;
    }
    const candidate = error as { code?: unknown; message?: unknown };
    const code = typeof candidate.code === 'string' ? candidate.code : undefined;
    const message = typeof candidate.message === 'string' ? candidate.message : undefined;
    if (!code && !message) {
      return null;
    }
    return { code, message };
  }

  private isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }

  private getLocalOrders(): FabricationOrder[] {
    if (!this.isBrowser()) return [];

    try {
      const raw = localStorage.getItem(this.localStorageKey);
      if (!raw) return [];

      const parsed = JSON.parse(raw) as Partial<FabricationOrder>[];
      return parsed
        .map(row => this.normalizeOrder(row))
        .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    } catch {
      return [];
    }
  }

  private writeLocalOrders(orders: FabricationOrder[]): void {
    if (!this.isBrowser()) return;
    localStorage.setItem(this.localStorageKey, JSON.stringify(orders));
  }

  private upsertLocalOrder(order: FabricationOrder): void {
    const current = this.getLocalOrders();
    const index = current.findIndex(item => item.id === order.id);
    if (index >= 0) {
      current[index] = this.normalizeOrder(order);
    } else {
      current.push(this.normalizeOrder(order));
    }
    current.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    this.writeLocalOrders(current);
  }
}
