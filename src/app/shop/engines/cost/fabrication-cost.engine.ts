import { Injectable } from '@angular/core';
import { FabricationPiece } from '../../models/shop.models';
import { ShopPriceSnapshot } from '../../models/domain.models';
import { DEFAULT_SHOP_PRICE_SNAPSHOT } from '../../libraries/pricing/default-shop-pricing';
import { DEFAULT_SHOP_PRICING_CATALOG } from '../../libraries/pricing/default-shop-pricing-catalog';
import { MaterialPricingBasis } from '../../models/pricing-catalog.models';

export interface FabricationCostSummary {
  sheetMaterialCost: number;
  connectionMaterialCost: number;
  accessoryCost: number;
  laborCost: number;
  machineCost: number;
  manufacturingCost: number;
  wasteCost: number;
  subtotalWithWaste: number;
  overheadCost: number;
  profitCost: number;
  taxCost: number;
  finalFabricationPrice: number;
  currency: string;
  snapshot: ShopPriceSnapshot;
}

@Injectable({ providedIn: 'root' })
export class FabricationCostEngine {
  summarize(pieces: FabricationPiece[], snapshot: ShopPriceSnapshot = DEFAULT_SHOP_PRICE_SNAPSHOT): FabricationCostSummary {
    let sheetMaterialCost = 0;
    let connectionMaterialCost = 0;
    let accessoryCost = 0;
    let laborCost = 0;
    let machineCost = 0;

    for (const piece of pieces) {
      const b = piece.manufacturingBreakdown;
      if (!b) continue;

      const materialKey = `${piece.material}:${piece.gauge}`;
      const materialUnitPrice = this.resolveMaterialUnitPrice(piece, materialKey, snapshot);
      const materialBasis = this.resolveMaterialBasis(piece);
      const wastePercent = this.resolveWastePercent(piece, snapshot.wastePercent);
      const wasteFactor = 1 + wastePercent / 100;

      if (materialBasis === 'cost_per_lb') {
        sheetMaterialCost += (b.weight.sheetMetalLb || 0) * wasteFactor * materialUnitPrice;
      } else if (materialBasis === 'cost_per_sq_ft') {
        sheetMaterialCost += (b.developedAreaFt2 || b.sheetMetalFt2 || 0) * wasteFactor * materialUnitPrice;
      } else if (materialBasis === 'cost_per_sheet') {
        const sheetWidth = piece.materialRateAudit?.materialThicknessRateId
          ? this.sheetWidthFromCatalog(piece.materialRateAudit.materialThicknessRateId)
          : 0;
        const sheetLength = piece.materialRateAudit?.materialThicknessRateId
          ? this.sheetLengthFromCatalog(piece.materialRateAudit.materialThicknessRateId)
          : 0;
        const sheetAreaSqFt = sheetWidth > 0 && sheetLength > 0 ? (sheetWidth * sheetLength) / 144 : 0;
        const areaWithWaste = (b.developedAreaFt2 || b.sheetMetalFt2 || 0) * wasteFactor;
        const requiredSheets = sheetAreaSqFt > 0 ? Math.ceil(areaWithWaste / sheetAreaSqFt) : 0;
        sheetMaterialCost += requiredSheets * materialUnitPrice;
      } else {
        sheetMaterialCost += piece.materialCost || 0;
      }

      connectionMaterialCost += (b.connectionMaterial.tdfLinearFt || 0) * (snapshot.connectionPrices['TDF'] ?? 0);
      connectionMaterialCost += (b.connectionMaterial.tdcLinearFt || 0) * (snapshot.connectionPrices['TDC'] ?? 0);
      connectionMaterialCost += (b.connectionMaterial.slipPieces || 0) * (snapshot.connectionPrices['Slip'] ?? 0);
      connectionMaterialCost += (b.connectionMaterial.drivePieces || 0) * (snapshot.connectionPrices['Drive'] ?? 0);

      accessoryCost += (b.accessories.corners || 0) * (snapshot.accessoryPrices['corner'] ?? 0);
      accessoryCost += (b.accessories.screws || 0) * (snapshot.accessoryPrices['screw'] ?? 0);
      accessoryCost += (b.accessories.cleats || 0) * (snapshot.accessoryPrices['cleat'] ?? 0);
      accessoryCost += (b.accessories.tieRods || 0) * (snapshot.accessoryPrices['tieRod'] ?? 0);
      accessoryCost += (b.accessories.gClips || 0) * (snapshot.accessoryPrices['gClip'] ?? 0);

      laborCost += ((b.labor.totalMinutes || 0) / 60) * (snapshot.laborRates['fabrication'] ?? 0);
    }

    const manufacturingCost = sheetMaterialCost + connectionMaterialCost + accessoryCost + laborCost + machineCost;
    const wasteCost = manufacturingCost * (snapshot.wastePercent / 100);
    const subtotalWithWaste = manufacturingCost + wasteCost;
    const overheadCost = subtotalWithWaste * (snapshot.overheadPercent / 100);
    const afterOverhead = subtotalWithWaste + overheadCost;
    const profitCost = afterOverhead * (snapshot.profitPercent / 100);
    const afterProfit = afterOverhead + profitCost;
    const taxCost = afterProfit * (snapshot.taxPercent / 100);
    const finalFabricationPrice = afterProfit + taxCost;

    return {
      sheetMaterialCost: this.money(sheetMaterialCost),
      connectionMaterialCost: this.money(connectionMaterialCost),
      accessoryCost: this.money(accessoryCost),
      laborCost: this.money(laborCost),
      machineCost: this.money(machineCost),
      manufacturingCost: this.money(manufacturingCost),
      wasteCost: this.money(wasteCost),
      subtotalWithWaste: this.money(subtotalWithWaste),
      overheadCost: this.money(overheadCost),
      profitCost: this.money(profitCost),
      taxCost: this.money(taxCost),
      finalFabricationPrice: this.money(finalFabricationPrice),
      currency: snapshot.currency,
      snapshot
    };
  }

