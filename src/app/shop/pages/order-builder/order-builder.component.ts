import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, Inject, OnDestroy, PLATFORM_ID, isDevMode } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { FittingLibraryService } from '../../services/fitting-library.service';
import { OrderStoreService } from '../../services/order-store.service';
import { ConnectionType, ConstructionType, DuctReinforcementType, FabricationOrder, FabricationOrderPricing, FabricationPiece, FittingDefinition, HorizontalDirection, PressureMode, VerticalDirection } from '../../models/shop.models';
import { GeneratedPreviewComponent } from '../../components/generated-preview/generated-preview.component';
import { ShopSelectComponent, ShopSelectOption } from '../../components/shop-select/shop-select.component';
import { WeightCalculationService } from '../../services/weight-calculation.service';
import { FabricationCostEngine } from '../../engines/cost/fabrication-cost.engine';
import { RectangularDuctSmacnaService } from '../../services/rectangular-duct-smacna.service';
import { PressureClass, SeamType } from '../../models/smacna.models';
import { ClientsService, ClientItem } from '../../../features/dashboard/pages/construction/bids/clients.service';
import { ShopPricingAdminService, ShopPricingPermissions } from '../../../core/services/shop-pricing-admin.service';
import { Subscription } from 'rxjs';
import {
  ShopPricingCatalogBundle,
  ShopMaterialCatalogItem,
  MaterialThicknessRate,
  ShopInsulationProduct,
  InsulationRate,
  SyncRatePolicy
} from '../../models/pricing-catalog.models';
import { ShopPricingCatalogService } from '../../services/shop-pricing-catalog.service';
import { FabricationCostCalculationService } from '../../services/fabrication-cost-calculation.service';
import { DEFAULT_SHOP_PRICING_CATALOG } from '../../libraries/pricing/default-shop-pricing-catalog';

type ShopWorkspaceTab =
  | 'builder'
  | 'pricing'
  | 'approval'
  | 'internal-report'
  | 'production';

@Component({
  selector: 'app-order-builder',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatButtonModule, MatCardModule, MatDividerModule, MatFormFieldModule, MatIconModule, MatInputModule, MatListModule, MatSnackBarModule, MatTooltipModule, GeneratedPreviewComponent, ShopSelectComponent],
  templateUrl: './order-builder.component.html',
  styleUrl: './order-builder.component.scss'
})
export class OrderBuilderComponent {
  private readonly isBrowser: boolean;

  private readonly reinforcementRequiredValues = ['Pending Calculation', 'Yes', 'No'] as const;
  private readonly reinforcementTypeValues = ['Pending Calculation', 'None', 'External Reinforcement', 'Internal Tie Rods', 'Both', 'Custom'] as const;

  readonly workspaceTabs: ReadonlyArray<{ key: ShopWorkspaceTab; label: string }> = [
    { key: 'builder', label: 'Builder' },
    { key: 'pricing', label: 'Pricing' },
    { key: 'approval', label: 'Approval Preview' },
    { key: 'internal-report', label: 'Internal Shop Report' },
    { key: 'production', label: 'Production' }
  ];
  activeWorkspaceTab: ShopWorkspaceTab = 'builder';
  activeRectTechnicalSection: 'smacnaPressure' | 'reinforcement' | 'shopRequirements' = 'smacnaPressure';
  showManualOverride = false;
  pricingSaveError = '';
  showCostCalculationDetails = false;

  readonly pricingPermissions = {
    viewPricing: true,
    editPricing: true,
    overridePricing: true,
    viewInternalCosts: true
  };

  pricingCatalog: ShopPricingCatalogBundle = { ...DEFAULT_SHOP_PRICING_CATALOG };
  pricingCatalogLoading = true;
  pricingCatalogLoadError = '';
  catalogSyncIssueCount = 0;
  canOpenPricingConfig = false;

  private readonly subscriptions = new Subscription();

  insulationEnabled = false;
  insulationProductId = '';
  insulationThicknessInches?: number;
  insulationApplication: 'internal' | 'external' | 'board' | 'other' = 'internal';
  insulationAreaSource: 'calculated' | 'manual' = 'calculated';
  manualInsulationAreaSqFt?: number;
  manualInsulationAreaReason = '';
  isEditingOrderInfo = false;
  orderInfoDraft: {
    projectName: string;
    customerId: string;
    customerName: string;
    requestedBy: string;
    dateRequired: string;
  } = {
    projectName: '',
    customerId: '',
    customerName: '',
    requestedBy: '',
    dateRequired: ''
  };

  categories = this.library.categories;
  category = 'Ducts';
  query = '';
  selected!: FittingDefinition;

  readonly librarySections = [
    {
      section: 'DUCTS',
      families: [
        { key: 'Ducts', label: 'Ducts' }
      ]
    },
    {
      section: 'FITTINGS',
      families: [
        { key: 'Elbows', label: 'Elbows' },
        { key: 'Transitions', label: 'Transitions' },
        { key: 'Offsets', label: 'Offsets' },
        { key: 'Branches', label: 'Branches' },
        { key: 'Take Offs', label: 'Take Offs' }
      ]
    },
    {
      section: 'TERMINALS / BOOTS',
      families: [
        { key: 'Boots', label: 'Boots' },
        { key: 'Boxes', label: 'Boxes' },
        { key: 'End Pieces', label: 'End Pieces' }
      ]
    },
    {
      section: 'HARDWARE / ACCESSORIES',
      families: [
        { key: 'Connections', label: 'Connections' },
        { key: 'Dampers', label: 'Dampers' },
        { key: 'Access', label: 'Access' },
        { key: 'Turning Devices', label: 'Turning Devices' },
        { key: 'Accessories', label: 'Accessories' },
        { key: 'Specialty', label: 'Specialty' }
      ]
    }
  ];

  expandedSections: Record<string, boolean> = {
    'DUCTS': true,
    'FITTINGS': false,
    'TERMINALS / BOOTS': false,
    'HARDWARE / ACCESSORIES': false
  };

  ductUses = ['Duct', 'Sleeve', 'Cut Piece'];
  selectedDuctUse = 'Duct';

  // Independent alignment controls for horizontal and vertical axes
  horizontalAlignments: Array<'Centered' | 'Flat Left' | 'Flat Right' | 'Offset Left' | 'Offset Right'> = [
    'Centered',
    'Flat Left',
    'Flat Right',
    'Offset Left',
    'Offset Right'
  ];

  verticalAlignments: Array<'Centered' | 'Flat Top' | 'Flat Bottom' | 'Offset Up' | 'Offset Down'> = [
    'Centered',
    'Flat Top',
    'Flat Bottom',
    'Offset Up',
    'Offset Down'
  ];

  gauges: string[] = [];
  materialId = '';
  materialRateId = '';
  connectionTypes: ConnectionType[] = ['TDF', 'TDC', 'S&D', 'Slip', 'Drive', 'Raw Edge', 'Custom'];

  get ductUseOptions(): ShopSelectOption[] {
    return this.ductUses.map(value => ({ value, label: value }));
  }

  get horizontalAlignmentOptions(): ShopSelectOption[] {
    return this.horizontalAlignments.map(value => ({ value, label: value }));
  }

  get verticalAlignmentOptions(): ShopSelectOption[] {
    return this.verticalAlignments.map(value => ({ value, label: value }));
  }

  get gaugeOptions(): ShopSelectOption[] {
    if (!this.materialId) {
      return [];
    }

    return this.currentMaterialRates
      .map(rate => {
        const label = this.isDuctBoardSelected
          ? (rate.thicknessInches != null ? `${rate.thicknessInches} in` : (rate.gaugeLabel || 'Thickness'))
          : this.isDirectThicknessRate(rate)
            ? `${this.formatDirectThickness(rate.thicknessInches)} in`
            : (rate.gaugeLabel || 'Gauge');
        return { value: rate.id, label };
      });
  }

  get materialOptions(): ShopSelectOption[] {
    return [
      { value: '', label: 'Select material...' },
      ...this.activeMaterials.map(value => ({ value: value.id, label: value.name }))
    ];
  }

  get insulationProductOptions(): ShopSelectOption[] {
    return this.activeInsulationProducts.map(value => ({ value: value.id, label: value.name }));
  }

  get insulationThicknessOptions(): ShopSelectOption[] {
    const productId = this.insulationProductId;
    if (!productId) return [];
    return this.activeInsulationRates
      .filter(rate => rate.insulationProductId === productId)
      .map(rate => ({ value: String(rate.thicknessInches || ''), label: `${rate.thicknessInches || ''} in` }));
  }

  get insulationThicknessModel(): string {
    return this.insulationThicknessInches == null ? '' : String(this.insulationThicknessInches);
  }

  get insulationApplicationOptions(): ShopSelectOption[] {
    return [
      { value: 'internal', label: 'Internal Liner' },
      { value: 'external', label: 'External Wrap' },
      { value: 'board', label: 'Board' },
      { value: 'other', label: 'Other' }
    ];
  }

  get syncRatePolicyOptions(): ShopSelectOption[] {
    return [
      { value: 'refresh_with_current_catalog_rates', label: 'Refresh With Current Catalog Rates' },
      { value: 'use_saved_order_rates', label: 'Use Saved Order Rates' }
    ];
  }

  get activeMaterials(): ShopMaterialCatalogItem[] {
    return (this.pricingCatalog.materials || []).filter(item => item.active !== false);
  }

  get activeMaterialRates(): MaterialThicknessRate[] {
    return (this.pricingCatalog.materialRates || []).filter(item => item.active !== false);
  }

  get selectedMaterial(): ShopMaterialCatalogItem | undefined {
    return this.activeMaterials.find(item => item.id === this.materialId);
  }

  get currentMaterialRates(): MaterialThicknessRate[] {
    if (!this.materialId) return [];
    return this.pricingCatalogService.getActiveMaterialRatesForMaterial(this.pricingCatalog, this.materialId);
  }

  get isDuctBoardSelected(): boolean {
    return this.pricingCatalogService.isBoardMaterial(this.selectedMaterial);
  }

  get materialRateSelectorLabel(): string {
    return this.isDirectThicknessMaterialSelected ? 'Thickness' : 'Gauge / Thickness';
  }

  get isDirectThicknessMaterialSelected(): boolean {
    return !this.isDuctBoardSelected
      && (this.selectedMaterial?.gaugeStandard === 'DIRECT_THICKNESS'
        || (this.currentMaterialRates.length > 0 && this.currentMaterialRates.every(rate => this.isDirectThicknessRate(rate))));
  }

  get selectedRate(): MaterialThicknessRate | undefined {
    return this.currentMaterialRates.find(rate => rate.id === this.materialRateId);
  }

  get boardThicknessOptions(): ShopSelectOption[] {
    return this.currentMaterialRates
      .map(rate => ({
        value: rate.id,
        label: this.boardRateLabel(rate)
      }));
  }

  private isDirectThicknessRate(rate: MaterialThicknessRate): boolean {
    return rate.gaugeNumber == null
      && rate.thicknessInches != null
      && !String(rate.gaugeLabel || '').trim();
  }

  private formatDirectThickness(value: number | null | undefined): string {
    const thickness = Number(value);
    return Number.isFinite(thickness) ? thickness.toFixed(3) : '—';
  }

  get hasCurrentMaterialRates(): boolean {
    return this.currentMaterialRates.length > 0;
  }

  get currentRateLoadingMessage(): string {
    return this.pricingCatalogLoading ? 'Loading rates...' : '';
  }

  get currentRateErrorMessage(): string {
    return this.pricingCatalogLoadError ? 'Pricing rates could not be loaded.' : '';
  }

  get currentRateEmptyMessage(): string {
    if (this.pricingCatalogLoading || this.pricingCatalogLoadError || !this.materialId || this.hasCurrentMaterialRates) {
      return '';
    }
    if (this.isDuctBoardSelected) {
      return 'No active pricing rates are configured for Duct Board.';
    }
    return `No active pricing rates are configured for ${this.selectedMaterial?.name || 'this material'}.`;
  }

