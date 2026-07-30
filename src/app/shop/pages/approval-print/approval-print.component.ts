import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectorRef, Component, Inject, OnDestroy, OnInit, PLATFORM_ID, isDevMode } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { GeneratedPreviewComponent } from '../../components/generated-preview/generated-preview.component';
import { FabricationOrder, FabricationPiece } from '../../models/shop.models';
import { FabricationCostEngine } from '../../engines/cost/fabrication-cost.engine';
import { OrderStoreService } from '../../services/order-store.service';

interface ApprovalPrintItem {
  signature: string;
  piece: FabricationPiece;
  quantity: number;
  totalAreaFt2: number;
  totalWeightLb: number;
}

type ApprovalDecisionStatus = 'Draft' | 'Pending Approval' | 'Changes Requested' | 'Approved' | 'Rejected' | 'Superseded';
type ProductionReadinessStatus = 'Not Ready' | 'Ready for Production' | 'In Production' | 'Completed';

interface CustomerPricingSummary {
  materials: number;
  insulation: number;
  fabricationLabor: number;
  machines: number;
  connections: number;
  reinforcement: number;
  packaging: number;
  profitAmount: number;
  deliveryOther: number;
  subtotal: number;
  salesTax: number;
  finalApprovedPrice: number;
  currency: string;
  taxRatePercent: number;
}

@Component({
  selector: 'app-shop-approval-print',
  standalone: true,
  imports: [CommonModule, GeneratedPreviewComponent],
  templateUrl: './approval-print.component.html',
  styleUrl: './approval-print.component.scss'
})
export class ShopApprovalPrintComponent implements OnInit, OnDestroy {
  private readonly isBrowser: boolean;

  readonly printItemsPerPage = 4;
  readonly fallbackPrintItemsPerPage = 2;

  order: FabricationOrder | null = null;
  pieces: FabricationPiece[] = [];
  printItems: ApprovalPrintItem[] = [];
  printPages: ApprovalPrintItem[][] = [];
  currentItemsPerPage = this.printItemsPerPage;
  totalQuantity = 0;
  pricingSummary: CustomerPricingSummary | null = null;
  preparedDate = '';
  validThrough = '';
  approvalDocumentTitle = 'FABRICATION APPROVAL & PRICING AGREEMENT';
  approvalRevision = 1;
  pricingRevision = 1;
  approvalStatus: ApprovalDecisionStatus = 'Draft';
  productionStatus: ProductionReadinessStatus = 'Not Ready';
  showPricingBreakdownToCustomer = true;
  estimatedLeadTime = 'TBD';
  paymentTerms = 'Net 30';
  loading = true;
  errorMessage = '';

