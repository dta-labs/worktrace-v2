import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, isDevMode } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDividerModule } from '@angular/material/divider';
import { MatCardModule } from '@angular/material/card';
import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatChipSet, MatChip } from '@angular/material/chips';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatTableModule } from '@angular/material/table';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { combineLatest, Subscription } from 'rxjs';
import { DriveSettingsService } from '../../../../core/services/drive-settings.service';
import { BidsSettingsService } from '../../../../core/services/bids-settings.service';
import { DriveFunctionsService } from '../../../../core/services/drive-functions.service';
import { ShopPricingCatalogService } from '../../../../shop/services/shop-pricing-catalog.service';
import { SheetMaterialTechnicalService } from '../../../../shop/services/sheet-material-technical.service';
import { ShopPricingAdminService, ShopPricingPermissions } from '../../../../core/services/shop-pricing-admin.service';
import { ShopPricingDefaults, MaterialThicknessRate, ShopInsulationProduct, InsulationRate, ShopMaterialCatalogItem, ShopMachine } from '../../../../shop/models/pricing-catalog.models';
import { DEFAULT_SHOP_PRICING_DEFAULTS } from '../../../../shop/libraries/pricing/default-shop-pricing-catalog';

import { ThemeService } from "@app/core/theme/theme.service";

type ThemeId = 'dark' | 'midnight' | 'light' | 'aurora' | 'system';
type DensityId = 'compact' | 'comfortable' | 'spacious';
type WorkerFolderNamingMode = 'last_first' | 'first_last' | 'last_only' | 'first_only';
type CatalogPermissionState = 'loading' | 'allowed' | 'denied';

@Component({
  selector: 'app-settings-page',
  imports: [
    CommonModule,
    FormsModule,
    MatDividerModule,
    MatCheckboxModule,
    MatCardModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatIconModule,
    MatChipSet,
    MatChip,
    MatListModule,
    MatMenuModule,
    MatTooltipModule,
    MatTableModule,
    MatExpansionModule,
    MatSlideToggleModule
  ],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss'
})
export class SettingsPageComponent implements OnInit, OnDestroy {
  themeService = inject(ThemeService);

  selectedTheme: ThemeId = this.themeService.current();
  selectedDensity: DensityId = 'comfortable';

  readonly themeOptions = [
    { id: 'system', label: 'System Default', description: 'Follow the operating system preferences.', family: 'system' },
    { id: 'dark', label: 'Dark', description: 'Balanced dark interface with blue accents.', family: 'dark' },
    { id: 'midnight', label: 'Midnight', description: 'Elegant deep-blue dashboard style.', family: 'dark' },
    { id: 'light', label: 'Light', description: 'Bright workspace for office and estimating tasks.', family: 'light' },
    { id: 'aurora', label: 'Aurora', description: 'Light theme with modern color accents.', family: 'light' },
  ] as const;

  readonly densityOptions = [
    { id: 'compact', label: 'Compact', description: 'More information visible on screen.' },
    { id: 'comfortable', label: 'Comfortable', description: 'Balanced spacing for daily use.' },
    { id: 'spacious', label: 'Spacious', description: 'Larger spacing for a calmer layout.' },
  ] as const;

  readonly workerNamingOptions: { id: WorkerFolderNamingMode; label: string; description: string }[] = [
    { id: 'last_first', label: 'Last name + first name', description: 'Example: GONZALEZ YOANNY' },
    { id: 'first_last', label: 'First name + last name', description: 'Example: YOANNY GONZALEZ' },
    { id: 'last_only', label: 'Last name only', description: 'Example: GONZALEZ' },
    { id: 'first_only', label: 'First name only', description: 'Example: YOANNY' },
  ];

  readonly darkThemeOptions = this.themeOptions.filter((option) => option.family === 'dark');
  readonly lightThemeOptions = this.themeOptions.filter((option) => option.family === 'light');

  private driveSettings = inject(DriveSettingsService);
  private bidsSettings = inject(BidsSettingsService);
  private driveFns = inject(DriveFunctionsService);
  private shopPricingCatalog = inject(ShopPricingCatalogService);
  private sheetMaterialTechnical = inject(SheetMaterialTechnicalService);
  private shopPricingAdmin = inject(ShopPricingAdminService);
  private hrSub?: Subscription;
  private bidsSub?: Subscription;
  private shopPricingSupplementalSub?: Subscription;
  private shopPricingPermissionsSub?: Subscription;

  bidsLoading = true;
  bidsSaving = false;
  bidsError = '';
  bidsSavedMsg = '';
  bidsInfoMsg = '';
  bidsValidating = false;
  bidsValidateMsg = '';

  bidsEnabled = true;
  bidsRootFolderId = '';
  bidsRootFolderName = '';
  bidsRootFolderUrl = '';
  bidsLocationType: 'myDrive' | 'sharedDrive' = 'myDrive';
  bidsSupportsAllDrives = false;

  driveLoading = true;
  driveSaving = false;
  driveError = '';
  driveSavedMsg = '';
  driveValidating = false;
  driveValidateMsg = '';

  driveEnabled = true;
  driveRootFolderId = '';
  driveRootFolderName = '';
  driveRootFolderUrl = '';
  driveLocationType: 'myDrive' | 'sharedDrive' = 'myDrive';
  driveSupportsAllDrives = false;
  driveHumanResourcesFolderName = '07-HUMAN RESOURCES';
  driveWorkersFolderName = 'WORKERS';
  workerFolderNamingMode: WorkerFolderNamingMode = 'last_first';

  bidFolderTemplate: string[] = this.defaultBidTemplate();
  workerSubfolderTemplate: string[] = this.defaultWorkerTemplate();