  get selectedRateSummary(): { basis: string; rateLabel: string; wasteLabel: string; effectiveLabel: string } | null {
    const material = this.selectedMaterial;
    const rate = this.selectedRate;
    if (!material || !rate) return null;

    const basis = material.pricingBasis;
    const rateValue = basis === 'cost_per_lb'
      ? Number(rate.costPerLb || 0)
      : basis === 'cost_per_sq_ft'
        ? Number(rate.costPerSqFt || 0)
        : basis === 'cost_per_sheet'
          ? Number(rate.costPerSheet || 0)
          : Number(this.materialRateOrZero(rate, basis));

    const basisLabel = basis === 'cost_per_lb'
      ? 'Cost per lb'
      : basis === 'cost_per_sq_ft'
        ? 'Cost per ft²'
        : basis === 'cost_per_sheet'
          ? 'Cost per sheet'
          : 'Manual';

    const unitLabel = basis === 'cost_per_lb'
      ? '/ lb'
      : basis === 'cost_per_sq_ft'
        ? '/ ft²'
        : basis === 'cost_per_sheet'
          ? '/ sheet'
          : '';

    return {
      basis: `Pricing Basis: ${basisLabel}`,
      rateLabel: `Rate: ${this.formatMoney(rateValue)}${unitLabel}`,
      wasteLabel: `Waste: ${Number(rate.wastePercent || 0)}%`,
      effectiveLabel: `Effective: ${rate.effectiveDate || 'N/A'}`
    };
  }

  get selectedRateIncompleteMessage(): string {
    const material = this.selectedMaterial;
    const rate = this.selectedRate;
    if (!material || !rate) {
      return '';
    }
    const ready = this.pricingCatalogService.isMaterialRatePricingReady(rate, material);
    if (ready) {
      return '';
    }
    return this.isDuctBoardSelected
      ? 'Thickness available - pricing rate incomplete.'
      : 'Gauge/Thickness available - pricing rate incomplete.';
  }

  get activeInsulationProducts(): ShopInsulationProduct[] {
    return (this.pricingCatalog.insulationProducts || []).filter(item => item.active !== false);
  }

  get activeInsulationRates(): InsulationRate[] {
    return (this.pricingCatalog.insulationRates || []).filter(item => item.active !== false);
  }

  get constructionTypeOptions(): ShopSelectOption[] {
    return this.constructionTypes.map(value => ({ value, label: value }));
  }

  get connectionOptions(): ShopSelectOption[] {
    return this.connectionTypes.map(value => ({ value, label: value }));
  }

  pressureClassSelectOptions: ShopSelectOption[] = [
    { label: 'Select', value: '' },
    { label: '0.5 in. w.g.', value: '0.5 in. w.g.' },
    { label: '1 in. w.g.', value: '1 in. w.g.' },
    { label: '2 in. w.g.', value: '2 in. w.g.' },
    { label: '3 in. w.g.', value: '3 in. w.g.' },
    { label: '4 in. w.g.', value: '4 in. w.g.' },
    { label: '6 in. w.g.', value: '6 in. w.g.' },
    { label: '10 in. w.g.', value: '10 in. w.g.' },
    { label: 'Custom', value: 'Custom' }
  ];
  pressureModeSelectOptions: ShopSelectOption[] = [
    { label: 'Select', value: '' },
    { label: 'Positive', value: 'Positive' },
    { label: 'Negative', value: 'Negative' }
  ];
  seamTypeSelectOptions: ShopSelectOption[] = [
    { label: 'Select', value: '' },
    { label: 'Pittsburgh', value: 'Pittsburgh' },
    { label: 'Snap Lock', value: 'Snap Lock' },
    { label: 'Grooved Seam', value: 'Grooved Seam' },
    { label: 'Button Punch Snap Lock', value: 'Button Punch Snap Lock' },
    { label: 'Welded Seam', value: 'Welded Seam' },
    { label: 'Standing Seam', value: 'Standing Seam' },
    { label: 'Custom', value: 'Custom' }
  ];

  get fabricationSmacnaStatusOptions(): ShopSelectOption[] {
    return this.fabricationSmacnaStatuses.map(value => ({ value, label: value }));
  }

  get reinforcementTypeOptions(): ShopSelectOption[] {
    return this.reinforcementTypes.map(value => ({ value, label: value }));
  }

  get reinforcementRequiredSelectOptions(): ShopSelectOption[] {
    return this.reinforcementRequiredValues.map(value => ({ value, label: value }));
  }

  get reinforcementTypeSelectOptions(): ShopSelectOption[] {
    return this.reinforcementTypeValues.map(value => ({ value, label: value }));
  }

  get booleanOptions(): ShopSelectOption[] {
    return [
      { value: 'true', label: 'Yes' },
      { value: 'false', label: 'No' }
    ];
  }

  dimensions: Record<string, string | number> = {};
  // Current independent alignments
  horizontalAlignment: 'Centered' | 'Flat Left' | 'Flat Right' | 'Offset Left' | 'Offset Right' = 'Centered';
  verticalAlignment: 'Centered' | 'Flat Top' | 'Flat Bottom' | 'Offset Up' | 'Offset Down' = 'Centered';
  // Legacy directional fields kept for backward compatibility when a piece
  // actually has an offset set. New builder-level offset directions are used
  // while editing.
  horizontalDirection: HorizontalDirection = 'Right';
  verticalDirection: VerticalDirection = 'Up';

  // New offset direction controls (builder-level). Use 'None' when no
  // offset is selected.
  horizontalOffsetDirection: 'None' | HorizontalDirection = 'None';
  verticalOffsetDirection: 'None' | VerticalDirection = 'None';
  gauge: string | null = null;
  constructionType: ConstructionType = 'Single Wall';
  constructionTypes: ConstructionType[] = ['Single Wall', 'Lined Inside', 'Double Wall'];
  fabricationSmacnaStatuses: Array<'Unverified' | 'Needs Review' | 'SMACNA Checked' | 'Approved for Fabrication'> = [
    'Unverified',
    'Needs Review',
    'SMACNA Checked',
    'Approved for Fabrication'
  ];
  reinforcementTypes: DuctReinforcementType[] = ['None', 'External Reinforcement', 'Internal Tie Rods', 'Both'];

  pressureClass: PressureClass | null = null;
  pressureMode: PressureMode | null = null;
  fabricationSmacnaStatus: 'Unverified' | 'Needs Review' | 'SMACNA Checked' | 'Approved for Fabrication' = 'Unverified';
  ductConstructionClass = 'Pending Calculation';
  reinforcementClass = 'Pending Calculation';
  smacnaCheckNotes: string[] = [];
  smacnaMissingFields: string[] = [];
  jointType: string | null = null;
  seamType: SeamType | null = null;
  supportNote = '';

  reinforcementRequired: boolean | null = null;
  reinforcementType: (typeof this.reinforcementTypeValues)[number] = 'Pending Calculation';
  reinforcementSize = '';
  reinforcementSpacing = '';
  reinforcementQty = 0;
  tieRodQty = 0;
  reinforcementNote = '';

  shopNotes = '';
  markNumber = '';
  productionNotes = '';

  linerThickness?: number;
  innerSkinGauge?: string;
  outerSkinGauge?: string;
  perforatedInnerLiner?: boolean;
  material = '';
  quantity = 1;
  inletConnection: ConnectionType = 'TDF';
  outletConnection: ConnectionType = 'S&D';
  connectionNote = '';
  notes = '';
  selectedPieceId = '';
  companies: ClientItem[] = [];
  txtImportMessage = '';

  saveMessage = '';
  saveError = '';
  isSaving = false;

  order: FabricationOrder = this.orderStore.newOrder();

  constructor(
    @Inject(PLATFORM_ID) platformId: object,
    public library: FittingLibraryService,
    private weightCalc: WeightCalculationService,
    private clientsService: ClientsService,
    private orderStore: OrderStoreService,
    private costEngine: FabricationCostEngine,
    private pricingCatalogService: ShopPricingCatalogService,
    private shopPricingAdminService: ShopPricingAdminService,
    private costCalculationService: FabricationCostCalculationService,
    private rectangularDuctSmacnaService: RectangularDuctSmacnaService,
    private route: ActivatedRoute,
    private router: Router,
    private snackBar: MatSnackBar
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
    this.activeWorkspaceTab = 'builder';

    const initialFamily = this.librarySections[0]?.families[0]?.key ?? 'Ducts';
    this.category = initialFamily;
    this.selectFamily(initialFamily);

    this.subscriptions.add(this.clientsService.clients$().subscribe(rows => {
      this.companies = (rows || []).filter(company => company.isActive !== false);
    }));

    void this.loadPricingPermissions();

    void this.pricingCatalogService
      .ensureSeedData()
      .catch(error => {
        console.error('[SHOP BUILDER] Starter catalog check failed', error);
      });

    this.subscriptions.add(this.pricingCatalogService.watchCatalog$().subscribe({
      next: bundle => {
        this.pricingCatalogLoading = false;
        this.pricingCatalogLoadError = '';
        this.pricingCatalog = bundle;
        this.rebuildGaugeOptions();
        this.applyCatalogDefaultsForBuilder();
        this.hydratePricingState(false);
      },
      error: error => {
        this.pricingCatalogLoading = false;
        this.pricingCatalogLoadError = error?.message || 'Pricing rates could not be loaded.';
        console.error('[SHOP] Pricing catalog load failed', error);
      }
    }));

    this.hydratePricingState(false);

    const id = this.route.snapshot.paramMap.get('orderId') || this.route.snapshot.paramMap.get('id');
    if (id) {
      this.subscriptions.add(this.orderStore.get(id).subscribe(order => {
        if (!order) return;
        this.order = order;
        this.normalizeLegacyOrderMaterials();
        this.hydratePricingState(false);
        if (!this.isEditingOrderInfo) {
          this.syncOrderInfoDraftFromOrder();
        }
        this.recalculateWeights(false);
      }));
    }
  }