  constructor(
    private readonly route: ActivatedRoute,
    private readonly orderStore: OrderStoreService,
    private readonly costEngine: FabricationCostEngine,
    private readonly cdr: ChangeDetectorRef,
    @Inject(DOCUMENT) private readonly document: Document,
    @Inject(PLATFORM_ID) platformId: object
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  async ngOnInit(): Promise<void> {
    if (!this.isBrowser) {
      return;
    }

    const orderId = this.route.snapshot.paramMap.get('orderId');
    if (!orderId) {
      this.errorMessage = 'Order ID is missing.';
      this.loading = false;
      return;
    }

    this.document.body.classList.add('shop-approval-printing');

    try {
      const order = await firstValueFrom(this.orderStore.get(orderId));
      if (!order) {
        this.errorMessage = `Fabrication order ${orderId} was not found.`;
        return;
      }

      this.order = order;
      this.pieces = [...(order.pieces ?? [])];
      this.approvalRevision = this.readNumber(order, 'approvalRevision', Math.max(1, (order.revision ?? 0) + 1));
      this.pricingRevision = this.readNumber(order, 'pricingRevision', this.approvalRevision);
      this.approvalStatus = this.resolveApprovalStatus(order.status, this.readString(order, 'approvalStatus'));
      this.productionStatus = this.resolveProductionStatus(order.status, this.readString(order, 'productionStatus'));
      this.preparedDate = this.formatDate(new Date().toISOString());
      this.validThrough = this.formatDate(this.addDaysIso(new Date(), 14));
      this.showPricingBreakdownToCustomer = this.readBoolean(order, 'showPricingBreakdownToCustomer', true);
      this.estimatedLeadTime = this.readString(order, 'estimatedLeadTime', 'To be confirmed at approval');
      this.paymentTerms = this.readString(order, 'paymentTerms', 'Net 30');

      if (!this.pieces.length) {
        this.errorMessage = 'This order has no pieces to print.';
        return;
      }

      this.printItems = this.groupIdenticalFabricationPieces(this.pieces);
      this.rebuildPrintPages(this.printItemsPerPage);
      this.totalQuantity = this.printItems.reduce((sum, item) => sum + item.quantity, 0);
      this.pricingSummary = this.buildPricingSummary(order, this.pieces);

      if (!this.printPages.length) {
        this.errorMessage = 'This order has no printable groups.';
        return;
      }

      if (isDevMode()) {
        console.debug('[SHOP PRINT GROUPING]', {
          orderId: order.id,
          originalPieces: this.pieces.length,
          groupedConfigurations: this.printItems.length,
          totalQuantity: this.totalQuantity,
          printPages: this.printPages.length,
          cardsPerPage: this.currentItemsPerPage
        });

        console.table(
          this.printItems.map((item, index) => ({
            index,
            fitting: item.piece.fittingName,
            quantity: item.quantity,
            width: this.getDimension(item.piece, 'width'),
            height: this.getDimension(item.piece, 'height'),
            length: this.getDimension(item.piece, 'length'),
            inlet: item.piece.inletConnection,
            outlet: item.piece.outletConnection
          }))
        );
      }

      this.loading = false;
      this.cdr.detectChanges();

      const layoutResult = await this.prepareFittedLayout();
      if (!layoutResult) {
        return;
      }

      const { pages, cards, fitDiagnostics } = layoutResult;

      console.debug('[SHOP PRINT DIAGNOSTIC]', {
        firestorePieces: this.pieces.length,
        groupedConfigurations: this.printItems.length,
        totalQuantity: this.totalQuantity,
        domPages: pages.length,
        domCards: cards.length,
        expectedPages: this.documentPageCount,
        cardsPerPage: this.currentItemsPerPage,
        documentHeight: this.document.documentElement.scrollHeight,
        bodyHeight: this.document.body.scrollHeight
      });

      console.table(
        pages.map((page, index) => {
          const rect = page.getBoundingClientRect();
          const styles = getComputedStyle(page);
          return {
            index,
            pageIndex: page.dataset['pageIndex'] || page.dataset['pageType'] || 'unknown',
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
            position: styles.position,
            display: styles.display,
            overflow: styles.overflow
          };
        })
      );

      console.table(fitDiagnostics);

      if (pages.length !== this.documentPageCount) {
        console.error('[SHOP PRINT] DOM page count does not match grouped page count. Printing aborted.');
        this.errorMessage = 'Print layout page count mismatch. Try again.';
        this.cdr.detectChanges();
        return;
      }

      if (fitDiagnostics.some(row => !row.fits)) {
        console.error('[SHOP PRINT] Card content exceeds printable area', fitDiagnostics);
        this.errorMessage = 'Print card content exceeds page size. Adjust layout and retry.';
        this.cdr.detectChanges();
        return;
      }

      console.debug('[SHOP PRINT READY]', {
        pieces: this.pieces.length,
        groupedConfigurations: this.printItems.length,
        pages: pages.length,
        cards: cards.length,
        cardsPerPage: this.currentItemsPerPage
      });

      window.addEventListener('afterprint', () => {
        this.document.body.classList.remove('shop-approval-printing');
        window.close();
      }, { once: true });

      window.print();
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) {
      return;
    }
    this.document.body.classList.remove('shop-approval-printing');
  }

  trackPage(index: number): number {
    return index;
  }

  trackPrintItem(index: number, item: ApprovalPrintItem): string {
    return `${item.signature}-${index}`;
  }

  itemNumber(pageIndex: number, itemIndex: number): number {
    return pageIndex * this.currentItemsPerPage + itemIndex + 1;
  }

  get documentPageCount(): number {
    return this.printPages.length + 1;
  }

  get pricingPageNumber(): number {
    return this.printPages.length + 1;
  }

  private getDimension(piece: FabricationPiece, key: string): number {
    const dimensions = piece.dimensions ?? {};
    const fallbackKey = key === 'width' ? 'widthA' : key === 'height' ? 'heightA' : key;
    const raw = dimensions[key] ?? dimensions[fallbackKey] ?? 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private normalizeScalar(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }

    if (typeof value === 'number') {
      return Number.isFinite(value) ? value.toString() : '';
    }

    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }

    if (typeof value === 'string') {
      return value.trim().toLowerCase();
    }

    if (Array.isArray(value)) {
      return value.map(item => this.normalizeScalar(item)).join('|');
    }

    if (typeof value === 'object') {
      const pairs = Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${this.normalizeScalar(v)}`);
      return pairs.join(',');
    }

    return String(value);
  }

  private createManufacturingSignature(piece: FabricationPiece): string {
    const dimensions = Object.entries(piece.dimensions ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}:${this.normalizeScalar(value)}`)
      .join('|');

    const signatureData = {
      fittingName: piece.fittingName,
      fittingId: piece.fittingId,
      builderKind: piece.builderKind,
      category: piece.category,
      variant: piece.variant,
      horizontalDirection: piece.horizontalDirection,
      verticalDirection: piece.verticalDirection,
      dimensions,
      gauge: piece.gauge,
      material: piece.material,
      constructionType: piece.constructionType,
      inletConnection: piece.inletConnection,
      outletConnection: piece.outletConnection,
      pressureClass: piece.pressureClass,
      pressureMode: piece.pressureMode,
      ductConstructionClass: piece.ductConstructionClass,
      reinforcementClass: piece.reinforcementClass,
      jointType: piece.jointType,
      seamType: piece.seamType,
      reinforcementRequired: piece.reinforcementRequired,
      reinforcementType: piece.reinforcementType,
      reinforcementSize: piece.reinforcementSize,
      reinforcementSpacing: piece.reinforcementSpacing,
      reinforcementQty: piece.reinforcementQty,
      tieRodQty: piece.tieRodQty,
      reinforcementNote: piece.reinforcementNote,
      connectionNote: piece.connectionNote,
      notes: piece.notes,
      shopNotes: piece.shopNotes,
      productionNotes: piece.productionNotes,
      supportNote: piece.supportNote,
      smacnaNotes: piece.smacnaNotes
    };

    return Object.entries(signatureData)
      .map(([key, value]) => `${key}:${this.normalizeScalar(value)}`)
      .join(';');
  }

