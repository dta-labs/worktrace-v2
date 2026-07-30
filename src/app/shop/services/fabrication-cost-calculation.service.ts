import { Injectable, isDevMode } from '@angular/core';
import { FabricationOrder, FabricationPiece } from '../models/shop.models';
import {
  FabricationCostBreakdown,
  InsulationRate,
  MaterialThicknessRate,
  PieceCostBreakdown,
  PricingIssue,
  ShopInsulationProduct,
  ShopMaterialCatalogItem,
  ShopPricingCatalogBundle,
  SyncRatePolicy
} from '../models/pricing-catalog.models';
import { ShopPricingCatalogService } from './shop-pricing-catalog.service';

interface PieceCostComputation {
  issueList: PricingIssue[];
  metalCost: number;
  insulationMaterialCost: number;
  insulationLaborCost: number;
  connectionsCost: number;
  reinforcementCost: number;
  fabricationLaborCost: number;
  directLaborHours: number;
  machineCost: number;
  breakdown: PieceCostBreakdown;
  updatedPiece: FabricationPiece;
}

@Injectable({ providedIn: 'root' })
export class FabricationCostCalculationService {
  constructor(private readonly catalogService: ShopPricingCatalogService) {}

  calculate(order: FabricationOrder, catalog: ShopPricingCatalogBundle, ratePolicy: SyncRatePolicy): {
    breakdown: FabricationCostBreakdown;
    updatedPieces: FabricationPiece[];
  } {
    const pieces = order.pieces ?? [];
    const issueList: PricingIssue[] = [];
    const pieceBreakdowns: PieceCostBreakdown[] = [];
    const updatedPieces: FabricationPiece[] = [];

    let metalMaterialCost = 0;
    let insulationMaterialCost = 0;
    let insulationLaborCost = 0;
    let connectionsCost = 0;
    let reinforcementCost = 0;
    let fabricationLaborCost = 0;
    let directLaborHours = 0;
    let machineCost = 0;
    let packagingCost = 0;

    for (const piece of pieces) {
      const computed = this.computePiece(order, piece, catalog, ratePolicy);
      issueList.push(...computed.issueList);
      pieceBreakdowns.push(computed.breakdown);
      updatedPieces.push(computed.updatedPiece);

      metalMaterialCost += computed.metalCost;
      insulationMaterialCost += computed.insulationMaterialCost;
      insulationLaborCost += computed.insulationLaborCost;
      connectionsCost += computed.connectionsCost;
      reinforcementCost += computed.reinforcementCost;
      fabricationLaborCost += computed.fabricationLaborCost;
      directLaborHours += computed.directLaborHours;
      machineCost += computed.machineCost;
    }

    const labor = this.laborRates(catalog);
    const overheadSettings = catalog.defaults.overheadSettings;
    let overheadCost = 0;
    if (overheadSettings?.allocationMethod === 'PERCENT_OF_DIRECT_LABOR_COST') {
      overheadCost = fabricationLaborCost * Number(overheadSettings.percentOfDirectLabor ?? 0) / 100;
      if (overheadSettings.percentOfDirectLabor == null) issueList.push({ code: 'OVERHEAD_RATE_MISSING', severity: 'error', message: 'Overhead percent of direct labor is missing.' });
    } else if (overheadSettings) {
      overheadCost = directLaborHours * Number(overheadSettings.ratePerLaborHour ?? 0);
      if (overheadSettings.ratePerLaborHour == null) issueList.push({ code: 'OVERHEAD_RATE_MISSING', severity: 'error', message: 'Overhead rate per direct labor hour is missing.' });
    }
    overheadCost = this.money(Math.max(overheadCost, Number(overheadSettings?.minimumPerOrder ?? 0)));

    const totalMaterialCost = this.money(metalMaterialCost + insulationMaterialCost + connectionsCost + reinforcementCost);
    const totalInternalCost = this.money(totalMaterialCost + insulationLaborCost + fabricationLaborCost + overheadCost + machineCost + packagingCost);

    const breakdown: FabricationCostBreakdown = {
      metalMaterialCost: this.money(metalMaterialCost),
      insulationMaterialCost: this.money(insulationMaterialCost),
      insulationLaborCost: this.money(insulationLaborCost),
      connectionsCost: this.money(connectionsCost),
      reinforcementCost: this.money(reinforcementCost),
      fabricationLaborCost: this.money(fabricationLaborCost),
      machineCost: this.money(machineCost),
      packagingCost: this.money(packagingCost),
      directLaborHours: this.money(directLaborHours),
      baseLaborRate: labor.base,
      laborBurdenPercent: labor.burden,
      loadedLaborRate: labor.loaded,
      overheadCost,
      totalMaterialCost,
      totalInternalCost,
      issues: this.deduplicateIssues(issueList),
      pieceBreakdowns
    };

    return { breakdown, updatedPieces };
  }