  shopPricingSubtab: 'materials' | 'insulation' | 'laborMachines' | 'connectionsReinforcement' | 'taxesMargin' | 'pricingHistory' = 'materials';
  shopPricingLoading = true;
  shopPricingSaving = false;
  shopPricingError = '';
  shopPricingSavedMsg = '';
  shopPricingPermissionsLoading = true;
  catalogPermissionState: CatalogPermissionState = 'loading';
  materialsLoaded = false;
  ratesLoaded = false;
  materialsLoadError = '';
  ratesLoadError = '';
  catalogTechnicalError = '';
  readonly isDevelopment = isDevMode();

  shopPricingPermissions: ShopPricingPermissions = {
    viewPricingCatalog: true,
    managePricingCatalog: false,
    editMaterialRates: false,
    editInsulationRates: false
  };

  shopMaterials: ShopMaterialCatalogItem[] = [];
  shopMaterialRates: MaterialThicknessRate[] = [];
  readonly materialRateColumns = ['gaugeThickness', 'technicalThickness', 'weight', 'price', 'waste', 'status', 'active', 'actions'];
  expandedMaterialRateId: string | null = null;
  private readonly newMaterialRateIds = new Set<string>();
  shopInsulationProducts: ShopInsulationProduct[] = [];
  shopInsulationRates: InsulationRate[] = [];
  shopMachines: ShopMachine[] = [];
  shopPricingDefaults: ShopPricingDefaults = { ...DEFAULT_SHOP_PRICING_DEFAULTS };
  selectedShopMaterialIdForRates = '';

  ngOnInit(): void {
    this.bidsSub = this.bidsSettings.watch$().subscribe({
      next: (doc) => {
        this.bidsLoading = false;
        this.bidsError = '';

        this.bidsEnabled = doc?.enabled ?? true;
        this.bidsRootFolderId = doc?.rootFolderId ?? '';
        this.bidsRootFolderName = doc?.rootFolderName ?? '';
        this.bidsRootFolderUrl = doc?.rootFolderUrl ?? '';
        this.bidsLocationType = doc?.locationType ?? 'myDrive';
        this.bidsSupportsAllDrives = doc?.supportsAllDrives ?? (this.bidsLocationType === 'sharedDrive');

        const bidTemplate = Array.isArray(doc?.subfolderTemplate) ? doc.subfolderTemplate : null;
        this.bidFolderTemplate = (bidTemplate && bidTemplate.length ? bidTemplate : this.defaultBidTemplate()).slice();
        this.bidsInfoMsg = this.bidsRootFolderId
          ? ''
          : 'Bids root folder is not configured yet. Paste the BID root folder ID and save.';
      },
      error: (err) => {
        this.bidsLoading = false;
        this.bidsError = err?.message || 'Failed to load bid settings.';
      },
    });

    this.hrSub = this.driveSettings.watch$().subscribe({
      next: (doc) => {
        this.driveLoading = false;
        this.driveError = '';

        this.driveEnabled = doc?.enabled ?? true;
        this.driveRootFolderId = doc?.rootFolderId ?? '';
        this.driveRootFolderName = doc?.rootFolderName ?? '';
        this.driveRootFolderUrl = doc?.rootFolderUrl ?? '';
        this.driveLocationType = doc?.locationType ?? 'myDrive';
        this.driveSupportsAllDrives = doc?.supportsAllDrives ?? (this.driveLocationType === 'sharedDrive');
        this.driveHumanResourcesFolderName = (doc?.humanResourcesFolderName ?? '07-HUMAN RESOURCES').toString().trim() || '07-HUMAN RESOURCES';
        this.driveWorkersFolderName = (doc?.workersFolderName ?? 'WORKERS').toString().trim() || 'WORKERS';
        this.workerFolderNamingMode = doc?.workerFolderNamingMode ?? 'last_first';

        const workerTemplate = Array.isArray(doc?.workerSubfolderTemplate) ? doc.workerSubfolderTemplate : null;
        this.workerSubfolderTemplate = this.normalizeWorkerTemplate(workerTemplate && workerTemplate.length ? workerTemplate : this.defaultWorkerTemplate());

        const legacyBidTemplate = Array.isArray(doc?.subfolderTemplate) ? doc.subfolderTemplate : null;
        const usingDefaultBidTemplate = JSON.stringify(this.bidFolderTemplate) === JSON.stringify(this.defaultBidTemplate());
        if (!this.bidsRootFolderId && usingDefaultBidTemplate && legacyBidTemplate?.length) {
          this.bidFolderTemplate = this.dedupeTemplate(legacyBidTemplate, this.defaultBidTemplate());
        }
      },
      error: (err) => {
        this.driveLoading = false;
        this.driveError = err?.message || 'Failed to load Drive settings.';
      },
    });

    void this.reloadShopMaterialsCatalog();

    this.shopPricingSupplementalSub = combineLatest([
      this.shopPricingCatalog.watchInsulationProducts$(),
      this.shopPricingCatalog.watchInsulationRates$(),
      this.shopPricingCatalog.watchMachines$(),
      this.shopPricingCatalog.watchDefaults$()
    ]).subscribe({
      next: ([products, rates, machines, defaults]) => {
        this.shopInsulationProducts = products.slice();
        this.shopInsulationRates = rates.slice();
        this.shopMachines = machines.map(machine => this.computedMachine(machine));
        this.shopPricingDefaults = {
          ...defaults,
          laborCostSettings: { ...DEFAULT_SHOP_PRICING_DEFAULTS.laborCostSettings!, ...defaults.laborCostSettings },
          overheadSettings: { ...DEFAULT_SHOP_PRICING_DEFAULTS.overheadSettings!, ...defaults.overheadSettings },
          machineEnergySettings: { ...DEFAULT_SHOP_PRICING_DEFAULTS.machineEnergySettings!, ...defaults.machineEnergySettings }
        };
      },
      error: error => console.error('[SHOP CONFIG] Supplemental pricing configuration failed', error)
    });

    this.shopPricingPermissionsSub = this.shopPricingAdmin.permissions$.subscribe({
      next: permissions => {
        this.shopPricingPermissions = permissions;
        this.shopPricingPermissionsLoading = false;
        this.catalogPermissionState = permissions.managePricingCatalog || permissions.editMaterialRates
          ? 'allowed'
          : 'denied';
        if (this.catalogPermissionState === 'allowed') {
          this.clearResidualShopPermissionError();
        }
      },
      error: error => {
        this.shopPricingPermissionsLoading = false;
        this.catalogPermissionState = 'denied';
        console.error('[SHOP CONFIG] Could not load user permissions', error);
      }
    });
  }