  setWorkspaceTab(tab: ShopWorkspaceTab): void {
    if (isDevMode()) {
      console.debug('[SHOP TAB CONNECTED]', {
        previous: this.activeWorkspaceTab,
        requested: tab,
      });
    }

    this.activeWorkspaceTab = tab;
    if (tab === 'pricing' && (this.order.pieces?.length ?? 0) > 0 && !this.pricing.pricingConfirmed) {
      this.refreshPricingFromCurrentCosts();
    }

    if (isDevMode()) {
      console.debug('[SHOP TAB ACTIVE]', {
        active: this.activeWorkspaceTab
      });
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  get selectedCompany(): ClientItem | undefined {
    return this.companies.find(company => company.name === this.order.customerName || company.id === this.order.customerId);
  }

  get orderInfoSelectedCompany(): ClientItem | undefined {
    if (!this.orderInfoDraft.customerId) return undefined;
    return this.companies.find(company => company.id === this.orderInfoDraft.customerId);
  }

  get requestedByContacts() {
    return this.selectedCompany?.contacts?.filter(contact => !!contact?.fullName?.trim()) ?? [];
  }

  get orderInfoRequestedByContacts() {
    return this.orderInfoSelectedCompany?.contacts?.filter(contact => !!contact?.fullName?.trim()) ?? [];
  }

  onCustomerChange() {
    const selected = this.selectedCompany;
    this.order.customerId = selected?.id || '';
    this.order.customerName = selected?.name || this.order.customerName || '';
    this.order.requestedBy = '';
    this.saveDraft();
  }

  onBuilderMaterialChange(value: string): void {
    this.materialId = value;
    const selected = this.selectedMaterial;
    this.material = selected?.name || '';
    this.gauge = null;
    this.materialRateId = '';
    this.rebuildGaugeOptions();

    const defaultGauge = this.pricingCatalog.defaults.defaultGaugeLabel;
    if (selected && !this.isDuctBoardSelected && defaultGauge) {
      const defaultRate = this.currentMaterialRates.find(rate => this.sameGaugeLabel(rate.gaugeLabel, defaultGauge));
      if (defaultRate) {
        this.materialRateId = defaultRate.id;
        this.gauge = this.normalizeGaugeValue(defaultRate.gaugeLabel);
      }
    }

    if (this.isDuctBoardSelected) {
      const defaultBoardRateId = this.pricingCatalog.defaults.defaultBoardThicknessRateId;
      const defaultRate = (defaultBoardRateId
        ? this.currentMaterialRates.find(rate => rate.id === defaultBoardRateId)
        : undefined) || this.currentMaterialRates[0];
      if (defaultRate) {
        this.materialRateId = defaultRate.id;
      }
    }

    this.recalculateWeights(false);
  }

  onMaterialRateChange(rateId: string): void {
    this.materialRateId = rateId;
    const rate = this.selectedRate;
    if (!rate) {
      this.gauge = null;
      return;
    }

    this.gauge = this.isDuctBoardSelected ? null : (rate.gaugeLabel || null);
    if (!this.isDuctBoardSelected) {
      this.gauge = this.normalizeGaugeValue(rate.gaugeLabel);
    }
    this.recalculateWeights(false);
  }

  onBuilderInsulationProductChange(value: string): void {
    this.insulationProductId = value;
    const product = this.activeInsulationProducts.find(item => item.id === value);
    this.insulationApplication = (product?.insulationType === 'internal' || product?.insulationType === 'external' || product?.insulationType === 'board')
      ? product.insulationType
      : 'other';
    const firstRate = this.activeInsulationRates.find(rate => rate.insulationProductId === value);
    this.insulationThicknessInches = firstRate?.thicknessInches;
  }

  onBuilderInsulationEnabledChange(enabled: boolean): void {
    this.insulationEnabled = enabled;
    if (!enabled) {
      this.insulationProductId = '';
      this.insulationThicknessInches = undefined;
      this.insulationAreaSource = 'calculated';
      this.manualInsulationAreaSqFt = undefined;
      this.manualInsulationAreaReason = '';
    }
  }

  private rebuildGaugeOptions(): void {
    if (!this.materialId) {
      this.gauges = [];
      return;
    }

    const materialRates = this.currentMaterialRates
      .map(rate => String(rate.gaugeLabel || '').trim())
      .filter(Boolean);

    this.gauges = materialRates.length ? Array.from(new Set(materialRates)) : [];

    if (this.materialRateId && !this.currentMaterialRates.some(rate => rate.id === this.materialRateId)) {
      this.materialRateId = '';
      this.gauge = null;
    }
  }

  private applyCatalogDefaultsForBuilder(): void {
    const defaults = this.pricingCatalog.defaults;

    if (!this.materialId && defaults.defaultMaterialId && this.activeMaterials.some(item => item.id === defaults.defaultMaterialId)) {
      this.onBuilderMaterialChange(defaults.defaultMaterialId);
      return;
    }

    if (this.materialId && !this.activeMaterials.some(item => item.id === this.materialId)) {
      this.materialId = '';
      this.material = '';
      this.gauge = null;
      this.materialRateId = '';
    }

    if (!this.insulationProductId && defaults.defaultInsulationProductId) {
      this.insulationProductId = defaults.defaultInsulationProductId;
    }
  }

  private validateMaterialSelection(): string {
    if (!this.materialId) {
      return 'Select a material.';
    }

    const material = this.selectedMaterial;
    if (!material) {
      return 'Select a material.';
    }

    if (!this.materialRateId) {
      if (this.isDuctBoardSelected) {
        return 'Select a board thickness.';
      }
      return 'Select a gauge or thickness.';
    }

    const rate = this.selectedRate;
    if (!rate) {
      return 'Material pricing is incomplete.';
    }

    if (rate.active === false) {
      return 'The selected pricing rate is inactive.';
    }

    if (rate.materialId !== this.materialId) {
      return 'Material pricing is incomplete.';
    }

    if (!material.pricingBasis) {
      return 'Material pricing is incomplete.';
    }

    return '';
  }

  private sameGaugeLabel(left: unknown, right: unknown): boolean {
    const normalize = (value: unknown) => String(value || '').toLowerCase().replace(/\s+/g, '').replace(/ga/g, '');
    return normalize(left) === normalize(right);
  }

  private normalizeGaugeValue(value: unknown): string | null {
    const text = String(value || '').trim();
    if (!text) {
      return null;
    }
    const numeric = text.match(/\d+(?:\.\d+)?/);
    return numeric?.[0] || text;
  }

  private normalizeLegacyMaterialId(value: unknown): string {
    const normalized = this.pricingCatalogService.normalizeMaterialKey(value);
    if (['galvanized_steel', 'stainless_steel', 'aluminum', 'black_iron', 'duct_board'].includes(normalized)) {
      return normalized;
    }
    return '';
  }

  private normalizeLegacyOrderMaterials(): void {
    this.order.pieces = (this.order.pieces || []).map(piece => {
      const materialId = piece.materialId || this.normalizeLegacyMaterialId(piece.materialCode || piece.materialNameSnapshot || piece.material);
      const material = this.activeMaterials.find(item => item.id === materialId) || this.activeMaterials.find(item => item.name === piece.material);
      const normalizedId = material?.id || materialId || '';
      const isBoard = this.pricingCatalogService.isBoardMaterial(material);
      return {
        ...piece,
        materialId: normalizedId || piece.materialId,
        materialCode: material?.code || piece.materialCode,
        material: material?.name || piece.material,
        materialNameSnapshot: piece.materialNameSnapshot || material?.name || piece.material,
        materialCategory: material?.category || piece.materialCategory,
        thicknessInches: piece.thicknessInches ?? piece.thickness,
        gauge: isBoard ? null : (piece.gauge ?? null)
      };
    });
  }

  private boardRateLabel(rate: MaterialThicknessRate): string {
    const numericThickness = this.toOptionalNumber(rate.thicknessInches);
    if (numericThickness != null && numericThickness > 0) {
      return `${numericThickness} in`;
    }

    const gaugeLabel = String(rate.gaugeLabel || '').trim();
    if (!gaugeLabel) {
      return 'Board Thickness';
    }

    const numericFromGauge = this.toOptionalNumber(gaugeLabel.replace(/[^\d.]/g, ''));
    if (numericFromGauge != null && numericFromGauge > 0) {
      return `${numericFromGauge} in`;
    }

    return gaugeLabel;
  }

  private toOptionalNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') {
      return undefined;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private materialRateOrZero(rate: MaterialThicknessRate, basis: ShopMaterialCatalogItem['pricingBasis']): number {
    if (basis === 'cost_per_lb') return Number(rate.costPerLb || 0);
    if (basis === 'cost_per_sq_ft') return Number(rate.costPerSqFt || 0);
    if (basis === 'cost_per_sheet') return Number(rate.costPerSheet || 0);
    return Number(rate.costPerSqFt || rate.costPerLb || rate.costPerSheet || 0);
  }

  private selectedRateMaterialCostSnapshot(piece: FabricationPiece, material?: ShopMaterialCatalogItem, rate?: MaterialThicknessRate): number {
    if (!material || !rate) {
      return 0;
    }

    const basis = material.pricingBasis;
    const quantity = Math.max(0, Number(piece.quantity || 0));
    const wastePercent = Number(rate.wastePercent || 0);
    const wasteFactor = 1 + (wastePercent / 100);
    const areaSqFt = Number(piece.developedAreaFt2 ?? piece.estimatedAreaFt2 ?? 0);
    const weightLb = Number(piece.estimatedWeightLb || 0);

    if (basis === 'cost_per_lb') {
      return this.moneyRound(weightLb * wasteFactor * Number(rate.costPerLb || 0) * quantity);
    }

    if (basis === 'cost_per_sq_ft') {
      return this.moneyRound(areaSqFt * wasteFactor * Number(rate.costPerSqFt || 0) * quantity);
    }

    if (basis === 'cost_per_sheet') {
      const width = Number(rate.sheetWidthInches || 0);
      const length = Number(rate.sheetLengthInches || 0);
      const sheetAreaSqFt = width > 0 && length > 0 ? (width * length) / 144 : 0;
      const areaWithWaste = areaSqFt * wasteFactor;
      const requiredSheets = sheetAreaSqFt > 0 ? Math.ceil(areaWithWaste / sheetAreaSqFt) : 0;
      return this.moneyRound(requiredSheets * Number(rate.costPerSheet || 0) * quantity);
    }

    return this.moneyRound(Number(this.materialRateOrZero(rate, basis)) * quantity);
  }

  private async loadPricingPermissions(): Promise<void> {
    const permissions: ShopPricingPermissions = await this.shopPricingAdminService.getPermissions();
    this.canOpenPricingConfig = !!(permissions.managePricingCatalog || permissions.editMaterialRates || permissions.viewPricingCatalog);
  }

  private buildPieceInsulationSelection(piece: FabricationPiece): FabricationPiece['insulation'] | undefined {
    if (!this.insulationEnabled) {
      return undefined;
    }

    const defaultArea = Number(piece.developedAreaFt2 ?? piece.estimatedAreaFt2 ?? 0);
    const insulationArea = this.insulationAreaSource === 'manual'
      ? Number(this.manualInsulationAreaSqFt || 0)
      : defaultArea;

    return {
      enabled: true,
      application: this.insulationApplication,
      insulationProductId: this.insulationProductId || undefined,
      thicknessInches: this.insulationThicknessInches,
      insulatedAreaSqFt: insulationArea,
      insulationAreaSource: this.insulationAreaSource,
      manualInsulationAreaReason: this.insulationAreaSource === 'manual' ? this.manualInsulationAreaReason.trim() : undefined
    };
  }

  get pressureClassSelectModel(): string {
    return this.pressureClass ?? '';
  }

  set pressureClassSelectModel(value: string) {
    this.pressureClass = this.isPressureClass(value) ? value : null;
  }

  get pressureModeSelectModel(): string {
    return this.pressureMode ?? '';
  }

  set pressureModeSelectModel(value: string) {
    this.pressureMode = this.isPressureMode(value) ? value : null;
  }

  get reinforcementRequiredSelectModel(): string {
    if (this.reinforcementRequired === true) return 'Yes';
    if (this.reinforcementRequired === false) return 'No';
    return 'Pending Calculation';
  }

  set reinforcementRequiredSelectModel(value: string) {
    if (value === 'Yes') {
      this.reinforcementRequired = true;
      return;
    }
    if (value === 'No') {
      this.reinforcementRequired = false;
      return;
    }
    this.reinforcementRequired = null;
  }

  get reinforcementTypeSelectModel(): string {
    return this.reinforcementType;
  }

  set reinforcementTypeSelectModel(value: string) {
    this.reinforcementType = this.reinforcementTypeValues.includes(value as (typeof this.reinforcementTypeValues)[number])
      ? value as (typeof this.reinforcementTypeValues)[number]
      : 'Pending Calculation';
  }

  get seamTypeSelectModel(): string {
    return this.seamType ?? '';
  }

  set seamTypeSelectModel(value: string) {
    this.seamType = this.isSeamType(value) ? value : null;
  }

  onPressureModeChange(value: PressureMode | null): void {
    this.pressureMode = value;
  }

  private isPressureClass(value: string): value is PressureClass {
    return value !== '' && this.pressureClassSelectOptions.some(option => option.value === value);
  }

  private isPressureMode(value: string): value is PressureMode {
    return value !== '' && this.pressureModeSelectOptions.some(option => option.value === value);
  }

  private isSeamType(value: string): value is SeamType {
    return value !== '' && this.seamTypeSelectOptions.some(option => option.value === value);
  }

  onPressureClassChange(value: PressureClass | null): void {
    this.pressureClass = value;
  }

  runSmacnaCheck(): void {
    if (this.selected.id !== 'rectangular-duct') {
      return;
    }

    const result = this.rectangularDuctSmacnaService.checkRectangularDuct({
      shape: 'Rectangular',
      width: this.num('width'),
      height: this.num('height'),
      length: this.num('length'),
      gauge: this.gauge || this.pricingCatalog.defaults.defaultGaugeLabel || '26',
      material: this.material,
      constructionType: this.constructionType,
      pressureClass: this.pressureClass,
      pressureMode: this.pressureMode,
      inletConnection: this.inletConnection,
      outletConnection: this.outletConnection,
      jointType: this.jointType,
      seamType: this.seamType
    });

    this.fabricationSmacnaStatus = result.status;
    this.ductConstructionClass = result.constructionClass;
    this.reinforcementClass = result.reinforcementClass;
    this.smacnaCheckNotes = result.notes;
    this.smacnaMissingFields = result.missingFields;
  }

  get rectangularDuctPieces(): FabricationPiece[] {
    return this.order.pieces.filter(piece => piece.fittingId === 'rectangular-duct');
  }

  get approvalPieces(): FabricationPiece[] {
    return this.order.pieces ?? [];
  }

  get hasLegacyJointTypeData(): boolean {
    return this.rectangularDuctPieces.some(piece => !!piece.jointType?.trim());
  }

  private resetRectangularTechnicalProfile(): void {
    this.pressureClass = null;
    this.pressureMode = null;
    this.fabricationSmacnaStatus = 'Unverified';
    this.ductConstructionClass = 'Pending Calculation';
    this.reinforcementClass = 'Pending Calculation';
    this.smacnaCheckNotes = [];
    this.smacnaMissingFields = [];
    this.jointType = null;
    this.seamType = null;
    this.supportNote = '';
    this.reinforcementRequired = null;
    this.reinforcementType = 'Pending Calculation';
    this.reinforcementSize = '';
    this.reinforcementSpacing = '';
    this.reinforcementQty = 0;
    this.tieRodQty = 0;
    this.reinforcementNote = '';
    this.shopNotes = '';
    this.markNumber = '';
    this.productionNotes = '';
  }

  private toAdvisorySmacnaStatus(value: FabricationPiece['smacnaStatus'] | undefined): 'Unverified' | 'Needs Review' | 'SMACNA Checked' | 'Approved for Fabrication' {
    if (value === 'Needs Review' || value === 'SMACNA Checked' || value === 'Approved for Fabrication' || value === 'Unverified') {
      return value;
    }
    return 'Unverified';
  }

  private withRectangularTechnicalProfile(piece: FabricationPiece, previous?: FabricationPiece): FabricationPiece {
    const source = previous ?? piece;
    const breakdown = piece.manufacturingBreakdown;
    return {
      ...piece,
      widthA: this.getNumericDimension(piece, 'width') || source.widthA || 0,
      heightB: this.getNumericDimension(piece, 'height') || source.heightB || 0,
      lengthL: this.getNumericDimension(piece, 'length') || source.lengthL || 0,
      pressureClass: source.pressureClass ?? this.pressureClass ?? null,
      pressureMode: source.pressureMode ?? this.pressureMode ?? null,
      smacnaStatus: this.toAdvisorySmacnaStatus(source.smacnaStatus ?? this.fabricationSmacnaStatus),
      smacnaNotes: source.smacnaNotes ?? this.smacnaCheckNotes,
      smacnaMissingFields: source.smacnaMissingFields ?? this.smacnaMissingFields,
      ductConstructionClass: source.ductConstructionClass ?? this.ductConstructionClass,
      reinforcementClass: source.reinforcementClass ?? this.reinforcementClass,
      jointType: source.jointType ?? this.jointType ?? undefined,
      seamType: source.seamType ?? this.seamType ?? undefined,
      supportNote: source.supportNote ?? this.supportNote,
      reinforcementRequired: source.reinforcementRequired ?? this.reinforcementRequired ?? undefined,
      reinforcementType: source.reinforcementType
        ?? (this.reinforcementType === 'Pending Calculation'
          ? undefined
          : this.reinforcementType as unknown as DuctReinforcementType),
      reinforcementSize: source.reinforcementSize ?? this.reinforcementSize,
      reinforcementSpacing: source.reinforcementSpacing
        ?? (this.reinforcementSpacing.trim() ? this.reinforcementSpacing as unknown as number : null),
      reinforcementQty: source.reinforcementQty ?? this.reinforcementQty,
      tieRodQty: source.tieRodQty ?? this.tieRodQty,
      reinforcementNote: source.reinforcementNote ?? this.reinforcementNote,
      tdfFt: breakdown?.connectionMaterial.tdfLinearFt ?? source.tdfFt ?? 0,
      tdcFt: breakdown?.connectionMaterial.tdcLinearFt ?? source.tdcFt ?? 0,
      slipCount: breakdown?.connectionMaterial.slipPieces ?? source.slipCount ?? 0,
      driveCount: breakdown?.connectionMaterial.drivePieces ?? source.driveCount ?? 0,
      cleatCount: breakdown?.accessories.cleats ?? source.cleatCount ?? 0,
      screwCount: breakdown?.accessories.screws ?? source.screwCount ?? 0,
      cornerCount: breakdown?.accessories.corners ?? source.cornerCount ?? 0,
      shopNotes: source.shopNotes ?? this.shopNotes,
      markNumber: source.markNumber ?? this.markNumber,
      productionNotes: source.productionNotes ?? this.productionNotes
    };
  }

  startEditOrderInfo(): void {
    this.syncOrderInfoDraftFromOrder();
    this.isEditingOrderInfo = true;
  }

  cancelEditOrderInfo(): void {
    this.isEditingOrderInfo = false;
    this.syncOrderInfoDraftFromOrder();
  }

  onOrderInfoCustomerChange(): void {
    const selected = this.orderInfoSelectedCompany;
    this.orderInfoDraft.customerName = selected?.name || '';
    this.orderInfoDraft.requestedBy = '';
  }

  async saveOrderInfo(): Promise<void> {
    this.order.projectName = this.orderInfoDraft.projectName.trim();
    this.order.customerId = this.orderInfoDraft.customerId;
    this.order.customerName = this.orderInfoDraft.customerName.trim();
    this.order.requestedBy = this.orderInfoDraft.requestedBy.trim();
    this.order.dateRequired = this.orderInfoDraft.dateRequired;
    await this.saveDraft();
    this.isEditingOrderInfo = false;
  }

  sourceLabel(source?: FabricationOrder['source']): string {
    if (source === 'project') return 'From Project';
    if (source === 'estimate') return 'From Estimate / Bid';
    return 'Fabrication Only';
  }

  formatOrderInfoDate(value?: string): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString();
  }

  private syncOrderInfoDraftFromOrder(): void {
    const matchedCompany = this.companies.find(company => company.id === this.order.customerId || company.name === this.order.customerName);
    this.orderInfoDraft = {
      projectName: this.order.projectName || '',
      customerId: matchedCompany?.id || this.order.customerId || '',
      customerName: matchedCompany?.name || this.order.customerName || '',
      requestedBy: this.order.requestedBy || '',
      dateRequired: this.order.dateRequired || ''
    };
  }

  get fittings() {
    return this.library.search(this.category, this.query)
      .slice()
      .sort((a, b) => {
        if (a.status === b.status) {
          return a.name.localeCompare(b.name);
        }
        return a.status === 'available' ? -1 : 1;
      });
  }

  get groupedFittings() {
    const groups = new Map<string, FittingDefinition[]>();
    for (const fitting of this.library.fittings) {
      const family = fitting.family ?? fitting.category;
      const items = groups.get(family) ?? [];
      items.push(fitting);
      groups.set(family, items);
    }
    return Array.from(groups.entries(), ([family, items]) => ({ family, items }));
  }

  toggleFamily(section: string) {
    this.expandedSections[section] = !this.expandedSections[section];
  }

  selectFamily(family: string) {
    this.category = family;
    this.librarySections.forEach(section => {
      if (section.families.some(f => f.key === family)) {
        this.expandedSections[section.section] = true;
      }
    });
    const firstFit = this.library.fittings.find(f => f.family === family);
    if (firstFit) {
      this.selectFitting(firstFit);
    }
  }

  familyCount(family: string): number {
    return this.library.fittings.filter(f => f.family === family).length;
  }

  get selectedFamilyLabel(): string {
    const family = this.librarySections
      .flatMap(section => section.families)
      .find(item => item.key === this.category);
    return family?.label ?? this.category;
  }

  selectFitting(f: FittingDefinition) {
    this.selected = f;
    this.dimensions = {};
    f.fields.forEach(field => this.dimensions[field.key] = field.defaultValue ?? '');
    if (f.builderKind === 'transition') {
      delete this.dimensions['offset'];
      this.dimensions['offsetX'] = 0;
      this.dimensions['offsetY'] = 0;
      this.horizontalDirection = 'Right';
      this.verticalDirection = 'Up';
      this.horizontalAlignment = 'Centered';
      this.verticalAlignment = 'Centered';
    }
    if (f.id === 'rectangular-duct') {
      this.selectedDuctUse = 'Duct';
      this.resetRectangularTechnicalProfile();
    }
    this.selectedPieceId = '';
  }

  addPiece() {
    this.clampOffsets();

    const materialError = this.validateMaterialSelection();
    if (materialError) {
      alert(materialError);
      return;
    }

    const error = this.transitionValidationError();
    if (error) {
      alert(error);
      return;
    }

    const selectedMaterial = this.selectedMaterial;
    const selectedRate = this.selectedRate;
    const isBoard = this.isDuctBoardSelected;
    const pricingRate = selectedMaterial?.pricingBasis === 'cost_per_lb'
      ? Number(selectedRate?.costPerLb || 0)
      : selectedMaterial?.pricingBasis === 'cost_per_sq_ft'
        ? Number(selectedRate?.costPerSqFt || 0)
        : selectedMaterial?.pricingBasis === 'cost_per_sheet'
          ? Number(selectedRate?.costPerSheet || 0)
          : 0;

    // Build piece and only include directional values when an offset is present
    const piece: FabricationPiece = {
      id: crypto.randomUUID(),
      fittingId: this.selected.id,
      fittingName: this.selected.name,
      spanishAlias: this.selected.spanishAlias,
      category: this.selected.category,
      image: this.selected.image,
      builderKind: this.selected.builderKind,
      variant: this.selected.builderKind === 'transition'
        ? `${this.horizontalAlignment} / ${this.verticalAlignment}`
        : (this.selected.id === 'rectangular-duct' ? this.selectedDuctUse : undefined),
      horizontalDirection:
        this.selected.builderKind === 'transition' && this.getNumericDimension({ dimensions: this.dimensions } as any, 'offsetX') > 0 && this.horizontalAlignment.startsWith('Offset')
          ? (this.horizontalAlignment === 'Offset Left' ? 'Left' : 'Right')
          : undefined,
      verticalDirection:
        this.selected.builderKind === 'transition' && this.getNumericDimension({ dimensions: this.dimensions } as any, 'offsetY') > 0 && this.verticalAlignment.startsWith('Offset')
          ? (this.verticalAlignment === 'Offset Up' ? 'Up' : 'Down')
          : undefined,
      dimensions: { ...this.dimensions },
      gauge: isBoard ? null : this.gauge,
      material: selectedMaterial?.name || this.material,
      materialId: selectedMaterial?.id,
      materialCode: selectedMaterial?.code,
      materialCategory: selectedMaterial?.category,
      materialNameSnapshot: selectedMaterial?.name || this.material,
      materialThicknessRateId: selectedRate?.id,
      thicknessInches: this.toOptionalNumber(selectedRate?.thicknessInches),
      thicknessInchesSnapshot: this.toOptionalNumber(selectedRate?.thicknessInches),
      thicknessMm: this.toOptionalNumber(selectedRate?.thicknessMm),
      weightLbPerSqFtSnapshot: this.toOptionalNumber(selectedRate?.weightLbPerSqFt),
      thicknessSourceSnapshot: selectedRate?.thicknessSource,
      weightSourceSnapshot: selectedRate?.weightSource,
      pricingBasisSnapshot: selectedMaterial?.pricingBasis,
      costBasisSnapshot: selectedMaterial?.pricingBasis,
      materialRateSnapshot: pricingRate,
      wastePercentSnapshot: this.toOptionalNumber(selectedRate?.wastePercent),
      sheetWidthInchesSnapshot: this.toOptionalNumber(selectedRate?.sheetWidthInches),
      sheetLengthInchesSnapshot: this.toOptionalNumber(selectedRate?.sheetLengthInches),
      insulation: undefined,
      quantity: Number(this.quantity || 1),
      inletConnection: this.inletConnection,
      outletConnection: this.outletConnection,
      connectionNote: this.connectionNote,
      notes: this.notes,
      constructionType: this.constructionType ?? 'Single Wall'
    };
    const calculatedPieceBase = this.weightCalc.applyCalculation(piece);
    const calculatedPiece = this.selected.id === 'rectangular-duct'
      ? this.withRectangularTechnicalProfile(calculatedPieceBase)
      : calculatedPieceBase;

    calculatedPiece.materialCostSnapshot = this.selectedRateMaterialCostSnapshot(calculatedPiece, selectedMaterial, selectedRate);

    calculatedPiece.insulation = this.buildPieceInsulationSelection(calculatedPiece);

    this.order.pieces.push(calculatedPiece);
    this.selectedPieceId = piece.id;
    this.saveDraft();
  }

  selectPiece(p: FabricationPiece) {
    this.selectedPieceId = p.id;
  }

  duplicatePiece(p: FabricationPiece) {
    const copy = structuredClone(p);
    copy.id = crypto.randomUUID();
    this.order.pieces.push(copy);
    this.selectedPieceId = copy.id;
    this.saveDraft();
  }

  removePiece(id: string) {
    this.order.pieces = this.order.pieces.filter(p => p.id !== id);
    if (this.selectedPieceId === id) this.selectedPieceId = this.order.pieces[0]?.id ?? '';
    this.saveDraft();
  }

  get selectedPiece() {
    return this.order.pieces.find(p => p.id === this.selectedPieceId) ?? this.order.pieces[this.order.pieces.length - 1];
  }

  trackPiece(index: number, piece: FabricationPiece): string {
    return piece.id || `piece-${index}`;
  }

  formatDimensions(p: FabricationPiece) {
    return Object.entries(p.dimensions).map(([k, v]) => `${this.labelize(k)}: ${v}"`).join(' | ');
  }

  labelize(k: string) {
    return k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase());
  }