  private computePiece(
    order: FabricationOrder,
    piece: FabricationPiece,
    catalog: ShopPricingCatalogBundle,
    ratePolicy: SyncRatePolicy
  ): PieceCostComputation {
    const issueList: PricingIssue[] = [];
    const quantity = Number(piece.quantity || 0);
    const pieceLabel = piece.markNumber || piece.fittingName || piece.id;

    if (quantity <= 0) {
      issueList.push({
        code: 'INVALID_QUANTITY',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Quantity must be greater than zero for ${pieceLabel}.`
      });
    }

    const areaSqFt = Number(piece.developedAreaFt2 ?? piece.estimatedAreaFt2 ?? 0);
    const weightLb = Number(piece.estimatedWeightLb ?? 0);

    if (areaSqFt <= 0 || weightLb < 0) {
      issueList.push({
        code: 'INVALID_WEIGHT_OR_AREA',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Invalid area or weight for ${pieceLabel}.`
      });
    }

    const material = this.resolveMaterial(catalog, piece);
    if (!material) {
      issueList.push({
        code: 'MATERIAL_SELECTION_MISSING',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Material is not selected for ${pieceLabel}.`
      });
    }

    const materialRate = this.resolveMaterialRate(catalog, piece, material, ratePolicy, issueList);
    const materialRateReady = !!(materialRate && material && this.catalogService.isMaterialRatePricingReady(materialRate, material));
    if (materialRate && material && !materialRateReady) {
      issueList.push({
        code: 'MATERIAL_RATE_INCOMPLETE',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Complete the pricing for ${material.name} / ${this.materialRateDescriptor(piece, materialRate, this.catalogService.isBoardMaterial(material))}.`
      });
    }

    const materialCalc = this.calculateMetalCost(piece, material, materialRate, materialRateReady, areaSqFt, weightLb, quantity);

    const connectionsCost = this.calculateConnectionsCost(piece, catalog, quantity);
    const reinforcementCost = this.calculateReinforcementCost(piece, catalog, quantity);
    const fabricationLaborCost = this.calculateFabricationLaborCost(piece, catalog, quantity);
    const laborMinutes = Number(piece.manualLaborHours != null ? piece.manualLaborHours * 60 : (piece.manufacturingBreakdown?.labor.totalMinutes ?? piece.laborMinutes ?? 0));
    if (laborMinutes <= 0) issueList.push({ code: 'LABOR_TIME_MISSING', pieceId: piece.id, pieceLabel, severity: 'error', message: `Labor time has not been configured for ${pieceLabel}.` });
    const machineCost = this.calculateMachineCost(piece, catalog, quantity, issueList, pieceLabel);

    const insulationCalc = this.calculateInsulationCost(order, piece, catalog, ratePolicy, quantity, issueList);

    const updatedPiece: FabricationPiece = {
      ...piece,
      materialId: material?.id,
      materialCode: material?.code || piece.materialCode,
      materialCategory: material?.category || piece.materialCategory,
      materialNameSnapshot: material?.name || piece.materialNameSnapshot || piece.material,
      materialThicknessRateId: materialCalc.materialThicknessRateId,
      materialCodeSnapshot: material?.code || piece.materialCodeSnapshot || piece.materialCode,
      gaugeNumberSnapshot: this.catalogService.normalizeGaugeNumber(materialCalc.gaugeLabel || piece.gauge) ?? undefined,
      thickness: materialCalc.thicknessInches,
      thicknessInches: materialCalc.thicknessInches,
      thicknessInchesSnapshot: materialCalc.thicknessInches,
      thicknessMm: rateToMm(materialCalc.thicknessInches),
      weightLbPerSqFtSnapshot: materialCalc.weightLbPerSqFt,
      thicknessSourceSnapshot: materialRate?.thicknessSource ?? piece.thicknessSourceSnapshot,
      weightSourceSnapshot: materialRate?.weightSource ?? piece.weightSourceSnapshot,
      pricingBasisSnapshot: materialCalc.costBasis,
      costBasisSnapshot: materialCalc.costBasis,
      materialRateSnapshot: materialCalc.rate,
      costPerLbSnapshot: materialCalc.costBasis === 'cost_per_lb' ? materialCalc.rate : piece.costPerLbSnapshot,
      wastePercentSnapshot: materialCalc.wastePercent,
      sheetWidthInchesSnapshot: this.toOptionalNumber(materialRate?.sheetWidthInches),
      sheetLengthInchesSnapshot: this.toOptionalNumber(materialRate?.sheetLengthInches),
      materialCostSnapshot: this.money(materialCalc.cost),
      materialRateEffectiveDateSnapshot: materialCalc.rateEffectiveDate,
      rateResolvedAt: materialCalc.materialThicknessRateId ? new Date().toISOString() : piece.rateResolvedAt,
      materialRateAudit: {
        materialId: material?.id,
        materialName: material?.name,
        materialThicknessRateId: materialCalc.materialThicknessRateId,
        gaugeLabel: materialCalc.gaugeLabel,
        weightLbPerSqFt: materialCalc.weightLbPerSqFt,
        thicknessInches: materialCalc.thicknessInches,
        thicknessSource: materialRate?.thicknessSource,
        weightSource: materialRate?.weightSource,
        costBasis: materialCalc.costBasis,
        costRate: materialCalc.rate,
        wastePercent: materialCalc.wastePercent,
        effectiveDate: materialCalc.rateEffectiveDate
      },
      insulation: insulationCalc.insulationSelection
    };

    const pieceTotal = this.money(
      materialCalc.cost + insulationCalc.materialCost + insulationCalc.laborCost + connectionsCost + reinforcementCost + fabricationLaborCost + machineCost
    );

    const breakdown: PieceCostBreakdown = {
      pieceId: piece.id,
      pieceLabel,
      materialName: material?.name || piece.material,
      gaugeLabel: materialCalc.gaugeLabel,
      materialRateId: materialCalc.materialThicknessRateId,
      rateSource: ratePolicy === 'refresh_with_current_catalog_rates' ? 'Current Catalog Rate' : 'Saved Order Rate',
      quantity,
      areaSqFt,
      weightLb,
      pricingBasis: materialCalc.costBasis,
      rate: materialCalc.rate,
      wastePercent: materialCalc.wastePercent,
      metalCost: this.money(materialCalc.cost),
      insulationType: insulationCalc.type,
      insulationThicknessInches: insulationCalc.thicknessInches,
      insulationCost: this.money(insulationCalc.materialCost),
      insulationLaborCost: this.money(insulationCalc.laborCost),
      connectionsCost: this.money(connectionsCost),
      reinforcementCost: this.money(reinforcementCost),
      total: pieceTotal
    };

    return {
      issueList,
      metalCost: this.money(materialCalc.cost),
      insulationMaterialCost: this.money(insulationCalc.materialCost),
      insulationLaborCost: this.money(insulationCalc.laborCost),
      connectionsCost: this.money(connectionsCost),
      reinforcementCost: this.money(reinforcementCost),
      fabricationLaborCost: this.money(fabricationLaborCost),
      directLaborHours: this.money(laborMinutes / 60),
      machineCost,
      breakdown,
      updatedPiece
    };
  }