  private groupIdenticalFabricationPieces(pieces: readonly FabricationPiece[]): ApprovalPrintItem[] {
    const grouped = new Map<string, ApprovalPrintItem>();

    for (const piece of pieces) {
      const signature = this.createManufacturingSignature(piece);
      const pieceQuantity = Number.isFinite(piece.quantity) && piece.quantity > 0 ? piece.quantity : 1;
      const pieceArea = (piece.estimatedAreaFt2 ?? 0) * pieceQuantity;
      const pieceWeight = (piece.estimatedWeightLb ?? 0) * pieceQuantity;

      const existing = grouped.get(signature);
      if (existing) {
        existing.quantity += pieceQuantity;
        existing.totalAreaFt2 += pieceArea;
        existing.totalWeightLb += pieceWeight;
        continue;
      }

      grouped.set(signature, {
        signature,
        piece: { ...piece },
        quantity: pieceQuantity,
        totalAreaFt2: pieceArea,
        totalWeightLb: pieceWeight
      });
    }

    return Array.from(grouped.values());
  }

  private chunkItems<T>(items: readonly T[], pageSize: number): T[][] {
    const pages: T[][] = [];
    for (let index = 0; index < items.length; index += pageSize) {
      pages.push(items.slice(index, index + pageSize));
    }
    return pages;
  }

  private rebuildPrintPages(itemsPerPage: number): void {
    this.currentItemsPerPage = itemsPerPage;
    this.printPages = this.chunkItems(this.printItems, itemsPerPage);
  }

  private buildPricingSummary(order: FabricationOrder, pieces: FabricationPiece[]): CustomerPricingSummary {
    const computed = this.costEngine.summarize(pieces);
    const storedPricing = order.pricing;
    const deliveryCost = storedPricing?.deliveryCost ?? this.readNumber(order, 'deliveryCost', 0);
    const otherCharges = storedPricing?.otherCharges ?? this.readNumber(order, 'otherCharges', 0);
    const deliveryOther = this.money(deliveryCost + otherCharges);

    const materials = this.money(
      storedPricing?.materialCost
      ?? computed.sheetMaterialCost
    );
    const fabricationLabor = this.money(
      storedPricing?.fabricationLaborCost ?? computed.laborCost
    );
    const salesTax = this.money(storedPricing?.customerSalesTax ?? computed.taxCost);

    const computedFinal = this.money(computed.finalFabricationPrice + deliveryOther);
    const storedFinal = this.money(
      storedPricing?.customerFinalApprovedPrice
      ?? this.readNumber(order, 'finalFabricationPrice', 0)
    );
    const finalApprovedPrice = storedFinal > 0 ? storedFinal : computedFinal;
    const subtotal = this.money(storedPricing?.customerSubtotal ?? (finalApprovedPrice - salesTax));

    return {
      materials,
      insulation: this.money(storedPricing?.insulationMaterialCost ?? 0),
      fabricationLabor,
      machines: this.money(storedPricing?.machineCost ?? 0),
      connections: this.money(storedPricing?.connectionsCost ?? 0),
      reinforcement: this.money(storedPricing?.reinforcementCost ?? 0),
      packaging: this.money(storedPricing?.packagingCost ?? 0),
      profitAmount: this.money(storedPricing?.profitAmount ?? 0),
      deliveryOther,
      subtotal,
      salesTax,
      finalApprovedPrice,
      currency: computed.currency,
      taxRatePercent: storedPricing?.taxRatePercent ?? computed.snapshot.taxPercent
    };
  }