  get isTransition(): boolean {
    return this.selected.builderKind === 'transition';
  }

  get showHorizontalOffset(): boolean {
    return this.isTransition && (
      this.horizontalAlignment.startsWith('Offset') ||
      this.verticalAlignment === 'Flat Top' ||
      this.verticalAlignment === 'Flat Bottom'
    );
  }

  get showVerticalOffset(): boolean {
    return this.isTransition && (
      this.verticalAlignment.startsWith('Offset') ||
      this.horizontalAlignment === 'Flat Left' ||
      this.horizontalAlignment === 'Flat Right'
    );
  }

  get horizontalOffsetLabel(): string {
    if (this.horizontalAlignment === 'Offset Left') return 'Horizontal Offset Left';
    if (this.horizontalAlignment === 'Offset Right') return 'Horizontal Offset Right';
    if (this.verticalAlignment === 'Flat Top' || this.verticalAlignment === 'Flat Bottom') return 'Horizontal Offset';
    return 'Horizontal Offset';
  }

  get verticalOffsetLabel(): string {
    if (this.verticalAlignment === 'Offset Up') return 'Vertical Offset Up';
    if (this.verticalAlignment === 'Offset Down') return 'Vertical Offset Down';
    if (this.horizontalAlignment === 'Flat Left' || this.horizontalAlignment === 'Flat Right') return 'Vertical Offset';
    return 'Vertical Offset';
  }