  private resolveMaterial(catalog: ShopPricingCatalogBundle, piece: FabricationPiece): ShopMaterialCatalogItem | undefined {
    if (piece.materialId) {
      const byId = catalog.materials.find(item => item.id === piece.materialId && item.active !== false);
      if (byId) {
        return byId;
      }
    }

    if (piece.materialCode) {
      const byCode = catalog.materials.find(item => item.code === piece.materialCode && item.active !== false);
      if (byCode) {
        return byCode;
      }
    }

    return catalog.materials.find(item => item.name.toLowerCase() === (piece.material || '').toLowerCase() && item.active !== false)
      || catalog.materials.find(item => item.id === catalog.defaults.defaultMaterialId)
      || catalog.materials.find(item => item.active !== false);
  }

  private resolveMaterialRate(
    catalog: ShopPricingCatalogBundle,
    piece: FabricationPiece,
    material: ShopMaterialCatalogItem | undefined,
    ratePolicy: SyncRatePolicy,
    issueList: PricingIssue[]
  ): MaterialThicknessRate | undefined {
    if (!material) return undefined;

    const pieceLabel = piece.markNumber || piece.fittingName || piece.id;
    const isBoard = this.catalogService.isBoardMaterial(material);
    const hasSavedSnapshot = !!piece.materialThicknessRateId
      && !!(piece.pricingBasisSnapshot || piece.costBasisSnapshot)
      && piece.materialRateSnapshot != null;
    if (ratePolicy === 'use_saved_order_rates' && hasSavedSnapshot) {
      return {
        id: piece.materialThicknessRateId!,
        materialId: material.id,
        materialCode: piece.materialCodeSnapshot || piece.materialCode || material.code,
        gaugeLabel: piece.gauge || null,
        gaugeNumber: piece.gaugeNumberSnapshot ?? this.catalogService.normalizeGaugeNumber(piece.gauge),
        thicknessInches: piece.thicknessInchesSnapshot ?? piece.thicknessInches ?? null,
        weightLbPerSqFt: piece.weightLbPerSqFtSnapshot ?? null,
        pricingBasis: piece.pricingBasisSnapshot || piece.costBasisSnapshot,
        costPerLb: piece.costPerLbSnapshot ?? ((piece.pricingBasisSnapshot || piece.costBasisSnapshot) === 'cost_per_lb' ? piece.materialRateSnapshot : null),
        costPerSqFt: (piece.pricingBasisSnapshot || piece.costBasisSnapshot) === 'cost_per_sq_ft' ? piece.materialRateSnapshot : null,
        costPerSheet: (piece.pricingBasisSnapshot || piece.costBasisSnapshot) === 'cost_per_sheet' ? piece.materialRateSnapshot : null,
        wastePercent: Number(piece.wastePercentSnapshot ?? 0),
        pricingReady: true,
        active: true,
        effectiveDate: piece.materialRateEffectiveDateSnapshot
      };
    }

    const selectedAnyState = piece.materialThicknessRateId
      ? catalog.materialRates.find(rate => rate.id === piece.materialThicknessRateId && rate.materialId === material.id)
      : undefined;

    if (selectedAnyState && selectedAnyState.active === false) {
      issueList.push({
        code: 'MATERIAL_RATE_INACTIVE',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `${material.name} / ${this.materialRateDescriptor(piece, selectedAnyState, isBoard)} is inactive.`
      });
      return undefined;
    }

    // Current-catalog sync first honors an exact stored ID, then canonical legacy fields.
    if (piece.materialThicknessRateId) {
      const selected = catalog.materialRates.find(rate =>
        rate.id === piece.materialThicknessRateId
        && rate.materialId === material.id
        && rate.active !== false
      );
      if (selected) {
        return selected;
      }
    }

    let rate: MaterialThicknessRate | undefined;
    rate = this.catalogService.resolveMaterialRateForPiece(catalog, {
      materialRateId: ratePolicy === 'refresh_with_current_catalog_rates' ? piece.materialThicknessRateId : undefined,
      materialId: material.id,
      materialCode: piece.materialCodeSnapshot || piece.materialCode || material.code,
      materialName: piece.materialNameSnapshot || piece.material,
      gauge: piece.gauge || catalog.defaults.defaultGaugeLabel,
      gaugeNumber: piece.gaugeNumberSnapshot,
      thicknessInches: piece.thicknessInchesSnapshot ?? piece.thicknessInches ?? piece.thickness
    });

    if (isDevMode()) {
      console.debug('[SHOP PIECE RATE LOOKUP]', { pieceId: piece.id, materialId: piece.materialId, materialCode: piece.materialCode, materialRateId: piece.materialThicknessRateId, gauge: piece.gauge, gaugeNumber: piece.gaugeNumberSnapshot, gaugeLabel: piece.gauge, thicknessInches: piece.thicknessInches });
      if (rate) console.debug('[SHOP AVAILABLE RATE]', { rateId: rate.id, materialId: rate.materialId, materialCode: rate.materialCode, gaugeNumber: rate.gaugeNumber, gaugeLabel: rate.gaugeLabel, thicknessInches: rate.thicknessInches, pricingBasis: rate.pricingBasis, costPerLb: rate.costPerLb, active: rate.active, pricingReady: rate.pricingReady });
    }

    if (!rate) {
      const inactiveForMaterial = catalog.materialRates.find(item => {
        if (item.materialId !== material.id || item.active !== false) {
          return false;
        }
        if (isBoard) {
          const targetThickness = Number(piece.thicknessInches ?? piece.thickness ?? 0);
          return targetThickness > 0 ? Number(item.thicknessInches || 0) === targetThickness : true;
        }
        if (!piece.gauge) {
          return true;
        }
        return String(item.gaugeLabel || '').trim().toLowerCase() === String(piece.gauge || '').trim().toLowerCase();
      });

      if (inactiveForMaterial) {
        issueList.push({
          code: 'MATERIAL_RATE_INACTIVE',
          pieceId: piece.id,
          pieceLabel,
          severity: 'error',
          message: `${material.name} / ${this.materialRateDescriptor(piece, inactiveForMaterial, isBoard)} is inactive.`
        });
        return undefined;
      }
    }

    if (!rate) {
      issueList.push({
        code: 'MATERIAL_RATE_MISSING',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `No rate exists for ${material.name} / ${this.materialRateDescriptor(piece, undefined, isBoard)}.`
      });
    }
    return rate;
  }