  private money(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private resolveMaterialBasis(piece: FabricationPiece): MaterialPricingBasis {
    if (piece.costBasisSnapshot) {
      return piece.costBasisSnapshot;
    }

    const materialId = piece.materialId;
    if (materialId) {
      const material = DEFAULT_SHOP_PRICING_CATALOG.materials.find(item => item.id === materialId);
      if (material?.pricingBasis) {
        return material.pricingBasis;
      }
    }

    return 'cost_per_lb';
  }

  private resolveMaterialUnitPrice(piece: FabricationPiece, legacyMaterialKey: string, snapshot: ShopPriceSnapshot): number {
    if (typeof piece.materialRateSnapshot === 'number' && Number.isFinite(piece.materialRateSnapshot)) {
      return piece.materialRateSnapshot;
    }

    const materialId = piece.materialId;
    const gauge = piece.gauge;
    if (materialId) {
      const catalogRate = DEFAULT_SHOP_PRICING_CATALOG.materialRates.find(rate => rate.materialId === materialId && (!rate.gaugeLabel || rate.gaugeLabel === gauge));
      if (catalogRate) {
        const basis = this.resolveMaterialBasis(piece);
        if (basis === 'cost_per_lb') return Number(catalogRate.costPerLb || 0);
        if (basis === 'cost_per_sq_ft') return Number(catalogRate.costPerSqFt || 0);
        if (basis === 'cost_per_sheet') return Number(catalogRate.costPerSheet || 0);
      }
    }

    return snapshot.materialPrices[legacyMaterialKey] ?? 0;
  }

  private resolveWastePercent(piece: FabricationPiece, fallback: number): number {
    if (typeof piece.wastePercentSnapshot === 'number' && Number.isFinite(piece.wastePercentSnapshot)) {
      return piece.wastePercentSnapshot;
    }
    return fallback;
  }

  private sheetWidthFromCatalog(rateId: string): number {
    const rate = DEFAULT_SHOP_PRICING_CATALOG.materialRates.find(item => item.id === rateId);
    return Number(rate?.sheetWidthInches || 0);
  }

  private sheetLengthFromCatalog(rateId: string): number {
    const rate = DEFAULT_SHOP_PRICING_CATALOG.materialRates.find(item => item.id === rateId);
    return Number(rate?.sheetLengthInches || 0);
  }
}