  onAlignmentChange() {
    // If both centered, clear offsets
    if (this.horizontalAlignment === 'Centered' && this.verticalAlignment === 'Centered') {
      this.dimensions['offsetX'] = 0;
      this.dimensions['offsetY'] = 0;
    }

    // Horizontal alignment: only Offset Left/Right allow offsetX
    if (!(this.horizontalAlignment === 'Offset Left' || this.horizontalAlignment === 'Offset Right')) {
      this.dimensions['offsetX'] = 0;
    }

    // Vertical alignment: only Offset Up/Down allow offsetY
    if (!(this.verticalAlignment === 'Offset Up' || this.verticalAlignment === 'Offset Down')) {
      this.dimensions['offsetY'] = 0;
    }

    // Ensure offsets respect clamps
    this.clampOffsets();
  }

  transitionRuleNote(): string {
    if (!this.isTransition) return '';
    if (this.horizontalAlignment === 'Flat Left' || this.horizontalAlignment === 'Flat Right') {
      return 'Horizontal offset is locked because the selected side is flat. Vertical offset is allowed when heights differ or when the outlet must move up/down.';
    }
    if (this.verticalAlignment === 'Flat Top' || this.verticalAlignment === 'Flat Bottom') {
      return 'Vertical offset is locked because the selected side is flat. Horizontal offset is allowed when widths differ or when the outlet must move left/right.';
    }
    if (this.horizontalAlignment.startsWith('Offset') || this.verticalAlignment.startsWith('Offset')) {
      return 'Offset distance applies only in the selected direction.';
    }
    return 'Centered transition is centered at 0 offset. If you enter offset, choose the direction so the preview shows where the outlet moves.';
  }



  num(key: string): number {
    return Number(this.dimensions[key] || 0);
  }

  getNumericDimension(piece: FabricationPiece, key: string): number {
    return Number((piece.dimensions as Record<string, any>)?.[key] ?? 0);
  }

  hasOffsetX(piece: FabricationPiece): boolean {
    return this.getNumericDimension(piece, 'offsetX') > 0;
  }

  hasOffsetY(piece: FabricationPiece): boolean {
    return this.getNumericDimension(piece, 'offsetY') > 0;
  }

  hasAnyOffset(piece: FabricationPiece): boolean {
    return this.hasOffsetX(piece) || this.hasOffsetY(piece);
  }

  absDiff(a: string, b: string): number {
    return Math.abs(this.num(a) - this.num(b));
  }

  get maxHorizontalOffset(): number {
    const diff = this.absDiff('widthA', 'widthB');
    if (this.horizontalAlignment === 'Flat Left' || this.horizontalAlignment === 'Flat Right') return 0;
    if (this.horizontalAlignment === 'Offset Left' || this.horizontalAlignment === 'Offset Right') return diff;
    if (this.horizontalAlignment === 'Centered') {
      if (this.verticalAlignment === 'Flat Top' || this.verticalAlignment === 'Flat Bottom') return diff;
      return diff / 2;
    }

    return 0;
  }

  get maxVerticalOffset(): number {
    const diff = this.absDiff('heightA', 'heightB');
    if (this.verticalAlignment === 'Flat Top' || this.verticalAlignment === 'Flat Bottom') return 0;
    if (this.verticalAlignment === 'Offset Up' || this.verticalAlignment === 'Offset Down') return diff;
    if (this.verticalAlignment === 'Centered') {
      if (this.horizontalAlignment === 'Flat Left' || this.horizontalAlignment === 'Flat Right') return diff;
      return diff / 2;
    }

    return 0;
  }

  get horizontalOffsetLocked(): boolean {
    return this.isTransition && this.maxHorizontalOffset === 0;
  }

  get verticalOffsetLocked(): boolean {
    return this.isTransition && this.maxVerticalOffset === 0;
  }

  clampOffsets() {
    if (!this.isTransition) return;

    let x = Number(this.dimensions['offsetX'] || 0);
    let y = Number(this.dimensions['offsetY'] || 0);

    if (this.horizontalOffsetLocked) x = 0;
    if (this.verticalOffsetLocked) y = 0;

    if (x > this.maxHorizontalOffset) x = this.maxHorizontalOffset;
    if (y > this.maxVerticalOffset) y = this.maxVerticalOffset;

    if (x < 0) x = 0;
    if (y < 0) y = 0;

    // If horizontal alignment does not allow offsets, enforce zero
    if (!(this.horizontalAlignment === 'Offset Left' || this.horizontalAlignment === 'Offset Right')) x = 0;
    // If vertical alignment does not allow offsets, enforce zero
    if (!(this.verticalAlignment === 'Offset Up' || this.verticalAlignment === 'Offset Down')) y = 0;

    this.dimensions['offsetX'] = x;
    this.dimensions['offsetY'] = y;
  }

  transitionValidationError(): string {
    if (!this.isTransition) return '';

    const x = Number(this.dimensions['offsetX'] || 0);
    const y = Number(this.dimensions['offsetY'] || 0);

    if (x < 0 || y < 0) return 'Offset cannot be negative.';
    if (x > this.maxHorizontalOffset) return `Invalid horizontal offset. Maximum allowed is ${this.maxHorizontalOffset}".`;
    if (y > this.maxVerticalOffset) return `Invalid vertical offset. Maximum allowed is ${this.maxVerticalOffset}".`;

    return '';
  }

  get hasTransitionError(): boolean {
    return !!this.transitionValidationError();
  }

  get horizontalLockMessage(): string {
    if (!this.horizontalOffsetLocked) return `Maximum allowed: ${this.maxHorizontalOffset}"`;
    if (this.horizontalAlignment === 'Flat Left') return 'Locked: left side is flat.';
    if (this.horizontalAlignment === 'Flat Right') return 'Locked: right side is flat.';
    if (this.verticalAlignment === 'Offset Up' || this.verticalAlignment === 'Offset Down') return 'Locked: this variant only uses vertical offset.';
    return 'Locked for this variant.';
  }

  get verticalLockMessage(): string {
    if (!this.verticalOffsetLocked) return `Maximum allowed: ${this.maxVerticalOffset}"`;
    if (this.verticalAlignment === 'Flat Top') return 'Locked: top side is flat.';
    if (this.verticalAlignment === 'Flat Bottom') return 'Locked: bottom side is flat.';
    if (this.horizontalAlignment === 'Offset Left' || this.horizontalAlignment === 'Offset Right') return 'Locked: this variant only uses horizontal offset.';
    return 'Locked for this variant.';
  }



  get centeredHorizontalLimitWarning(): string {
    if (!this.isTransition || this.horizontalAlignment !== 'Centered') return '';
    const x = Number(this.dimensions['offsetX'] || 0);
    if (x === this.maxHorizontalOffset && x > 0) {
      return `At ${x}" horizontal offset, this is effectively Flat ${this.horizontalDirection === 'Right' ? 'Right' : 'Left'}. Consider selecting Flat ${this.horizontalDirection === 'Right' ? 'Right' : 'Left'}.`;
    }
    return '';
  }

  get centeredVerticalLimitWarning(): string {
    if (!this.isTransition || this.verticalAlignment !== 'Centered') return '';
    const y = Number(this.dimensions['offsetY'] || 0);
    if (y === this.maxVerticalOffset && y > 0) {
      return `At ${y}" vertical offset, this is effectively Flat ${this.verticalDirection === 'Up' ? 'Top' : 'Bottom'}. Consider selecting Flat ${this.verticalDirection === 'Up' ? 'Top' : 'Bottom'}.`;
    }
    return '';
  }

  get offsetWarning(): string {
    return [this.centeredHorizontalLimitWarning, this.centeredVerticalLimitWarning].filter(Boolean).join(' ');
  }



  singlePieceArea(piece: FabricationPiece): number {
    return this.weightCalc.calculateSinglePiece(piece).areaFt2;
  }

  singlePieceWeight(piece: FabricationPiece): number {
    return this.weightCalc.calculateSinglePiece(piece).weightLb;
  }