  ngOnDestroy(): void {
    this.hrSub?.unsubscribe();
    this.bidsSub?.unsubscribe();
    this.shopPricingSupplementalSub?.unsubscribe();
    this.shopPricingPermissionsSub?.unsubscribe();
  }

  closeMenus() { }

  resetAppearanceDraft() {
    this.selectedTheme = 'dark';
    this.selectedDensity = 'comfortable';
  }

  addBidTemplateRow() {
    this.bidFolderTemplate = [...this.bidFolderTemplate, ''];
  }

  removeBidTemplateRow(i: number) {
    if (this.bidFolderTemplate.length <= 1) return;
    this.bidFolderTemplate = this.bidFolderTemplate.filter((_, idx) => idx !== i);
  }

  resetBidTemplate() {
    this.bidFolderTemplate = this.defaultBidTemplate();
  }

  addWorkerTemplateRow() {
    this.workerSubfolderTemplate = [...this.workerSubfolderTemplate, ''];
  }

  removeWorkerTemplateRow(i: number) {
    if (this.workerSubfolderTemplate.length <= 1) return;
    this.workerSubfolderTemplate = this.workerSubfolderTemplate.filter((_, idx) => idx !== i);
  }

  resetWorkerTemplate() {
    this.workerSubfolderTemplate = this.defaultWorkerTemplate();
  }

  async validateBidRootFolder() {
    this.bidsValidateMsg = '';
    this.bidsError = '';
    const id = (this.bidsRootFolderId || '').trim();
    if (!id) {
      this.bidsValidateMsg = 'Paste the Google Drive Folder ID first.';
      return;
    }

    this.bidsValidating = true;
    try {
      const res = await this.driveFns.validateDriveFolder(id);
      if (!res?.success) {
        this.bidsValidateMsg = res?.message || 'Folder not accessible. Make sure the Service Account is shared as Editor.';
        return;
      }
      this.bidsRootFolderName = res.name || this.bidsRootFolderName || '';
      this.bidsRootFolderUrl = res.url || this.bidsRootFolderUrl || '';
      this.bidsValidateMsg = `OK: ${this.bidsRootFolderName || 'Folder validated'}`;
      setTimeout(() => (this.bidsValidateMsg = ''), 2500);
    } catch (e: any) {
      this.bidsValidateMsg = e?.message || 'Validation failed. Check Drive API + permissions.';
    } finally {
      this.bidsValidating = false;
    }
  }

  async validateHrRootFolder() {
    this.driveValidateMsg = '';
    this.driveError = '';
    const id = (this.driveRootFolderId || '').trim();
    if (!id) {
      this.driveValidateMsg = 'Paste the Google Drive Folder ID first.';
      return;
    }

    this.driveValidating = true;
    try {
      const res = await this.driveFns.validateDriveFolder(id);
      if (!res?.success) {
        this.driveValidateMsg = res?.message || 'Folder not accessible. Make sure the Service Account is shared as Editor.';
        return;
      }
      this.driveRootFolderName = res.name || this.driveRootFolderName || '';
      this.driveRootFolderUrl = res.url || this.driveRootFolderUrl || '';
      this.driveValidateMsg = `OK: ${this.driveRootFolderName || 'Folder validated'}`;
      setTimeout(() => (this.driveValidateMsg = ''), 2500);
    } catch (e: any) {
      this.driveValidateMsg = e?.message || 'Validation failed. Check Drive API + permissions.';
    } finally {
      this.driveValidating = false;
    }
  }

  async saveBidSettings() {
    this.bidsSaving = true;
    this.bidsError = '';
    this.bidsSavedMsg = '';

    try {
      const payload: any = {
        enabled: this.bidsEnabled,
        locationType: this.bidsLocationType,
        supportsAllDrives: this.bidsLocationType === 'sharedDrive',
        rootFolderId: (this.bidsRootFolderId || '').trim(),
        rootFolderName: (this.bidsRootFolderName || '').trim(),
        rootFolderUrl: (this.bidsRootFolderUrl || '').trim(),
        subfolderTemplate: this.dedupeTemplate(this.bidFolderTemplate, this.defaultBidTemplate()),
      };

      await this.bidsSettings.save(payload);
      this.bidsInfoMsg = payload.rootFolderId
        ? ''
        : 'Bids configuration was saved without a root folder. Paste the BID root folder ID when ready.';
      this.bidsSavedMsg = 'Bid configuration saved.';
      setTimeout(() => (this.bidsSavedMsg = ''), 2000);
    } catch (e: any) {
      this.bidsError = e?.message || 'Failed to save bid settings.';
    } finally {
      this.bidsSaving = false;
    }
  }

  async saveDriveSettings() {
    this.driveSaving = true;
    this.driveError = '';
    this.driveSavedMsg = '';

    try {
      const payload: any = {
        enabled: this.driveEnabled,
        locationType: this.driveLocationType,
        supportsAllDrives: this.driveLocationType === 'sharedDrive',
        humanResourcesFolderName: (this.driveHumanResourcesFolderName || '07-HUMAN RESOURCES').trim() || '07-HUMAN RESOURCES',
        workersFolderName: (this.driveWorkersFolderName || 'WORKERS').trim() || 'WORKERS',
        workerFolderNamingMode: this.workerFolderNamingMode,
        workerSubfolderTemplate: this.normalizeWorkerTemplate(this.workerSubfolderTemplate),
      };

      if ((this.driveRootFolderId || '').trim()) payload.rootFolderId = this.driveRootFolderId.trim();
      if ((this.driveRootFolderName || '').trim()) payload.rootFolderName = this.driveRootFolderName.trim();
      if ((this.driveRootFolderUrl || '').trim()) payload.rootFolderUrl = this.driveRootFolderUrl.trim();

      await this.driveSettings.save(payload);

      this.driveSavedMsg = 'HR configuration saved.';
      setTimeout(() => (this.driveSavedMsg = ''), 2000);
    } catch (e: any) {
      this.driveError = e?.message || 'Failed to save Drive settings.';
    } finally {
      this.driveSaving = false;
    }
  }