  private isRateEffectiveForToday(rate: MaterialThicknessRate): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (rate.effectiveDate && rate.effectiveDate > today) {
      return false;
    }
    if (rate.expirationDate && rate.expirationDate < today) {
      return false;
    }
    return true;
  }

  private calculateMetalCost(
    piece: FabricationPiece,
    material: ShopMaterialCatalogItem | undefined,
    rate: MaterialThicknessRate | undefined,
    materialRateReady: boolean,
    areaSqFt: number,
    weightLb: number,
    quantity: number
  ): {
    cost: number;
    costBasis: 'cost_per_lb' | 'cost_per_sq_ft' | 'cost_per_sheet' | 'manual';
    rate: number;
    wastePercent: number;
    materialThicknessRateId?: string;
    gaugeLabel?: string;
    thicknessInches?: number;
    weightLbPerSqFt?: number;
    rateEffectiveDate?: string;
  } {
    const costBasis = material?.pricingBasis ?? (piece.pricingBasisSnapshot || piece.costBasisSnapshot || 'manual');
    const sourceRate = materialRateReady ? this.numberForBasis(rate, costBasis) : 0;
    const wastePercent = Number(rate?.wastePercent ?? piece.wastePercentSnapshot ?? 0);
    const wasteFactor = 1 + wastePercent / 100;

    let cost = 0;

    if (costBasis === 'cost_per_lb') {
      const weightWithWaste = weightLb * wasteFactor;
      cost = weightWithWaste * sourceRate * Math.max(quantity, 0);
    } else if (costBasis === 'cost_per_sq_ft') {
      const areaWithWaste = areaSqFt * wasteFactor;
      cost = areaWithWaste * sourceRate * Math.max(quantity, 0);
    } else if (costBasis === 'cost_per_sheet') {
      const width = Number(rate?.sheetWidthInches || 0);
      const length = Number(rate?.sheetLengthInches || 0);
      const sheetAreaSqFt = width > 0 && length > 0 ? (width * length) / 144 : 0;
      const areaWithWaste = areaSqFt * wasteFactor;
      const requiredSheets = sheetAreaSqFt > 0 ? Math.ceil(areaWithWaste / sheetAreaSqFt) : 0;
      cost = requiredSheets * sourceRate * Math.max(quantity, 0);
    } else {
      cost = Number(piece.materialRateSnapshot || sourceRate || 0) * Math.max(quantity, 0);
    }

    return {
      cost: this.money(cost),
      costBasis,
      rate: this.money(sourceRate),
      wastePercent,
      materialThicknessRateId: rate?.id,
      gaugeLabel: rate?.gaugeLabel || piece.gauge || undefined,
      thicknessInches: this.toOptionalNumber(rate?.thicknessInches),
      weightLbPerSqFt: this.toOptionalNumber(rate?.weightLbPerSqFt),
      rateEffectiveDate: rate?.effectiveDate
    };
  }

  private materialRateDescriptor(piece: FabricationPiece, rate: MaterialThicknessRate | undefined, isBoard: boolean): string {
    if (isBoard) {
      const boardThickness = Number(rate?.thicknessInches ?? piece.thicknessInches ?? piece.thickness ?? 0);
      if (Number.isFinite(boardThickness) && boardThickness > 0) {
        return `${boardThickness} inch`;
      }
      return 'board thickness';
    }

    const gauge = String(rate?.gaugeLabel || piece.gauge || '').trim();
    if (gauge) {
      return gauge;
    }
    return `${piece.gauge || 'gauge'}`;
  }

  private calculateInsulationCost(
    order: FabricationOrder,
    piece: FabricationPiece,
    catalog: ShopPricingCatalogBundle,
    ratePolicy: SyncRatePolicy,
    quantity: number,
    issueList: PricingIssue[]
  ): {
    type?: string;
    thicknessInches?: number;
    materialCost: number;
    laborCost: number;
    insulationSelection?: FabricationPiece['insulation'];
  } {
    const insulation = piece.insulation;
    if (!insulation?.enabled) {
      return { materialCost: 0, laborCost: 0, insulationSelection: insulation };
    }

    const pieceLabel = piece.markNumber || piece.fittingName || piece.id;

    const product = catalog.insulationProducts.find(item => item.id === insulation.insulationProductId);
    if (!product) {
      issueList.push({
        code: 'INSULATION_SELECTION_INCOMPLETE',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Insulation product is missing for ${pieceLabel}.`
      });
      return { materialCost: 0, laborCost: 0, insulationSelection: insulation };
    }

    let rate: InsulationRate | undefined;
    if (ratePolicy === 'use_saved_order_rates' && insulation.insulationRateId) {
      rate = catalog.insulationRates.find(item => item.id === insulation.insulationRateId);
    }
    if (!rate) {
      rate = this.catalogService.resolveInsulationRate(catalog, product.id, insulation.thicknessInches);
    }

    if (!rate && product.pricingBasis !== 'manual') {
      issueList.push({
        code: 'INSULATION_RATE_MISSING',
        pieceId: piece.id,
        pieceLabel,
        severity: 'error',
        message: `Insulation pricing is missing for ${product.name} / ${insulation.thicknessInches || 0} inch.`
      });
    }

    const areaDefault = Number(piece.developedAreaFt2 ?? piece.estimatedAreaFt2 ?? 0);
    const areaSqFt = Number(insulation.insulatedAreaSqFt ?? areaDefault);
    const areaSource = insulation.insulationAreaSource || 'calculated';
    const wastePercent = Number(rate?.wastePercent ?? product.wastePercent ?? insulation.wastePercentSnapshot ?? 0);
    const wasteFactor = 1 + wastePercent / 100;
    const areaWithWaste = areaSqFt * wasteFactor;

    const pricingBasis = product.pricingBasis;
    const costRate = this.resolveInsulationCostRate(pricingBasis, rate, product);
    let materialCost = 0;

    if (pricingBasis === 'cost_per_sq_ft') {
      materialCost = areaWithWaste * costRate * Math.max(quantity, 0);
    } else if (pricingBasis === 'cost_per_roll') {
      const rollWidthFt = Number(product.widthInches || 0) / 12;
      const rollLengthFt = Number(product.rollLengthFeet || 0);
      const rollAreaSqFt = rollWidthFt > 0 && rollLengthFt > 0 ? rollWidthFt * rollLengthFt : 0;
      const requiredRolls = rollAreaSqFt > 0 ? Math.ceil(areaWithWaste / rollAreaSqFt) : 0;
      materialCost = requiredRolls * costRate * Math.max(quantity, 0);
    } else if (pricingBasis === 'cost_per_board') {
      materialCost = areaWithWaste * costRate * Math.max(quantity, 0);
    } else {
      materialCost = Number(insulation.costRateSnapshot || 0) * Math.max(quantity, 0);
    }

    const laborMinutesPerSqFt = Number(rate?.laborMinutesPerSqFt ?? product.laborMinutesPerSqFt ?? insulation.laborMinutesPerSqFtSnapshot ?? 0);
    const insulationLaborMinutes = areaSqFt * laborMinutesPerSqFt * Math.max(quantity, 0);
    const laborCost = (insulationLaborMinutes / 60) * Number(catalog.defaults.defaultShopLaborRate || 0);

    const nextInsulation: FabricationPiece['insulation'] = {
      ...insulation,
      application: insulation.application || (product.insulationType === 'none' ? 'other' : product.insulationType),
      insulationProductId: product.id,
      insulationNameSnapshot: product.name,
      insulationRateId: rate?.id,
      rValue: insulation.rValue || product.rValue,
      thicknessInches: insulation.thicknessInches ?? rate?.thicknessInches ?? product.thicknessInches,
      costBasisSnapshot: pricingBasis,
      costRateSnapshot: costRate,
      wastePercentSnapshot: wastePercent,
      laborMinutesPerSqFtSnapshot: laborMinutesPerSqFt,
      insulationAreaSource: areaSource,
      insulatedAreaSqFt: areaSqFt,
      materialCost: this.money(materialCost),
      laborCost: this.money(laborCost)
    };

    return {
      type: product.name,
      thicknessInches: nextInsulation.thicknessInches,
      materialCost: this.money(materialCost),
      laborCost: this.money(laborCost),
      insulationSelection: nextInsulation
    };
  }

  private calculateConnectionsCost(piece: FabricationPiece, catalog: ShopPricingCatalogBundle, quantity: number): number {
    const b = piece.manufacturingBreakdown;
    if (!b) return 0;

    return this.money(
      ((b.connectionMaterial.tdfLinearFt || 0) * catalog.defaults.connectionRates.tdfPerLinearFt
      + (b.connectionMaterial.tdcLinearFt || 0) * catalog.defaults.connectionRates.tdcPerLinearFt
      + (b.connectionMaterial.slipPieces || 0) * catalog.defaults.connectionRates.slipEach
      + (b.connectionMaterial.drivePieces || 0) * catalog.defaults.connectionRates.driveEach)
      * Math.max(quantity, 0)
    );
  }

  private calculateReinforcementCost(piece: FabricationPiece, catalog: ShopPricingCatalogBundle, quantity: number): number {
    const b = piece.manufacturingBreakdown;
    if (!b) return 0;

    const rates = catalog.defaults.reinforcementRates;
    return this.money(
      ((b.accessories.corners || 0) * rates.cornerEach
      + (b.accessories.screws || 0) * rates.screwEach
      + (b.accessories.cleats || 0) * rates.cleatEach
      + (b.accessories.tieRods || 0) * rates.tieRodEach
      + (b.accessories.gClips || 0) * rates.gClipEach)
      * Math.max(quantity, 0)
    );
  }

  private calculateFabricationLaborCost(piece: FabricationPiece, catalog: ShopPricingCatalogBundle, quantity: number): number {
    const laborMinutes = Number(piece.manualLaborHours != null ? piece.manualLaborHours * 60 : (piece.manufacturingBreakdown?.labor.totalMinutes ?? piece.laborMinutes ?? 0));
    const laborRate = this.laborRates(catalog).loaded;
    return this.money(((laborMinutes / 60) * laborRate) * Math.max(quantity, 0));
  }

  private laborRates(catalog: ShopPricingCatalogBundle): { base: number; burden: number; loaded: number } {
    const settings = catalog.defaults.laborCostSettings;
    const base = Number(settings?.baseLaborRatePerHour ?? 0);
    const burden = Number(settings?.laborBurdenPercent ?? 0);
    const loaded = settings?.rateOrigin === 'configured' && settings.rateMode !== 'LOADED_RATE' && base >= 0
      ? base * (1 + burden / 100)
      : Number(settings?.loadedLaborRatePerHour ?? catalog.defaults.defaultShopLaborRate ?? 0);
    return { base: this.money(base), burden, loaded: this.money(loaded) };
  }

  private calculateMachineCost(piece: FabricationPiece, catalog: ShopPricingCatalogBundle, quantity: number, issues: PricingIssue[], pieceLabel: string): number {
    const operations = piece.machineOperations ?? [];
    if (!operations.length) {
      if (piece.manualMachineMinutes != null && piece.manualMachineMinutes > 0) {
        issues.push({ code: 'MACHINE_ROUTING_MISSING', pieceId: piece.id, pieceLabel, severity: 'error', message: `Select a machine for the manual machine time on ${pieceLabel}.` });
      } else {
        issues.push({ code: 'MACHINE_ROUTING_MISSING', pieceId: piece.id, pieceLabel, severity: 'error', message: `Machine routing has not been configured for ${pieceLabel}.` });
      }
      return 0;
    }
    let total = 0;
    for (const operation of operations) {
      const machine = catalog.machines.find(item => item.id === operation.machineId && item.active !== false);
      const computed = machine && this.catalogService.withComputedMachineRate(machine, catalog.defaults.machineEnergySettings?.electricityRatePerKwh);
      if (!computed?.pricingReady) {
        issues.push({ code: 'MACHINE_RATE_MISSING', pieceId: piece.id, pieceLabel, severity: 'error', message: `Machine hourly rate is incomplete for ${machine?.name || operation.machineId}.` });
        continue;
      }
      const minutes = Number(operation.setupMinutes || 0) + Number(operation.runMinutesPerPiece || 0) * Math.max(quantity, 0);
      total += (minutes / 60) * Number(computed.calculatedMachineRatePerHour || 0);
    }
    return this.money(total);
  }

  private numberForBasis(rate: MaterialThicknessRate | undefined, basis: 'cost_per_lb' | 'cost_per_sq_ft' | 'cost_per_sheet' | 'manual'): number {
    if (!rate) return 0;
    if (basis === 'cost_per_lb') return Number(rate.costPerLb || 0);
    if (basis === 'cost_per_sq_ft') return Number(rate.costPerSqFt || 0);
    if (basis === 'cost_per_sheet') return Number(rate.costPerSheet || 0);
    return Number(rate.costPerSqFt || rate.costPerLb || rate.costPerSheet || 0);
  }

  private resolveInsulationCostRate(
    basis: ShopInsulationProduct['pricingBasis'],
    rate: InsulationRate | undefined,
    product: ShopInsulationProduct
  ): number {
    if (basis === 'cost_per_sq_ft') return Number(rate?.costPerSqFt ?? product.costRate ?? 0);
    if (basis === 'cost_per_roll') return Number(rate?.costPerRoll ?? product.costRate ?? 0);
    if (basis === 'cost_per_board') return Number(rate?.costPerBoard ?? product.costRate ?? 0);
    return Number(product.costRate ?? 0);
  }

  private deduplicateIssues(issues: PricingIssue[]): PricingIssue[] {
    const result: PricingIssue[] = [];
    const materialGroups = new Map<string, { issue: PricingIssue; count: number }>();
    for (const issue of issues) {
      if (!issue.code.startsWith('MATERIAL_RATE_')) {
        result.push(issue);
        continue;
      }
      const key = `${issue.code}|${issue.message}`;
      const existing = materialGroups.get(key);
      if (existing) existing.count += 1;
      else materialGroups.set(key, { issue, count: 1 });
    }
    for (const { issue, count } of materialGroups.values()) {
      result.push(count > 1 ? { ...issue, pieceId: undefined, pieceLabel: undefined, message: `${issue.message} Affects ${count} pieces.` } : issue);
    }
    return result;
  }

  private money(value: number): number {
    return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
  }

  private toOptionalNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') {
      return undefined;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
}

function rateToMm(thicknessInches?: number): number | undefined {
  if (thicknessInches == null || !Number.isFinite(thicknessInches)) {
    return undefined;
  }
  return Math.round(thicknessInches * 25.4 * 1000) / 1000;
}