  get totalAreaFt2(): number {
    return Math.round(this.order.pieces.reduce((sum, p) => sum + (p.estimatedAreaFt2 || 0), 0) * 10) / 10;
  }

  get totalWeightLb(): number {
    return Math.round(this.order.pieces.reduce((sum, p) => sum + (p.estimatedWeightLb || 0), 0) * 10) / 10;
  }

  recalculateWeights(save = true) {
    this.order.pieces = this.order.pieces.map(piece => {
      const recalculated = this.weightCalc.applyCalculation(piece);
      return piece.fittingId === 'rectangular-duct'
        ? this.withRectangularTechnicalProfile(recalculated, piece)
        : recalculated;
    });
    if (save) this.saveDraft();
  }


  get shopReportTotals() {
    const totals = {
      sheetMetalFt2: 0,
      tdfLinearFt: 0,
      tdfMaterialFt2: 0,
      tdcLinearFt: 0,
      slipPieces: 0,
      drivePieces: 0,
      corners: 0,
      screws: 0,
      cleats: 0,
      tieRods: 0,
      gClips: 0,
      sheetMetalLb: 0,
      connectionLb: 0,
      reinforcementLb: 0,
      totalWeightLb: 0,
      laborMinutes: 0
    };

    for (const piece of this.order.pieces) {
      const b = piece.manufacturingBreakdown;
      if (!b) continue;
      totals.sheetMetalFt2 += b.sheetMetalFt2 || 0;
      totals.tdfLinearFt += b.connectionMaterial.tdfLinearFt || 0;
      totals.tdfMaterialFt2 += b.connectionMaterial.tdfMaterialFt2 || 0;
      totals.tdcLinearFt += b.connectionMaterial.tdcLinearFt || 0;
      totals.slipPieces += b.connectionMaterial.slipPieces || 0;
      totals.drivePieces += b.connectionMaterial.drivePieces || 0;
      totals.corners += b.accessories.corners || 0;
      totals.screws += b.accessories.screws || 0;
      totals.cleats += b.accessories.cleats || 0;
      totals.tieRods += b.accessories.tieRods || 0;
      totals.gClips += b.accessories.gClips || 0;
      totals.sheetMetalLb += b.weight.sheetMetalLb || 0;
      totals.connectionLb += b.weight.connectionsLb || 0;
      totals.reinforcementLb += b.weight.reinforcementLb || 0;
      totals.totalWeightLb += b.weight.totalLb || 0;
      totals.laborMinutes += b.labor.totalMinutes || 0;
    }

    return {
      ...totals,
      sheetMetalFt2: Math.round(totals.sheetMetalFt2 * 10) / 10,
      tdfLinearFt: Math.round(totals.tdfLinearFt * 10) / 10,
      tdfMaterialFt2: Math.round(totals.tdfMaterialFt2 * 10) / 10,
      tdcLinearFt: Math.round(totals.tdcLinearFt * 10) / 10,
      sheetMetalLb: Math.round(totals.sheetMetalLb * 10) / 10,
      connectionLb: Math.round(totals.connectionLb * 10) / 10,
      reinforcementLb: Math.round(totals.reinforcementLb * 10) / 10,
      totalWeightLb: Math.round(totals.totalWeightLb * 10) / 10,
      laborMinutes: Math.round(totals.laborMinutes * 10) / 10
    };
  }


  get fabricationCostSummary() {
    return this.costEngine.summarize(this.order.pieces);
  }

  get pricing(): FabricationOrderPricing {
    if (!this.order.pricing) {
      this.hydratePricingState(false);
    }
    return this.order.pricing as FabricationOrderPricing;
  }

  get pricingStatusLabel(): 'Pricing confirmed' | 'Pricing incomplete' {
    return this.pricingIsReadyForApproval ? 'Pricing confirmed' : 'Pricing incomplete';
  }

  get pricingStatusClass(): 'ok' | 'warn' {
    return this.pricingIsReadyForApproval ? 'ok' : 'warn';
  }

  get pricingIsReadyForApproval(): boolean {
    return this.getPricingValidationResult().complete;
  }

  getPricingValidationResult(): { complete: boolean; contentComplete: boolean; saved: boolean; missingFields: string[]; invalidFields: string[] } {
    const pricing = this.pricing;
    const missingFields: string[] = [];
    const invalidFields: string[] = [];

    const pieces = this.order.pieces ?? [];
    const manualOverrideConfirmed = pricing.manualOverride?.enabled === true
      && this.asNumber(pricing.manualOverride.finalPrice) > 0
      && !!pricing.manualOverride.reason?.trim();
    const breakdowns = pricing.pieceCostBreakdowns ?? [];
    const breakdownByPiece = new Map(breakdowns.map(item => [item.pieceId, item]));

    if (!manualOverrideConfirmed) {
      for (const piece of pieces) {
        const breakdown = breakdownByPiece.get(piece.id);
        const hasCalculatedRate = !!breakdown
          && Number.isFinite(Number(breakdown.rate))
          && Number(breakdown.rate) > 0
          && Number.isFinite(Number(breakdown.metalCost));
        if (!hasCalculatedRate) {
          const material = piece.materialNameSnapshot || piece.material || piece.materialId || 'material';
          const gaugeOrThickness = piece.gauge || (piece.thicknessInches != null ? `${piece.thicknessInches} in` : 'gauge/thickness');
          missingFields.push(`Material pricing rate for ${material} / ${gaugeOrThickness}`);
        }
      }
    }
    if (pricing.catalogSyncStatus === 'issues' && !manualOverrideConfirmed) {
      invalidFields.push('Catalog pricing synchronization');
    }
    for (const [label, value] of [
      ['Machine cost', pricing.machineCost],
      ['Connections cost', pricing.connectionsCost],
      ['Reinforcement cost', pricing.reinforcementCost],
      ['Packaging cost', pricing.packagingCost]
    ] as const) {
      if (!Number.isFinite(Number(value)) || Number(value) < 0) invalidFields.push(label);
    }
    const margin = Number(pricing.profitMarginPercent);
    if (!Number.isFinite(margin) || margin < 0 || margin >= 100) invalidFields.push('Profit margin percent');
    if (pricing.taxable === pricing.taxExempt) invalidFields.push('Tax status');
    if (pricing.taxable && !pricing.taxExempt && this.asNumber(pricing.taxRatePercent) <= 0) missingFields.push('Tax rate');
    if (this.asNumber(pricing.customerFinalApprovedPrice) <= 0) missingFields.push('Final approved price');
    if (pricing.manualOverride?.enabled) {
      if (this.asNumber(pricing.manualOverride.finalPrice) <= 0) missingFields.push('Manual final price');
      if (!pricing.manualOverride.reason?.trim()) missingFields.push('Override reason');
    }

    const contentComplete = missingFields.length === 0 && invalidFields.length === 0;
    const saved = pricing.pricingConfirmed === true && !!pricing.confirmedAt;
    return { complete: contentComplete && saved, contentComplete, saved, missingFields, invalidFields };
  }

  pricingFieldInvalid(label: string): boolean {
    const result = this.getPricingValidationResult();
    return result.missingFields.includes(label) || result.invalidFields.includes(label);
  }

  private hydratePricingState(forceMarginDefault: boolean): void {
    const current = this.order.pricing;
    const next: FabricationOrderPricing = {
      materialCost: this.asNumber(current?.materialCost),
      fabricationLaborCost: this.asNumber(current?.fabricationLaborCost),
      machineCost: this.asNumber(current?.machineCost),
      directLaborHours: this.asNumber(current?.directLaborHours),
      baseLaborRate: this.asNumber(current?.baseLaborRate),
      laborBurdenPercent: this.asNumber(current?.laborBurdenPercent),
      loadedLaborRate: this.asNumber(current?.loadedLaborRate),
      overheadCost: this.asNumber(current?.overheadCost),
      connectionsCost: this.asNumber(current?.connectionsCost),
      reinforcementCost: this.asNumber(current?.reinforcementCost),
      packagingCost: this.asNumber(current?.packagingCost),
      deliveryCost: this.asNumber(current?.deliveryCost),
      otherCharges: this.asNumber(current?.otherCharges),
      totalInternalCost: this.asNumber(current?.totalInternalCost),
      profitMarginPercent: forceMarginDefault
        ? 22.5
        : (current?.profitMarginPercent == null ? 22.5 : this.asNumber(current.profitMarginPercent)),
      profitAmount: this.asNumber(current?.profitAmount),
      sellingPriceBeforeTax: this.asNumber(current?.sellingPriceBeforeTax),
      taxable: current?.taxable ?? true,
      taxExempt: current?.taxExempt ?? false,
      taxRatePercent: this.asNumber(current?.taxRatePercent),
      taxableSubtotal: this.asNumber(current?.taxableSubtotal),
      salesTaxAmount: this.asNumber(current?.salesTaxAmount),
      finalSellingPrice: this.asNumber(current?.finalSellingPrice),
      customerFabricationPrice: this.asNumber(current?.customerFabricationPrice),
      customerDeliveryOther: this.asNumber(current?.customerDeliveryOther),
      customerSubtotal: this.asNumber(current?.customerSubtotal),
      customerSalesTax: this.asNumber(current?.customerSalesTax),
      customerFinalApprovedPrice: this.asNumber(current?.customerFinalApprovedPrice),
      syncRatePolicy: current?.syncRatePolicy ?? this.defaultSyncRatePolicy(),
      catalogSyncStatus: current?.catalogSyncStatus,
      pricingIssues: current?.pricingIssues ?? [],
      pieceCostBreakdowns: current?.pieceCostBreakdowns ?? [],
      pricingConfirmed: current?.pricingConfirmed ?? false,
      calculatedAt: current?.calculatedAt,
      calculatedBy: current?.calculatedBy,
      confirmedAt: current?.confirmedAt,
      confirmedBy: current?.confirmedBy,
      manualOverride: {
        enabled: current?.manualOverride?.enabled ?? false,
        finalPrice: this.asNumber(current?.manualOverride?.finalPrice),
        reason: current?.manualOverride?.reason ?? '',
        updatedAt: current?.manualOverride?.updatedAt,
        updatedBy: current?.manualOverride?.updatedBy
      }
    };

    this.order.pricing = next;
    this.refreshPricingDerivedValues(false);
  }

  refreshPricingFromCurrentCosts(): void {
    const existingSavedMaterialCost = this.pricing.materialCost;
    const ratePolicy = this.pricing.syncRatePolicy ?? this.defaultSyncRatePolicy();
    this.pricing.syncRatePolicy = ratePolicy;
    const result = this.costCalculationService.calculate(this.order, this.pricingCatalog, ratePolicy);
    this.order.pieces = result.updatedPieces;

    const summary = result.breakdown;
    const pricing = this.pricing;
    pricing.metalMaterialCost = this.moneyRound(summary.metalMaterialCost);
    pricing.insulationMaterialCost = this.moneyRound(summary.insulationMaterialCost);
    pricing.insulationLaborCost = this.moneyRound(summary.insulationLaborCost);
    pricing.materialCost = this.moneyRound(summary.metalMaterialCost);
    pricing.fabricationLaborCost = this.moneyRound(summary.fabricationLaborCost);
    pricing.machineCost = this.moneyRound(summary.machineCost);
    pricing.directLaborHours = summary.directLaborHours;
    pricing.baseLaborRate = summary.baseLaborRate;
    pricing.laborBurdenPercent = summary.laborBurdenPercent;
    pricing.loadedLaborRate = summary.loadedLaborRate;
    pricing.overheadCost = summary.overheadCost;
    pricing.connectionsCost = this.moneyRound(summary.connectionsCost);
    pricing.reinforcementCost = this.moneyRound(summary.reinforcementCost);
    pricing.packagingCost = this.moneyRound(summary.packagingCost);
    pricing.pricingIssues = summary.issues;
    pricing.pieceCostBreakdowns = summary.pieceBreakdowns;
    pricing.catalogSynchronizationCompleted = true;
    pricing.catalogSyncStatus = 'ok';
    this.catalogSyncIssueCount = summary.issues.length;

    if (isDevMode()) {
      for (const piece of result.updatedPieces) {
        console.debug('[SHOP MATERIAL COST PIECE]', {
          pieceId: piece.id,
          materialId: piece.materialId,
          materialRateId: piece.materialThicknessRateId,
          gauge: piece.gauge,
          thickness: piece.thicknessInches,
          areaSqFt: piece.developedAreaFt2 ?? piece.estimatedAreaFt2,
          weightLb: piece.estimatedWeightLb,
          quantity: piece.quantity,
          pricingBasis: piece.pricingBasisSnapshot,
          materialRateSnapshot: piece.materialRateSnapshot,
          calculatedMaterialCost: piece.materialCostSnapshot
        });
      }
      console.debug('[SHOP MATERIAL COST SYNC]', {
        piecesCount: result.updatedPieces.length,
        calculatedMaterialCost: summary.totalMaterialCost,
        existingSavedMaterialCost,
        manualOverrideEnabled: this.pricing.manualOverride?.enabled === true,
        finalMaterialCost: pricing.materialCost
      });
    }

    if (summary.issues.length) {
      this.pricingSaveError = summary.issues.map(item => item.message).join(' ');
    } else {
      this.pricingSaveError = '';
    }

    this.refreshPricingDerivedValues();
  }