  private async prepareFittedLayout(): Promise<{
    pages: HTMLElement[];
    cards: HTMLElement[];
    fitDiagnostics: Array<{ index: number; signature: string; clientHeight: number; scrollHeight: number; fits: boolean }>;
  } | null> {
    const densityCandidates = [this.printItemsPerPage, this.fallbackPrintItemsPerPage]
      .filter((value, index, all) => value > 0 && all.indexOf(value) === index);

    for (const density of densityCandidates) {
      if (this.currentItemsPerPage !== density) {
        this.rebuildPrintPages(density);
        this.cdr.detectChanges();
      }

      try {
        await this.waitForPrintPages(this.documentPageCount);
      } catch (error) {
        console.error('[SHOP PRINT] Layout wait failed', error);
        this.errorMessage = 'Print layout is not ready. Try again.';
        this.cdr.detectChanges();
        return null;
      }

      const pages = Array.from(this.document.querySelectorAll<HTMLElement>('.approval-print-page'));
      const cards = Array.from(this.document.querySelectorAll<HTMLElement>('.approval-item-card'));
      const fitDiagnostics = cards.map((card, index) => ({
        index,
        signature: card.dataset['signature'] || '',
        clientHeight: card.clientHeight,
        scrollHeight: card.scrollHeight,
        fits: card.scrollHeight <= card.clientHeight + 2
      }));

      const pageCountMatches = pages.length === this.documentPageCount;
      const fitsAll = fitDiagnostics.every(row => row.fits);

      if (pageCountMatches && fitsAll) {
        return { pages, cards, fitDiagnostics };
      }

      if (!fitsAll && density === this.printItemsPerPage) {
        console.warn('[SHOP PRINT] Switching to fallback density', {
          fromCardsPerPage: this.printItemsPerPage,
          toCardsPerPage: this.fallbackPrintItemsPerPage
        });
      }
    }

    this.errorMessage = 'Print layout exceeds page size. Reduced density still overflows.';
    this.cdr.detectChanges();
    return null;
  }

  private resolveApprovalStatus(orderStatus: string, explicitStatus: string): ApprovalDecisionStatus {
    const normalizedExplicit = explicitStatus.trim();
    if (this.isApprovalStatus(normalizedExplicit)) {
      return normalizedExplicit;
    }
    if (orderStatus === 'Approved') {
      return 'Approved';
    }
    if (orderStatus === 'Pending Approval' || orderStatus === 'Submitted') {
      return 'Pending Approval';
    }
    return 'Draft';
  }

  private resolveProductionStatus(orderStatus: string, explicitStatus: string): ProductionReadinessStatus {
    const normalizedExplicit = explicitStatus.trim();
    if (this.isProductionStatus(normalizedExplicit)) {
      return normalizedExplicit;
    }
    if (orderStatus === 'In Production' || orderStatus === 'Production') {
      return 'In Production';
    }
    if (orderStatus === 'Completed') {
      return 'Completed';
    }
    if (orderStatus === 'Approved') {
      return 'Ready for Production';
    }
    return 'Not Ready';
  }

  private isApprovalStatus(value: string): value is ApprovalDecisionStatus {
    return value === 'Draft'
      || value === 'Pending Approval'
      || value === 'Changes Requested'
      || value === 'Approved'
      || value === 'Rejected'
      || value === 'Superseded';
  }

  private isProductionStatus(value: string): value is ProductionReadinessStatus {
    return value === 'Not Ready'
      || value === 'Ready for Production'
      || value === 'In Production'
      || value === 'Completed';
  }

  private addDaysIso(date: Date, days: number): string {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + days);
    return copy.toISOString();
  }

  private formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
  }

  formatMoney(value: number, currency: string): string {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value || 0);
  }

  private readString<T extends object>(source: T, key: string, fallback = ''): string {
    const value = (source as Record<string, unknown>)[key];
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  private readNumber<T extends object>(source: T, key: string, fallback = 0): number {
    const value = (source as Record<string, unknown>)[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private readBoolean<T extends object>(source: T, key: string, fallback: boolean): boolean {
    const value = (source as Record<string, unknown>)[key];
    return typeof value === 'boolean' ? value : fallback;
  }

  private money(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private async waitForPrintPages(expectedPages: number, attempts = 20): Promise<void> {
    for (let attempt = 0; attempt < attempts; attempt++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

      const actualPages = this.document.querySelectorAll('.approval-print-page').length;
      if (actualPages === expectedPages) {
        return;
      }
    }

    const found = this.document.querySelectorAll('.approval-print-page').length;
    throw new Error(`Expected ${expectedPages} print pages, but found ${found}.`);
  }
}