  workerFolderPreview(firstName = 'YOANNY', lastName = 'GONZALEZ'): string {
    const first = (firstName || '').trim().toUpperCase();
    const last = (lastName || '').trim().toUpperCase();

    switch (this.workerFolderNamingMode) {
      case 'first_last':
        return [first, last].filter(Boolean).join(' ');
      case 'last_only':
        return last || 'LASTNAME';
      case 'first_only':
        return first || 'FIRSTNAME';
      case 'last_first':
      default:
        return [last, first].filter(Boolean).join(' ');
    }
  }

  private dedupeTemplate(list: string[], fallback: string[]): string[] {
    const cleaned = list.map((s) => (s ?? '').trim()).filter((s) => !!s);
    const deduped: string[] = [];
    const seen = new Set<string>();

    for (const name of cleaned) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(name);
      }
    }

    return deduped.length ? deduped : fallback;
  }

  private defaultBidTemplate(): string[] {
    return [
      '01-BLUEPRINTS',
      '02-BID',
      '03-CONTRACTS',
      '04-VENDOR',
      '05-RFI',
      '06-TIME SHEET',
      '07-TOOLS AND RESOURCES',
      '08-INVOICE',
      '09-Budgets T&M',
      '10-SOFTWARE',
    ];
  }

  private normalizeWorkerTemplate(list?: string[] | null): string[] {
    const fallback = this.defaultWorkerTemplate();
    const cleaned = this.dedupeTemplate(list ?? fallback, fallback);

    const preferred = ['01-FOTO', '02-DOCUMENTOS'];
    const lower = new Set(cleaned.map((name) => name.toLowerCase()));
    const head = preferred.filter((name) => lower.has(name.toLowerCase()));
    for (const required of preferred) {
      if (!head.find((name) => name.toLowerCase() === required.toLowerCase())) head.push(required);
    }

    const tail = cleaned.filter((name) => !preferred.some((required) => required.toLowerCase() === name.toLowerCase()));
    return [...head, ...tail];
  }

  private defaultWorkerTemplate(): string[] {
    return [
      '01-FOTO',
      '02-DOCUMENTOS',
      '03-CERTIFICATIONS',
      '04-PAYROLL',
      '05-INCIDENTS',
      '06-OTHER',
    ];
  }

  changeTheme() {
    if (this.selectedTheme === 'system') {
      this.themeService.initFromStorage();
    } else {
      this.themeService.apply(this.selectedTheme);
    }
  }

  async saveShopPricingDefaults() {
    if (!this.shopPricingPermissions.managePricingCatalog) {
      this.shopPricingError = 'You do not have permission to update SHOP pricing defaults.';
      return;
    }

    this.shopPricingSaving = true;
    this.shopPricingError = '';
    this.shopPricingSavedMsg = '';

    try {
      const labor = this.shopPricingDefaults.laborCostSettings!;
      if (labor.rateOrigin === 'configured' && labor.rateMode !== 'LOADED_RATE' && labor.baseLaborRatePerHour == null) throw new Error('Base labor rate is missing.');
      if (labor.rateMode === 'LOADED_RATE' && labor.loadedLaborRatePerHour == null) throw new Error('Loaded labor rate is missing.');
      if (labor.rateOrigin === 'configured') labor.loadedLaborRatePerHour = this.loadedLaborRate;
      const overhead = this.shopPricingDefaults.overheadSettings!;
      if (overhead.allocationMethod === 'PER_DIRECT_LABOR_HOUR' && overhead.ratePerLaborHour == null) throw new Error('Overhead rate per direct labor hour is missing.');
      if (overhead.allocationMethod === 'PERCENT_OF_DIRECT_LABOR_COST' && overhead.percentOfDirectLabor == null) throw new Error('Overhead percent is missing.');
      await this.shopPricingCatalog.saveDefaults(this.shopPricingDefaults);
      this.shopPricingSavedMsg = 'SHOP pricing defaults saved.';
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2000);
    } catch (e: any) {
      this.shopPricingError = e?.message || 'Could not save SHOP pricing defaults.';
    } finally {
      this.shopPricingSaving = false;
    }
  }

  get isStarterCatalogEmpty(): boolean {
    return this.materialsLoaded
      && !this.shopPricingLoading
      && !this.shopPricingError
      && this.shopMaterials.length === 0;
  }

  get canLoadStarterCatalog(): boolean {
    return !this.shopPricingLoading
      && this.catalogPermissionState === 'allowed';
  }

  get loadedLaborRate(): number {
    const settings = this.shopPricingDefaults.laborCostSettings!;
    if (settings.rateOrigin === 'legacy_default' || settings.rateMode === 'LOADED_RATE') return Number(settings.loadedLaborRatePerHour ?? this.shopPricingDefaults.defaultShopLaborRate ?? 0);
    return Math.round(Number(settings.baseLaborRatePerHour ?? 0) * (1 + Number(settings.laborBurdenPercent ?? 0) / 100) * 100) / 100;
  }

  classifyLegacyLaborRate(asBase: boolean): void {
    const legacy = Number(this.shopPricingDefaults.defaultShopLaborRate || 0);
    this.shopPricingDefaults.laborCostSettings = {
      baseLaborRatePerHour: asBase ? legacy : null,
      laborBurdenPercent: 0,
      loadedLaborRatePerHour: legacy,
      rateOrigin: 'configured',
      rateMode: asBase ? 'BASE_WITH_BURDEN' : 'LOADED_RATE',
      effectiveDate: new Date().toISOString().slice(0, 10)
    };
  }

  computedMachine(machine: ShopMachine): ShopMachine {
    return this.shopPricingCatalog.withComputedMachineRate(machine, this.shopPricingDefaults.machineEnergySettings?.electricityRatePerKwh);
  }

  async saveMachine(machine: ShopMachine): Promise<void> {
    await this.shopPricingCatalog.saveMachine(machine, this.shopPricingDefaults.machineEnergySettings?.electricityRatePerKwh);
  }

  async loadStarterMachineCatalog(): Promise<void> {
    const created = await this.shopPricingCatalog.loadStarterMachineCatalog();
    this.shopPricingSavedMsg = `Starter machine catalog loaded (${created} created).`;
  }

  private async reloadShopMaterialsCatalog(): Promise<boolean> {
    this.shopPricingLoading = true;
    this.shopPricingError = '';
    this.catalogTechnicalError = '';
    this.materialsLoadError = '';
    this.ratesLoadError = '';
    this.materialsLoaded = false;
    this.ratesLoaded = false;

    try {
      this.shopMaterials = (await this.shopPricingCatalog.loadMaterials())
        .map(material => this.applyMaterialTechnicalDefaults(material));
      this.materialsLoaded = true;
      if (isDevMode()) console.debug('[SHOP MATERIALS] Loaded', { count: this.shopMaterials.length });
    } catch (error: any) {
      this.materialsLoadError = this.shopCatalogErrorMessage(error);
      this.captureShopMaterialsRuntimeError('load-materials', error);
      this.shopPricingError = this.materialsLoadError;
      this.shopPricingLoading = false;
      return false;
    }

    try {
      this.shopMaterialRates = await this.shopPricingCatalog.loadMaterialRates();
      this.shopMaterialRates = this.shopMaterialRates.map(rate => this.applyTechnicalRate(rate));
      this.ratesLoaded = true;
      if (isDevMode()) console.debug('[SHOP MATERIALS] Rates loaded', { count: this.shopMaterialRates.length });
    } catch (error: any) {
      this.ratesLoadError = this.shopCatalogErrorMessage(error);
      this.captureShopMaterialsRuntimeError('load-material-rates', error);
      this.shopPricingError = this.ratesLoadError;
      this.shopPricingLoading = false;
      return false;
    }

    if (!this.selectedShopMaterialIdForRates && this.shopMaterials.length) {
      this.selectedShopMaterialIdForRates = this.shopMaterials[0].id;
    }
    this.shopPricingLoading = false;
    if (isDevMode()) {
      console.debug('[SHOP CATALOG LOAD RESULT]', {
        defaultsPath: this.shopPricingCatalog.defaultsPath,
        materialCollectionPath: this.shopPricingCatalog.materialsPath,
        rateCollectionPath: this.shopPricingCatalog.materialRatesPath,
        materialsCount: this.shopMaterials.length,
        ratesCount: this.shopMaterialRates.length,
        selectedMaterialId: this.selectedShopMaterialIdForRates
      });
    }
    return true;
  }

  private captureShopMaterialsRuntimeError(operation: string, error: any): void {
    const path = operation === 'load-materials'
      ? this.shopPricingCatalog.materialsPath
      : this.shopPricingCatalog.materialRatesPath;
    console.error('[SHOP MATERIALS RUNTIME ERROR]', {
      operation,
      path,
      code: error?.code,
      message: error?.message,
      name: error?.name,
      stack: error?.stack,
      error
    });
    if (isDevMode()) {
      this.catalogTechnicalError = `${error?.code ?? 'unknown'}: ${error?.message ?? String(error)}`;
    }
  }

  get canManageShopCatalog(): boolean {
    return this.catalogPermissionState === 'allowed';
  }

  get shopMaterialFilterOptions(): Array<{ value: string; label: string }> {
    return this.shopMaterials.map(material => ({ value: material.id, label: material.name }));
  }

  get shopRatesForSelectedMaterial(): MaterialThicknessRate[] {
    if (!this.selectedShopMaterialIdForRates) {
      return this.shopMaterialRates;
    }
    return this.shopMaterialRates.filter(rate =>
      rate.materialId === this.selectedShopMaterialIdForRates
      && !(rate.materialId === 'stainless_steel' && rate.active === false && this.isEmptyGaugeOrThickness(rate))
    );
  }

  get defaultGaugeThicknessOptions(): Array<{ value: string; label: string }> {
    const materialId = this.shopPricingDefaults.defaultMaterialId;
    if (!materialId) {
      return [];
    }
    return this.shopMaterialRates
      .filter(rate => rate.materialId === materialId && rate.active !== false)
      .map(rate => ({ value: this.rateDisplayLabel(rate), label: this.rateDisplayLabel(rate) }));
  }

  get defaultBoardThicknessOptions(): Array<{ value: string; label: string }> {
    return this.shopMaterialRates
      .filter(rate => rate.materialId === 'duct_board' && rate.active !== false)
      .map(rate => ({ value: rate.id, label: this.rateDisplayLabel(rate) }));
  }

  rateDisplayLabel(rate: MaterialThicknessRate): string {
    const gauge = String(rate.gaugeLabel || '').trim();
    if (gauge) {
      return gauge;
    }
    if (rate.thicknessInches != null) {
      return `${this.formatDirectThickness(rate)} in`;
    }
    return rate.id;
  }

  get selectedShopMaterialRatesHeading(): string {
    const material = this.shopMaterials.find(item => item.id === this.selectedShopMaterialIdForRates);
    return `${material?.name || 'Material'} Rates`;
  }

  materialRateSummaryLabel(rate: MaterialThicknessRate): string {
    if (this.isDirectThicknessRate(rate) || this.isBoardThicknessRate(rate)) {
      return `${this.formatDirectThickness(rate)} in`;
    }
    return String(rate.gaugeLabel || rate.gaugeNumber || '—');
  }

  materialRateTechnicalThickness(rate: MaterialThicknessRate): string {
    if (this.isDirectThicknessRate(rate) || rate.thicknessInches == null) return '—';
    return `${rate.thicknessInches} in`;
  }

  materialRateWeight(rate: MaterialThicknessRate): string {
    const weight = Number(rate.weightLbPerSqFt);
    return Number.isFinite(weight) && weight > 0 ? `${weight.toFixed(3)} lb/ft²` : '—';
  }

  materialRatePrice(rate: MaterialThicknessRate): string {
    const basis = this.pricingBasisLabel(rate);
    const value = basis === 'COST_PER_LB' ? rate.costPerLb : basis === 'COST_PER_SQ_FT' ? rate.costPerSqFt : basis === 'COST_PER_SHEET' ? rate.costPerSheet : null;
    const price = Number(value);
    if (!Number.isFinite(price) || price <= 0) return 'Not configured';
    const suffix = basis === 'COST_PER_LB' ? '/lb' : basis === 'COST_PER_SQ_FT' ? '/ft²' : basis === 'COST_PER_SHEET' ? '/sheet' : '';
    return `$${price.toFixed(2)}${suffix}`;
  }

  materialRateStatus(rate: MaterialThicknessRate): 'Ready' | 'Incomplete' | 'Inactive' {
    if (rate.active === false) return 'Inactive';
    return rate.pricingReady ? 'Ready' : 'Incomplete';
  }

  toggleMaterialRateDetail(rate: MaterialThicknessRate): void {
    this.expandedMaterialRateId = this.expandedMaterialRateId === rate.id ? null : rate.id;
  }

  isBoardThicknessRate(rate: MaterialThicknessRate): boolean {
    const material = this.shopMaterials.find(item => item.id === rate.materialId);
    return material?.category === 'board'
      || String(material?.code || rate.materialCode || '').trim().toLowerCase() === 'duct_board';
  }

  isDirectThicknessRate(rate: MaterialThicknessRate): boolean {
    if (this.isBoardThicknessRate(rate)) return false;
    return rate.gaugeNumber == null
      && rate.thicknessInches != null
      && !String(rate.gaugeLabel || '').trim();
  }

  isGaugeBasedRate(rate: MaterialThicknessRate): boolean {
    return !this.isBoardThicknessRate(rate) && !this.isDirectThicknessRate(rate);
  }

  formatDirectThickness(rate: MaterialThicknessRate): string {
    const thickness = Number(rate.thicknessInches);
    if (!Number.isFinite(thickness)) return '—';
    return this.isDirectThicknessRate(rate) ? thickness.toFixed(3) : String(thickness);
  }

  ratePricingStatus(rate: MaterialThicknessRate): 'Ready' | 'Pricing Incomplete' {
    return rate.pricingReady ? 'Ready' : 'Pricing Incomplete';
  }

  pricingBasisLabel(rate: MaterialThicknessRate): string {
    const basis = rate.pricingBasis || this.shopMaterials.find(item => item.id === rate.materialId)?.pricingBasis || 'cost_per_lb';
    if (basis === 'cost_per_lb') return 'COST_PER_LB';
    if (basis === 'cost_per_sq_ft') return 'COST_PER_SQ_FT';
    if (basis === 'cost_per_sheet') return 'COST_PER_SHEET';
    return 'MANUAL';
  }

  async loadStarterMaterialsCatalog(): Promise<void> {
    this.shopPricingError = '';
    if (this.catalogPermissionState !== 'allowed') {
      return;
    }

    this.shopPricingSaving = true;
    this.shopPricingError = '';
    this.shopPricingSavedMsg = '';
    try {
      const result = await this.shopPricingCatalog.loadStarterMaterialsCatalogIfEmpty();
      const reloaded = await this.reloadShopMaterialsCatalog();
      if (!reloaded) {
        return;
      }
      if (result.skipped) {
        this.shopPricingSavedMsg = 'Starter catalog already exists. No duplicate records were created.';
      } else {
        this.shopPricingSavedMsg = `Starter catalog loaded (${result.createdMaterials} materials, ${result.createdRates} rates).`;
      }
      if (reloaded && this.shopMaterials.some(item => item.id === 'galvanized_steel')) {
        this.selectedShopMaterialIdForRates = 'galvanized_steel';
      }
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2500);
    } catch (e: any) {
      if (String(e?.code || '').toLowerCase().includes('permission-denied')) {
        console.error('[SHOP CONFIG] Catalog permission failure', {
          code: e?.code,
          message: e?.message
        });
      }
      console.error('[SHOP CONFIG] Starter catalog operation failed', {
        code: e?.code,
        message: e?.message,
        error: e
      });
      this.shopPricingError = this.shopCatalogErrorMessage(e);
    } finally {
      this.shopPricingSaving = false;
    }
  }

  async loadStandardMaterialRates(material: ShopMaterialCatalogItem): Promise<void> {
    this.shopPricingError = '';
    if (this.catalogPermissionState !== 'allowed') {
      return;
    }

    this.shopPricingSaving = true;
    this.shopPricingSavedMsg = '';
    try {
      const result = await this.shopPricingCatalog.loadStandardMaterialRates(material.id);
      this.selectedShopMaterialIdForRates = material.id;
      await this.reloadShopMaterialsCatalog();
      this.shopPricingSavedMsg = result.skipped
        ? `${material.name} already has all standard gauges or thicknesses.`
        : `${result.createdRates} standard gauges or thicknesses added for ${material.name}.`;
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2500);
    } catch (e: any) {
      if (String(e?.code || '').toLowerCase().includes('permission-denied')) {
        console.error('[SHOP CONFIG] Catalog permission failure', {
          code: e?.code,
          message: e?.message
        });
      }
      this.shopPricingError = this.shopCatalogErrorMessage(e);
    } finally {
      this.shopPricingSaving = false;
    }
  }

  private shopCatalogErrorMessage(error: any): string {
    const code = String(error?.code || '').toLowerCase().split('/').pop() || '';
    if (code === 'permission-denied') {
      return this.catalogPermissionState === 'denied'
        ? ''
        : 'The SHOP materials catalog could not be loaded.';
    }
    if (code === 'unavailable' || code === 'deadline-exceeded') {
      return 'SHOP configuration is temporarily unavailable.';
    }
    if (code === 'not-found') {
      return 'Catalog is empty. Load starter materials to begin.';
    }
    return 'The SHOP materials catalog could not be loaded.';
  }

  private clearResidualShopPermissionError(): void {
    if (
      this.shopPricingError === 'You do not have permission to manage the SHOP catalog.'
      || this.shopPricingError === 'Loading user permissions...'
    ) {
      this.shopPricingError = '';
    }
  }

  addMaterial() {
    if (!this.canManageShopCatalog) return;
    this.shopMaterials = [
      ...this.shopMaterials,
      {
        id: `mat-${crypto.randomUUID()}`,
        code: '',
        name: '',
        category: 'metal',
        active: true,
        pricingBasis: 'cost_per_lb',
        currency: this.shopPricingDefaults.currency || 'USD',
        effectiveDate: new Date().toISOString().slice(0, 10)
      }
    ];
  }

  async saveMaterial(material: ShopMaterialCatalogItem) {
    if (!this.canManageShopCatalog) return;
    this.shopPricingSaving = true;
    try {
      await this.shopPricingCatalog.saveMaterial(material);
      this.shopMaterialRates
        .filter(rate => rate.materialId === material.id && !rate.technicalOverrideEnabled)
        .forEach(rate => this.applyTechnicalRate(rate));
      this.shopPricingSavedMsg = `Material ${material.name || material.code || material.id} saved.`;
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2000);
    } catch (e: any) {
      this.shopPricingError = e?.message || 'Could not save material.';
    } finally {
      this.shopPricingSaving = false;
    }
  }

  addMaterialRate(materialId?: string) {
    if (!this.canManageShopCatalog) return;
    const selectedMaterial = this.shopMaterials.find(item => item.id === (materialId || this.selectedShopMaterialIdForRates || this.shopPricingDefaults.defaultMaterialId || ''));
    const newRate: MaterialThicknessRate =
      {
        id: `rate-${crypto.randomUUID()}`,
        materialId: selectedMaterial?.id || materialId || this.selectedShopMaterialIdForRates || this.shopPricingDefaults.defaultMaterialId || '',
        materialCode: selectedMaterial?.code,
        pricingBasis: selectedMaterial?.pricingBasis || 'cost_per_lb',
        pricingReady: false,
        wastePercent: this.shopPricingDefaults.defaultWastePercent || 0,
        active: true,
        effectiveDate: new Date().toISOString().slice(0, 10)
      };
    this.shopMaterialRates = [
      ...this.shopMaterialRates,
      newRate
    ];
    this.selectedShopMaterialIdForRates = newRate.materialId;
    this.newMaterialRateIds.add(newRate.id);
    this.expandedMaterialRateId = newRate.id;
  }

  async saveMaterialRate(rate: MaterialThicknessRate) {
    if (!this.canManageShopCatalog) return;
    if (this.isEmptyGaugeOrThickness(rate)) {
      this.shopPricingError = 'Enter a gauge or thickness';
      return;
    }
    if (rate.technicalOverrideEnabled && !String(rate.technicalOverrideReason || '').trim()) {
      this.shopPricingError = 'Enter a reason for overriding technical values.';
      return;
    }
    this.shopPricingSaving = true;
    this.shopPricingError = '';
    try {
      const material = this.shopMaterials.find(item => item.id === rate.materialId);
      if (!material) {
        throw new Error('Select a material before saving the rate.');
      }
      this.applyTechnicalRate(rate);
      const technicalError = this.technicalRateError(rate);
      if (technicalError && (material.pricingBasis === 'cost_per_lb' || material.code === 'duct_board')) {
        throw new Error(technicalError);
      }
      const normalized = this.shopPricingCatalog.withComputedRateState({
        ...rate,
        materialCode: material?.code || rate.materialCode,
        pricingBasis: material?.pricingBasis || rate.pricingBasis
      }, material);
      await this.shopPricingCatalog.saveMaterialRate(normalized);
      this.newMaterialRateIds.delete(rate.id);
      this.expandedMaterialRateId = null;
      this.shopPricingSavedMsg = `Rate ${rate.gaugeLabel || rate.id} saved.`;
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2000);
    } catch (e: any) {
      this.shopPricingError = e?.message || 'Could not save material rate.';
    } finally {
      this.shopPricingSaving = false;
    }
  }

  async cancelMaterialRateEdit(rate: MaterialThicknessRate): Promise<void> {
    if (this.newMaterialRateIds.delete(rate.id)) {
      this.shopMaterialRates = this.shopMaterialRates.filter(item => item.id !== rate.id);
      this.expandedMaterialRateId = null;
      return;
    }
    this.expandedMaterialRateId = null;
    await this.reloadShopMaterialsCatalog();
  }

  onMaterialRateTechnicalChange(rate: MaterialThicknessRate): void {
    if (!rate.technicalOverrideEnabled) {
      this.applyTechnicalRate(rate);
    }
  }

  onMaterialTechnicalChange(material: ShopMaterialCatalogItem): void {
    this.shopMaterialRates
      .filter(rate => rate.materialId === material.id && !rate.technicalOverrideEnabled)
      .forEach(rate => this.applyTechnicalRate(rate));
  }

  onTechnicalOverrideChange(rate: MaterialThicknessRate): void {
    if (!rate.technicalOverrideEnabled) {
      rate.technicalOverrideReason = null;
      this.applyTechnicalRate(rate);
    }
  }

  technicalRateError(rate: MaterialThicknessRate): string {
    const material = this.shopMaterials.find(item => item.id === rate.materialId);
    if (!material) return 'Select a material before calculating technical values.';
    return this.sheetMaterialTechnical.resolve(rate, material).error || '';
  }

  private applyTechnicalRate(rate: MaterialThicknessRate): MaterialThicknessRate {
    const material = this.shopMaterials.find(item => item.id === rate.materialId);
    if (!material) return rate;
    const resolved = this.sheetMaterialTechnical.resolve(rate, material);
    Object.assign(rate, {
      materialCode: material.code,
      gaugeNumber: rate.gaugeNumber ?? this.gaugeNumberFromLabel(rate.gaugeLabel),
      thicknessInches: resolved.thicknessInches,
      thicknessMm: resolved.thicknessInches == null
        ? null
        : Math.round((resolved.thicknessInches * 25.4 + Number.EPSILON) * 1000) / 1000,
      weightLbPerSqFt: resolved.weightLbPerSqFt,
      thicknessSource: resolved.thicknessSource,
      weightSource: resolved.weightSource,
      densitySnapshot: resolved.densitySnapshot,
      technicalStandardSnapshot: resolved.technicalStandardSnapshot,
      technicalCalculatedAt: resolved.technicalCalculatedAt
    });
    rate.pricingReady = this.shopPricingCatalog.isMaterialRatePricingReady(rate, material);
    return rate;
  }

  private applyMaterialTechnicalDefaults(material: ShopMaterialCatalogItem): ShopMaterialCatalogItem {
    const defaults = this.sheetMaterialTechnical.defaultsFor(material.code || material.id);
    return {
      ...material,
      gaugeStandard: material.gaugeStandard || defaults?.gaugeStandard || 'CUSTOM',
      densityLbPerCubicInch: material.densityLbPerCubicInch ?? defaults?.densityLbPerCubicInch ?? null
    };
  }

  private gaugeNumberFromLabel(label: string | null | undefined): number | null {
    const match = String(label || '').match(/(\d+(?:\.\d+)?)/);
    return match ? Number(match[1]) : null;
  }

  private isEmptyGaugeOrThickness(rate: MaterialThicknessRate): boolean {
    const gaugeLabel = String(rate.gaugeLabel || '').trim();
    const gaugeNumber = rate.gaugeNumber == null ? null : Number(rate.gaugeNumber);
    const thickness = rate.thicknessInches == null ? null : Number(rate.thicknessInches);
    return !gaugeLabel
      && (gaugeNumber == null || !Number.isFinite(gaugeNumber))
      && (thickness == null || !Number.isFinite(thickness));
  }

  addInsulationProduct() {
    if (!this.shopPricingPermissions.managePricingCatalog) return;
    this.shopInsulationProducts = [
      ...this.shopInsulationProducts,
      {
        id: `ins-${crypto.randomUUID()}`,
        code: '',
        name: '',
        insulationType: 'other',
        active: true,
        pricingBasis: 'cost_per_sq_ft',
        wastePercent: this.shopPricingDefaults.defaultWastePercent || 0,
        laborMinutesPerSqFt: 0,
        effectiveDate: new Date().toISOString().slice(0, 10)
      }
    ];
  }

  async saveInsulationProduct(product: ShopInsulationProduct) {
    if (!this.shopPricingPermissions.managePricingCatalog) return;
    this.shopPricingSaving = true;
    this.shopPricingError = '';
    try {
      await this.shopPricingCatalog.saveInsulationProduct(product);
      this.shopPricingSavedMsg = `Insulation ${product.name || product.code || product.id} saved.`;
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2000);
    } catch (e: any) {
      this.shopPricingError = e?.message || 'Could not save insulation product.';
    } finally {
      this.shopPricingSaving = false;
    }
  }

  addInsulationRate(insulationProductId?: string) {
    if (!this.shopPricingPermissions.editInsulationRates) return;
    this.shopInsulationRates = [
      ...this.shopInsulationRates,
      {
        id: `ins-rate-${crypto.randomUUID()}`,
        insulationProductId: insulationProductId || this.shopPricingDefaults.defaultInsulationProductId || '',
        laborMinutesPerSqFt: 0,
        wastePercent: this.shopPricingDefaults.defaultWastePercent || 0,
        active: true,
        effectiveDate: new Date().toISOString().slice(0, 10)
      }
    ];
  }

  async saveInsulationRate(rate: InsulationRate) {
    if (!this.shopPricingPermissions.editInsulationRates) return;
    this.shopPricingSaving = true;
    this.shopPricingError = '';
    try {
      await this.shopPricingCatalog.saveInsulationRate(rate);
      this.shopPricingSavedMsg = `Insulation rate ${rate.id} saved.`;
      setTimeout(() => (this.shopPricingSavedMsg = ''), 2000);
    } catch (e: any) {
      this.shopPricingError = e?.message || 'Could not save insulation rate.';
    } finally {
      this.shopPricingSaving = false;
    }
  }

  deactivateMaterial(material: ShopMaterialCatalogItem) {
    material.active = false;
    void this.saveMaterial(material);
  }

  activateMaterial(material: ShopMaterialCatalogItem) {
    material.active = true;
    void this.saveMaterial(material);
  }

  deactivateMaterialRate(rate: MaterialThicknessRate) {
    rate.active = false;
    void this.saveMaterialRate(rate);
  }

  activateMaterialRate(rate: MaterialThicknessRate) {
    rate.active = true;
    void this.saveMaterialRate(rate);
  }

  deactivateInsulationProduct(product: ShopInsulationProduct) {
    product.active = false;
    void this.saveInsulationProduct(product);
  }

  deactivateInsulationRate(rate: InsulationRate) {
    rate.active = false;
    void this.saveInsulationRate(rate);
  }

  materialName(materialId: string): string {
    return this.shopMaterials.find(item => item.id === materialId)?.name || materialId;
  }

  insulationName(productId: string): string {
    return this.shopInsulationProducts.find(item => item.id === productId)?.name || productId;
  }

  viewRatesForMaterial(material: ShopMaterialCatalogItem): void {
    this.selectedShopMaterialIdForRates = material.id;
  }
}