  refreshPricingDerivedValues(markPricingDirty = true): void {
    const pricing = this.pricing;

    const marginPercent = this.clamp(this.asNumber(pricing.profitMarginPercent), 0, 99.99);
    const isTaxable = !!pricing.taxable && !pricing.taxExempt;
    const taxRate = isTaxable ? this.clamp(this.asNumber(pricing.taxRatePercent), 0, 100) : 0;

    const totalInternal = this.moneyRound(
      this.asNumber(pricing.materialCost)
      + this.asNumber(pricing.insulationMaterialCost)
      + this.asNumber(pricing.insulationLaborCost)
      + this.asNumber(pricing.fabricationLaborCost)
      + this.asNumber(pricing.machineCost)
      + this.asNumber(pricing.overheadCost)
      + this.asNumber(pricing.connectionsCost)
      + this.asNumber(pricing.reinforcementCost)
      + this.asNumber(pricing.packagingCost)
    );

    const sellingBeforeTax = marginPercent >= 99.99
      ? 0
      : this.moneyRound(totalInternal / (1 - marginPercent / 100));
    const profitAmount = this.moneyRound(sellingBeforeTax - totalInternal);
    const deliveryOther = this.moneyRound(this.asNumber(pricing.deliveryCost) + this.asNumber(pricing.otherCharges));
    const taxableSubtotal = this.moneyRound(sellingBeforeTax + deliveryOther);
    const salesTax = isTaxable
      ? this.moneyRound(taxableSubtotal * (taxRate / 100))
      : 0;
    const finalSelling = this.moneyRound(taxableSubtotal + salesTax);

    pricing.profitMarginPercent = marginPercent;
    pricing.taxRatePercent = taxRate;
    pricing.taxable = isTaxable;
    pricing.taxExempt = !isTaxable;

    pricing.totalInternalCost = totalInternal;
    pricing.sellingPriceBeforeTax = sellingBeforeTax;
    pricing.profitAmount = profitAmount;
    pricing.taxableSubtotal = taxableSubtotal;
    pricing.salesTaxAmount = salesTax;
    pricing.finalSellingPrice = finalSelling;

    pricing.customerFabricationPrice = sellingBeforeTax;
    pricing.customerDeliveryOther = deliveryOther;
    pricing.customerSubtotal = taxableSubtotal;
    pricing.customerSalesTax = salesTax;

    const overrideEnabled = !!pricing.manualOverride?.enabled;
    const overridePrice = this.asNumber(pricing.manualOverride?.finalPrice);
    pricing.customerFinalApprovedPrice = overrideEnabled && overridePrice > 0
      ? this.moneyRound(overridePrice)
      : finalSelling;

    if (markPricingDirty) {
      pricing.pricingConfirmed = false;
      pricing.confirmedAt = undefined;
      pricing.confirmedBy = undefined;
    }
    this.order.manufacturingCost = totalInternal;
    this.order.finalFabricationPrice = pricing.customerFinalApprovedPrice;
  }

  onTaxModeChange(mode: 'taxable' | 'exempt'): void {
    const pricing = this.pricing;
    pricing.taxable = mode === 'taxable';
    pricing.taxExempt = mode === 'exempt';
    if (pricing.taxExempt) {
      pricing.taxRatePercent = 0;
    }
    this.refreshPricingDerivedValues();
  }

  onManualOverrideToggle(enabled: boolean): void {
    const pricing = this.pricing;
    pricing.manualOverride = pricing.manualOverride ?? {
      enabled: false,
      finalPrice: 0,
      reason: ''
    };
    pricing.manualOverride.enabled = enabled;
    pricing.manualOverride.updatedAt = new Date().toISOString();
    pricing.manualOverride.updatedBy = this.pricingActor();
    this.refreshPricingDerivedValues();
  }

  async savePricing(): Promise<void> {
    this.pricingSaveError = '';
    this.refreshPricingDerivedValues();

    const validation = this.getPricingValidationResult();
    if (!validation.contentComplete) {
      this.pricingSaveError = this.pricingValidationMessage(validation);
      return;
    }

    const now = new Date().toISOString();
    const actor = this.pricingActor();
    const pricing = this.pricing;
    if (isDevMode()) {
      console.debug('[SHOP MATERIAL COST SAVE]', {
        materialCost: pricing.materialCost,
        catalogSyncStatus: pricing.catalogSyncStatus,
        pieceBreakdowns: pricing.pieceCostBreakdowns?.map(item => ({
          pieceId: item.pieceId,
          pricingBasis: item.pricingBasis,
          rate: item.rate,
          metalCost: item.metalCost
        })) ?? [],
        manualOverrideEnabled: pricing.manualOverride?.enabled === true
      });
    }
    pricing.calculatedAt = now;
    pricing.calculatedBy = actor;
    pricing.confirmedAt = now;
    pricing.confirmedBy = actor;
    pricing.pricingConfirmed = true;

    const saved = await this.saveDraft();
    if (!saved) {
      pricing.pricingConfirmed = false;
      pricing.confirmedAt = undefined;
      pricing.confirmedBy = undefined;
      this.pricingSaveError = this.saveError;
      return;
    }

    this.snackBar.open('Pricing saved and confirmed.', 'Close', { duration: 4000 });
    this.setWorkspaceTab('pricing');
  }

  private pricingValidationMessage(validation = this.getPricingValidationResult()): string {
    const issues = [...validation.missingFields, ...validation.invalidFields];
    return issues.length ? `Complete pricing: ${issues.join(', ')}.` : 'Save pricing before generating the approval PDF.';
  }

  private pricingActor(): string {
    return (this.order.updatedBy || this.order.createdBy || this.order.requestedBy || 'shop-user').trim();
  }

  private moneyRound(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private asNumber(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  private defaultSyncRatePolicy(): SyncRatePolicy {
    const status = this.order.status;
    if (status === 'Approved' || status === 'Pending Approval' || status === 'In Production' || status === 'Completed') {
      return 'use_saved_order_rates';
    }
    return 'refresh_with_current_catalog_rates';
  }

  formatMoney(value: number | undefined): string {
    const amount = Number(value || 0);
    return amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  }


  importTxt(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const pieces = this.parseDuctText(text);

      if (!pieces.length) {
        alert('No valid duct pieces were found in the TXT. Use lines like: DUCT 30x12x59 26ga S&D qty 2');
        input.value = '';
        return;
      }

      this.order.pieces.push(...pieces);
      this.selectedPieceId = pieces[pieces.length - 1]?.id ?? this.selectedPieceId;
      this.recalculateWeights(false);
      this.saveDraft();
      this.txtImportMessage = `Imported ${pieces.length} piece(s) from TXT.`;
      input.value = '';
    };
    reader.readAsText(file);
  }

  exportTxt() {
    const lines = [
      `SHOP FABRICATION ORDER: ${this.order.id}`,
      `PROJECT: ${this.order.projectName || ''}`,
      `CUSTOMER: ${this.order.customerName || ''}`,
      `REQUESTED BY: ${this.order.requestedBy || ''}`,
      `DATE REQUIRED: ${this.order.dateRequired || ''}`,
      '',
      'DUCT LIST',
      ...this.order.pieces.map((piece, index) => this.pieceToTxtLine(piece, index + 1))
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${this.order.id || 'shop-order'}-duct-list.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  private pieceToTxtLine(piece: FabricationPiece, index: number): string {
    const dims = piece.dimensions;
    const qty = `qty ${piece.quantity}`;
    const gauge = piece.gauge ? `${piece.gauge}ga` : 'N/A';
    const conn = `${piece.inletConnection}/${piece.outletConnection}`;

    if (piece.builderKind === 'transition') {
      return `${index}. TRANSITION ${dims['widthA']}x${dims['heightA']} TO ${dims['widthB']}x${dims['heightB']} L=${dims['length']} ${gauge} ${conn} ${qty}`;
    }

    if (piece.builderKind === 'elbow90' || piece.builderKind === 'elbow45') {
      return `${index}. ELBOW ${dims['angle'] || (piece.builderKind === 'elbow90' ? 90 : 45)} ${dims['width']}x${dims['height']} R=${dims['radius']} N1=${dims['inletNeck']} N2=${dims['outletNeck']} ${gauge} ${conn} ${qty}`;
    }

    if (piece.builderKind === 'offset') {
      return `${index}. OFFSET ${dims['width']}x${dims['height']}x${dims['length']} ${gauge} ${conn} ${qty}`;
    }

    return `${index}. DUCT ${dims['width']}x${dims['height']}x${dims['length']} ${gauge} ${conn} ${qty}`;
  }

  private parseDuctText(text: string): FabricationPiece[] {
    return text
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => !!line && !line.startsWith('#') && !line.startsWith('//'))
      .map(line => this.parseDuctLine(line))
      .filter((piece): piece is FabricationPiece => !!piece);
  }

  private parseDuctLine(line: string): FabricationPiece | null {
    const normalized = line.replace(/^\d+\s*[.)-]\s*/, '').trim();
    const lower = normalized.toLowerCase();

    if (lower.includes('project:') || lower.includes('customer:') || lower.includes('duct list')) return null;

    const gauge = this.parseGauge(normalized);
    const quantity = this.parseQuantity(normalized);
    const connection = this.parseConnection(normalized);
    const sizes = this.parseSizes(normalized);

    if (/\b(trans|transition|reducer|taper|reduccion|reducción)\b/.test(lower) || (lower.includes(' to ') && sizes.length >= 2)) {
      if (sizes.length < 2) return null;
      return this.createImportedPiece('transition', {
        widthA: sizes[0][0],
        heightA: sizes[0][1],
        widthB: sizes[1][0],
        heightB: sizes[1][1],
        length: this.parseNamedNumber(normalized, ['length', 'long', 'l', 'lg']) || this.parseLooseLength(normalized, sizes) || 36
      }, quantity, gauge, connection, normalized);
    }

    if (/\b(offset|ese)\b/.test(lower)) {
      const size = sizes[0];
      if (!size) return null;
      return this.createImportedPiece('offset', {
        width: size[0],
        height: size[1],
        length: size[2] || this.parseNamedNumber(normalized, ['length', 'long', 'l', 'lg']) || 36
      }, quantity, gauge, connection, normalized);
    }

    if (/\b(elbow|codo)\b/.test(lower) || /\b(90|45)\s*(?:°|deg|degree)?\b/.test(lower)) {
      const size = sizes[0];
      if (!size) return null;
      const angle = /\b45\b/.test(lower) ? 45 : 90;
      const fittingId = angle === 45 ? 'elbow-45' : 'elbow-90';
      return this.createImportedPiece(fittingId, {
        width: size[0],
        height: size[1],
        radius: this.parseNamedNumber(normalized, ['radius', 'radio', 'r']) || size[0],
        angle,
        inletNeck: this.parseNamedNumber(normalized, ['inletNeck', 'inlet', 'leg1', 'pata1', 'n1']) || 6,
        outletNeck: this.parseNamedNumber(normalized, ['outletNeck', 'outlet', 'leg2', 'pata2', 'n2']) || 6
      }, quantity, gauge, connection, normalized);
    }

    const size = sizes[0];
    if (!size) return null;
    return this.createImportedPiece('rectangular-duct', {
      width: size[0],
      height: size[1],
      length: size[2] || this.parseNamedNumber(normalized, ['length', 'long', 'l', 'lg']) || this.parseLooseLength(normalized, sizes) || 59
    }, quantity, gauge, connection, normalized);
  }

  private createImportedPiece(
    fittingId: string,
    dimensions: Record<string, string | number>,
    quantity: number,
    gauge: string,
    connection: ConnectionType,
    sourceLine: string
  ): FabricationPiece | null {
    const fitting = this.library.fittings.find(item => item.id === fittingId);
    if (!fitting) return null;

    const defaultMaterialId = this.pricingCatalog.defaults.defaultMaterialId || 'galvanized_steel';
    const material = this.activeMaterials.find(item => item.id === defaultMaterialId)
      || this.activeMaterials.find(item => item.id === 'galvanized_steel')
      || this.activeMaterials[0];
    const materialRate = material
      ? this.activeMaterialRates.find(rate => rate.materialId === material.id && this.sameGaugeLabel(rate.gaugeLabel, gauge))
      : undefined;
    const materialRateValue = material?.pricingBasis === 'cost_per_lb'
      ? Number(materialRate?.costPerLb || 0)
      : material?.pricingBasis === 'cost_per_sq_ft'
        ? Number(materialRate?.costPerSqFt || 0)
        : material?.pricingBasis === 'cost_per_sheet'
          ? Number(materialRate?.costPerSheet || 0)
          : 0;

    const piece: FabricationPiece = {
      id: crypto.randomUUID(),
      fittingId: fitting.id,
      fittingName: fitting.name,
      spanishAlias: fitting.spanishAlias,
      category: fitting.category,
      image: fitting.image,
      builderKind: fitting.builderKind,
      variant: fitting.builderKind === 'transition' ? 'Centered' : (fitting.id === 'rectangular-duct' ? 'Duct' : undefined),
      horizontalDirection: fitting.builderKind === 'transition' ? 'Right' : undefined,
      verticalDirection: fitting.builderKind === 'transition' ? 'Up' : undefined,
      dimensions,
      gauge,
      material: material?.name || 'Galvanized Steel',
      materialId: material?.id,
      materialCode: material?.code,
      materialCategory: material?.category,
      materialNameSnapshot: material?.name || 'Galvanized Steel',
      materialThicknessRateId: materialRate?.id,
      thicknessInches: this.toOptionalNumber(materialRate?.thicknessInches),
      thicknessInchesSnapshot: this.toOptionalNumber(materialRate?.thicknessInches),
      thicknessMm: this.toOptionalNumber(materialRate?.thicknessMm),
      weightLbPerSqFtSnapshot: this.toOptionalNumber(materialRate?.weightLbPerSqFt),
      thicknessSourceSnapshot: materialRate?.thicknessSource,
      weightSourceSnapshot: materialRate?.weightSource,
      pricingBasisSnapshot: material?.pricingBasis,
      costBasisSnapshot: material?.pricingBasis,
      materialRateSnapshot: materialRateValue,
      wastePercentSnapshot: this.toOptionalNumber(materialRate?.wastePercent),
      sheetWidthInchesSnapshot: this.toOptionalNumber(materialRate?.sheetWidthInches),
      sheetLengthInchesSnapshot: this.toOptionalNumber(materialRate?.sheetLengthInches),
      quantity,
      inletConnection: connection,
      outletConnection: connection,
      connectionNote: 'Imported from TXT',
      notes: sourceLine,
      constructionType: this.constructionType ?? 'Single Wall',
      insulation: undefined
    };

    const calculated = this.weightCalc.applyCalculation(piece);
    calculated.materialCostSnapshot = this.selectedRateMaterialCostSnapshot(calculated, material, materialRate);
    return fitting.id === 'rectangular-duct'
      ? this.withRectangularTechnicalProfile(calculated)
      : calculated;
  }

  private parseSizes(line: string): number[][] {
    const sizes: number[][] = [];
    const pattern = /(\d+(?:\.\d+)?)\s*(?:x|\*|×)\s*(\d+(?:\.\d+)?)(?:\s*(?:x|\*|×)\s*(\d+(?:\.\d+)?))?/gi;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(line)) !== null) {
      sizes.push([Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : 0]);
    }

    return sizes;
  }

  private parseGauge(line: string): string {
    const explicit = line.match(/\b(?:gauge|ga|g)\s*[:=]?\s*(10|12|14|16|18|20|22|24|26|28|30)\b/i);
    if (explicit) return explicit[1];

    const suffix = line.match(/\b(10|12|14|16|18|20|22|24|26|28|30)\s*(?:ga|gauge|g)\b/i);
    if (suffix) return suffix[1];

    const loose = line.match(/\b(10|12|14|16|18|20|22|24|26|28|30)\b/);
    return loose?.[1] ?? this.gauge ?? '26';
  }

  private parseQuantity(line: string): number {
    const match = line.match(/\b(?:qty|quantity|cant|cantidad|pcs|pieces|pzs?|ea)\s*[:=]?\s*(\d+)\b/i);
    return match ? Math.max(1, Number(match[1])) : 1;
  }

  private parseConnection(line: string): ConnectionType {
    const upper = line.toUpperCase();
    if (upper.includes('TDF')) return 'TDF';
    if (upper.includes('TDC')) return 'TDC';
    if (upper.includes('S&D') || /\bSD\b/.test(upper) || upper.includes('S/D')) return 'S&D';
    if (upper.includes('SLIP')) return 'Slip';
    if (upper.includes('DRIVE')) return 'Drive';
    if (upper.includes('RAW')) return 'Raw Edge';
    return this.inletConnection;
  }

  private parseNamedNumber(line: string, names: string[]): number | null {
    for (const name of names) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = line.match(new RegExp(`\\b${escaped}\\b\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)`, 'i'));
      if (match) return Number(match[1]);
    }
    return null;
  }

  private parseLooseLength(line: string, sizes: number[][]): number | null {
    const withoutSizes = line.replace(/\d+(?:\.\d+)?\s*(?:x|\*|×)\s*\d+(?:\.\d+)?(?:\s*(?:x|\*|×)\s*\d+(?:\.\d+)?)?/gi, ' ');
    const numberMatches = Array.from(withoutSizes.matchAll(/\b\d+(?:\.\d+)?\b/g)).map(match => Number(match[0]));
    const filtered = numberMatches.filter(value => ![16, 18, 20, 22, 24, 26, 45, 90].includes(value));
    return filtered[0] ?? null;
  }


  async saveDraft(): Promise<boolean> {
    this.isSaving = true;
    this.saveError = '';
    this.recalculateTotalsOnOrder();
    try {
      await this.orderStore.saveDraft(this.order);
      return true;
    } catch (error) {
      const firebaseError = this.getFirebaseError(error);
      console.error('[SHOP] Save draft failed', {
        code: firebaseError?.code,
        message: firebaseError?.message,
        name: firebaseError?.name,
        error
      });
      this.saveError = this.messageForSaveError(error);
      return false;
    } finally {
      this.isSaving = false;
    }
  }

  async submitForApproval() {
    await this.changeStatus('Pending Approval');
  }

  async approveOrder() {
    await this.changeStatus('Approved');
  }

  async sendToProduction() {
    await this.changeStatus('In Production');
  }

  async completeOrder() {
    await this.changeStatus('Completed');
  }

  async cancelOrder() {
    if (!confirm('Cancel this fabrication order?')) return;
    await this.changeStatus('Cancelled');
  }

  private async changeStatus(status: FabricationOrder['status']) {
    this.isSaving = true;
    this.saveError = '';
    this.recalculateTotalsOnOrder();
    try {
      this.order.status = status;
      await this.orderStore.save(this.order);
      await this.orderStore.updateStatus(this.order, status);
      this.saveMessage = `Order ${this.order.orderNumber} updated to ${status}.`;
    } catch (error) {
      console.error('[SHOP] Status update failed', error);
      this.saveError = 'Could not update order status. Check Firestore permissions or connection.';
    } finally {
      this.isSaving = false;
    }
  }

  private recalculateTotalsOnOrder() {
    this.order.totalAreaFt2 = this.totalAreaFt2;
    this.order.totalWeightLb = this.totalWeightLb;
    this.order.totalPieces = this.order.pieces.reduce((sum, p) => sum + Number(p.quantity || 1), 0);
  }

  private messageForSaveError(error: unknown): string {
    const code = this.normalizeErrorCode(this.getFirebaseError(error)?.code);
    if (code === 'permission-denied') {
      return 'You do not have permission to save this fabrication order.';
    }
    if (code === 'unauthenticated') {
      return 'Your session is not authenticated. Sign in again.';
    }
    if (code === 'unavailable') {
      return 'Firestore is temporarily unavailable. Try again.';
    }
    if (code === 'invalid-argument') {
      return 'The fabrication order contains invalid data and could not be saved.';
    }
    return 'Could not save the fabrication order.';
  }

  private getFirebaseError(error: unknown): { code?: string; message?: string; name?: string } | null {
    if (!error || typeof error !== 'object') {
      return null;
    }
    const candidate = error as { code?: unknown; message?: unknown; name?: unknown };
    const code = typeof candidate.code === 'string' ? candidate.code : undefined;
    const message = typeof candidate.message === 'string' ? candidate.message : undefined;
    const name = typeof candidate.name === 'string' ? candidate.name : undefined;
    if (!code && !message && !name) {
      return null;
    }
    return { code, message, name };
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

  async printApproval() {
    if (!this.isBrowser) {
      return;
    }

    if (!(this.order.pieces ?? []).length) {
      return;
    }

    this.refreshPricingDerivedValues(false);
    const validation = this.getPricingValidationResult();
    if (!validation.complete) {
      this.setWorkspaceTab('pricing');
      this.pricingSaveError = validation.contentComplete && !validation.saved
        ? 'Save pricing before generating the approval PDF.'
        : this.pricingValidationMessage(validation);
      this.snackBar.open(this.pricingSaveError, 'Close', { duration: 6000 });
      setTimeout(() => {
        document.getElementById('order-pricing-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.querySelector<HTMLElement>('#order-pricing-panel .pricing-field-invalid input, #order-pricing-panel .pricing-field-invalid textarea')?.focus();
      });
      return;
    }

    await this.saveDraft();
    if (this.saveError) {
      return;
    }

    const orderId = this.order.id;
    const url = this.router.serializeUrl(
      this.router.createUrlTree(['/dashboard/shop/orders', orderId, 'approval-print'])
    );
    window.open(url, '_blank', 'noopener,noreferrer');

    if (isDevMode()) {
      console.table(
        this.order.pieces.map((piece, index) => ({
          index,
          id: piece.id,
          width: piece.dimensions?.['width'] ?? piece.dimensions?.['widthA'] ?? 0,
          height: piece.dimensions?.['height'] ?? piece.dimensions?.['heightA'] ?? 0,
          length: piece.dimensions?.['length'] ?? 0
        }))
      );

      if (this.order.pieces.length > 1) {
        console.log('[SHOP PRINT] same reference:', this.order.pieces[0] === this.order.pieces[1]);
      }
    }
  }

  clearOrder() {
    if (!confirm('Clear current order? Unsaved changes will be lost.')) return;
    this.order = this.orderStore.newOrder();
    this.hydratePricingState(true);
    this.selectedPieceId = '';
    this.saveMessage = '';
    this.saveError = '';
  }
}
