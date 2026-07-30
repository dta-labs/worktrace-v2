import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { AiEstimatorService } from '../../services/groq-estimator.service';
import { AiComponentItem, AiEstimate, AiEstimateConfidence, ComponentBoundingBox, EstimateDivision, EstimateResult, EstimatorConfig, ProjectParameters, ProjectSheetInfo } from '../../models/estimator.types';
import { AiProviderConfigService } from '../../services/ai-provider-config.service';
import { EstimatorCacheService } from '../../services/estimator-cache.service';
import { MechanicalPdfService, SheetRegion } from '../../services/mechanical-pdf.service';
import { EstimateConsolidationService } from '../../services/estimate-consolidation.service';
import { EstimateCostService } from '../../services/estimate-cost.service';
import { EstimateExportService } from '../../services/estimate-export.service';
import { ComponentInventoryTableComponent } from '../../components/component-inventory-table/component-inventory-table.component';
import { TechnicalSymbolCatalogService } from '../../services/technical-symbol-catalog.service';

const DEFAULT_SCOPE = ['Demolition as noted', 'Relocate (2) VAV', '(1) new PIU', 'CHW FCU', 'CHW piping & insulation', '(12) relocated SA', '(6) new SA', '(18) new RA', '(3) TA', 'CTAB'];
type AggregationStrategy = 'average' | 'conservative';

@Component({
  selector: 'app-ibider-estimator',
  imports: [CommonModule, ReactiveFormsModule, ComponentInventoryTableComponent, MatButtonModule, MatCardModule, MatCheckboxModule, MatChipsModule, MatDividerModule, MatExpansionModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressSpinnerModule, MatSnackBarModule, MatTableModule, MatToolbarModule],
  templateUrl: './estimator.component.html',
  styleUrl: './estimator.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IbiderEstimatorComponent {
  private readonly fb = inject(FormBuilder);
  private readonly aiEstimator = inject(AiEstimatorService);
  private readonly providerConfig = inject(AiProviderConfigService);
  private readonly cache = inject(EstimatorCacheService);
  private readonly mechanicalPdf = inject(MechanicalPdfService);
  private readonly consolidation = inject(EstimateConsolidationService);
  private readonly costs = inject(EstimateCostService);
  private readonly exports = inject(EstimateExportService);
  private readonly technicalSymbols = inject(TechnicalSymbolCatalogService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  /** Nunca guardar esta clave en el repositorio. Para producción, use un endpoint backend. */
  @Input() apiKey?: string;
  @Input() openAiApiKey?: string;
  @Input() groqApiKey?: string;
  @Input() model?: string;
  @Input() openAiModel = 'gpt-5.4';
  @Input() groqModel = 'meta-llama/llama-4-scout-17b-16e-instruct';
  @Input() endpoint?: string;
  @Input() readings = 1;
  @Input() maxMechanicalSheets = 30;
  @Input() aggregationStrategy: AggregationStrategy = 'conservative';
  @Input() seed = 24012026;
  @Output() estimateCreated = new EventEmitter<EstimateResult>();

  readonly form = this.fb.group({
    projectName: ['', Validators.required],
    location: ['Orlando, FL', Validators.required],
    milesFromShop: [95, [Validators.min(0)]],
    crewSize: [4, [Validators.min(1)]],
    mpg: [8, [Validators.min(1)]],
    gasPrice: [3.5, [Validators.min(0)]],
    hotelRate: [150, [Validators.min(0)]],
    mealRate: [35, [Validators.min(0)]],
    salesTaxRate: [8, [Validators.min(0)]],
    indirectRate: [3, [Validators.min(0)]],
    profitRate: [10, [Validators.min(0)]],
    newScope: [''],
    scopes: this.fb.array(DEFAULT_SCOPE.map(label => this.fb.group({ label, selected: true }))),
  });

  readonly takeoffForm = this.fb.group({
    tonnage_total: [5, [Validators.min(0)]],
    package_units: [0, [Validators.min(0)]],
    piu_units: [0, [Validators.min(0)]],
    vav_units: [0, [Validators.min(0)]],
    fcu_units: [0, [Validators.min(0)]],
    exhaust_fans: [0, [Validators.min(0)]],
    supply_diffusers: [0, [Validators.min(0)]],
    return_grilles: [0, [Validators.min(0)]],
    transfer_grilles: [0, [Validators.min(0)]],
    demo_hours_estimate: [25, [Validators.min(0)]],
    installation_days_estimate: [10, [Validators.min(0)]],
    condensate_piping_ft: [0, [Validators.min(0)]],
    ductwork_complexity: ['medium'],
    needs_spiral_duct: [false],
    needs_flex_duct: [true],
    needs_liner: [false],
    refrigeration_lines_needed: [true],
    needs_high_lift: [false],
    needs_test_balance: [true],
    technical_notes: [''],
  });

  selectedFile?: File;
  loading = false;
  result?: EstimateResult;
  takeoff?: AiEstimate;
  aiReadings: AiEstimate[] = [];
  selectedSheets: ProjectSheetInfo[] = [];
  selectedSheetImages: string[] = [];
  selectedRegions: SheetRegion[] = [];
  components: AiComponentItem[] = [];
  locating = false;
  activeAi = '';
  retryWaitSeconds = 0;
  queueTotal = 0;
  queueCompleted = 0;
  queueCurrent = '';
  workflowStep = 0;
  private runtimeFallbackConfig?: EstimatorConfig;
  private readonly groqTokenWindow: Array<{ at: number; tokens: number }> = [];
  private predictedGroqRequestTokens = 4500;
  private groqTokenLimit = 7000;
  private groqTokenResetAt?: number;
  readonly columns = ['description', 'quantity', 'unitCost', 'total'];
  readonly readingColumns = ['run', 'tons', 'vav', 'fcu', 'supply', 'days', 'demo'];
  @ViewChild('takeoffPanel') private takeoffPanel?: ElementRef<HTMLElement>;
  @ViewChild('resultPanel') private resultPanel?: ElementRef<HTMLElement>;

  get scopes(): FormArray { return this.form.controls.scopes; }
  scopeSelectedControl(index: number): FormControl<boolean | null> {
    return this.scopes.at(index).get('selected') as FormControl<boolean | null>;
  }
  get hasTakeoff(): boolean { return !!this.takeoff; }
  get confidence(): AiEstimateConfidence | undefined { return this.takeoff?.confidence; }
  get visibleComponents(): AiComponentItem[] { return this.components.filter(item => Number(item.quantity) !== 0); }
  get confirmedComponents(): AiComponentItem[] { return this.visibleComponents.filter(item => this.componentSource(item) === 'Extraído'); }
  get calculatedComponents(): AiComponentItem[] { return this.visibleComponents.filter(item => this.componentSource(item) !== 'Extraído'); }

  onFileSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.selectedFile = file;
    if (file) this.form.controls.projectName.setValue(file.name.replace(/\.[^.]+$/, ''));
  }

  addScope(): void {
    const label = this.form.controls.newScope.value?.trim();
    if (!label) return;
    this.scopes.push(this.fb.group({ label, selected: true }));
    this.form.controls.newScope.setValue('');
  }

  async analyzePlan(): Promise<void> {
    if (!this.selectedFile || this.form.invalid) { this.snackBar.open('Indica el proyecto, ubicación y un plano PDF.', 'Cerrar'); return; }
    const selectedConfig = this.estimatorConfig(2600);
    if (!selectedConfig) { this.snackBar.open('No se encontró OPENAI_API_KEY ni GROQ_API_KEY en localStorage.', 'Cerrar'); return; }
    const config = await this.providerConfig.withLatestAvailableModel(selectedConfig);
    this.setActiveAi(config);
    this.resetAnalysis();

    try {
      const projectImages = await this.mechanicalPdf.render(this.selectedFile, this.maxMechanicalSheets);
      this.selectedSheets = projectImages.sheets;
      this.selectedSheetImages = projectImages.images;
      this.selectedRegions = projectImages.regions;
      const scope = this.selectedScope();
      const cacheKey = await this.cache.extractionKey(this.selectedFile, scope, config, this.form.controls.location.value!);
      const cached = this.cache.readExtraction(cacheKey);

      if (cached) {
        this.presentTakeoff(cached.takeoff, cached.aiReadings, 'Inventario recuperado del caché verificado para este mismo PDF.');
        return;
      }

      const readings = await this.collectAiReadings(projectImages.regions, scope, config, cacheKey);
      const takeoff = this.consolidation.consolidateProject(readings, this.selectedSheets, this.aggregationStrategy);
      if (!this.cache.writeExtraction(cacheKey, { takeoff, aiReadings: readings })) {
        this.snackBar.open('El inventario se generó, pero el navegador no pudo guardarlo en caché.', 'Cerrar');
      }
      this.presentTakeoff(takeoff, readings, 'Takeoff generado. Revisa y valida las cantidades.');
    } catch (error) {
      this.snackBar.open(this.userErrorMessage(error, 'No se pudo generar el takeoff.'), 'Cerrar', { duration: 7000 });
    } finally {
      this.loading = false;
      this.retryWaitSeconds = 0;
      this.cdr.markForCheck();
    }
  }

  private resetAnalysis(): void {
    this.loading = true;
    this.workflowStep = 0;
    this.retryWaitSeconds = 0;
    this.queueTotal = 0; this.queueCompleted = 0; this.queueCurrent = '';
    this.runtimeFallbackConfig = undefined;
    this.result = undefined; this.takeoff = undefined; this.aiReadings = [];
    this.selectedSheets = []; this.selectedSheetImages = []; this.selectedRegions = []; this.components = [];
    this.cdr.markForCheck();
  }

  private selectedScope(): string[] {
    return this.scopes.controls.filter(control => control.value.selected).map(control => control.value.label);
  }

  private async collectAiReadings(regions: SheetRegion[], scope: string[], config: EstimatorConfig, cacheKey: string): Promise<AiEstimate[]> {
    const runCount = Math.max(1, Math.min(5, Math.round(this.readings || 1)));
    const jobs = Array.from({ length: runCount }, (_, run) =>
      regions.map(region => ({ run, region }))
    ).flat();
    this.queueTotal = jobs.length;
    this.queueCompleted = 0;
    return this.mapConcurrent(jobs, this.concurrencyFor(config), async job => {
      const region = job.region;
      this.queueCurrent = `${region.sheet.sheet_number} · ${region.id}`;
      this.cdr.markForCheck();
      const regionKey = `${cacheKey}:run:${job.run}:page:${region.sheet.page}:region:${region.id}`;
      const cached = this.cache.readSheet(regionKey);
      try {
        const reading = cached ?? await this.extractRegion(region, scope, config);
        if (!cached) this.cache.writeSheet(regionKey, reading);
        return reading;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { components: [], warnings: [`${region.id}: ventana omitida después de dos intentos. ${detail}`] } as AiEstimate;
      } finally {
        this.queueCompleted++;
        this.cdr.markForCheck();
      }
    });
  }

  private async extractRegion(region: SheetRegion, scope: string[], config: EstimatorConfig): Promise<AiEstimate> {
    const prompt = this.buildPrompt(this.form.controls.location.value!, scope, [region.sheet], region.extractedText, region);
    const reading = await this.callEstimatorWithBackoff(region.image, prompt, config, true, 2);
    return this.remapRegionBoxes(this.validateReadingEvidence(reading, region.sheet), region);
  }

  private presentTakeoff(takeoff: AiEstimate, readings: AiEstimate[], message: string): void {
    this.takeoff = takeoff; this.aiReadings = readings;
    this.components = this.componentsFromTakeoff(takeoff);
    this.patchTakeoffForm(takeoff);
    this.loading = false;
    this.workflowStep = 1;
    this.cdr.detectChanges();
    queueMicrotask(() => this.takeoffPanel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    this.snackBar.open(message, 'Cerrar');
  }

  generateEstimate(): void {
    if (!this.takeoff && !this.aiReadings.length) { this.snackBar.open('Primero analiza el plano para generar un takeoff.', 'Cerrar'); return; }
    if (this.form.invalid || this.takeoffForm.invalid) { this.snackBar.open('Revisa los datos del proyecto y cantidades detectadas.', 'Cerrar'); return; }

    const validatedTakeoff = this.takeoffFromForm();
    this.takeoff = validatedTakeoff;
    this.components = this.componentsFromTakeoff(validatedTakeoff);
    this.result = this.costs.calculate(validatedTakeoff, this.parameters(), this.aiReadings, this.componentsFromTakeoff(validatedTakeoff));
    this.estimateCreated.emit(this.result);
    this.cdr.detectChanges();
    queueMicrotask(() => this.resultPanel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    this.snackBar.open('Presupuesto calculado con cantidades validadas.', 'Cerrar');
  }

  recalculateEstimate(): void {
    this.generateEstimate();
  }

  continueWorkflow(): void {
    this.workflowStep = Math.max(2, this.workflowStep + 1);
    this.cdr.markForCheck();
  }

  async generate(): Promise<void> {
    await this.analyzePlan();
  }

  async localizeComponents(): Promise<void> {
    const selectedConfig = this.estimatorConfig(600);
    if (!selectedConfig) { this.snackBar.open('No se encontró OPENAI_API_KEY ni GROQ_API_KEY en localStorage.', 'Cerrar'); return; }
    const providerConfig = await this.providerConfig.withLatestAvailableModel(selectedConfig);
    this.setActiveAi(providerConfig);
    if (!this.selectedSheetImages.length || !this.components.length) {
      this.snackBar.open('Primero genera el takeoff para tener hojas y componentes a localizar.', 'Cerrar');
      return;
    }

    this.locating = true;
    this.cdr.markForCheck();
    try {
      const config = providerConfig;
      this.queueTotal = this.selectedRegions.length;
      this.queueCompleted = 0;

      const localizedGroups = await this.mapConcurrent(this.selectedRegions, this.concurrencyFor(config), async region => {
        this.queueCurrent = `${region.sheet.sheet_number} · ${region.id}`;
        this.cdr.markForCheck();
        const prompt = this.buildLocalizationPrompt(region.sheet, this.components, region);
        const response = await this.callEstimatorWithBackoff(region.image, prompt, config);
        const remapped = this.remapRegionBoxes({ components: response.components }, region);
        this.queueCompleted++;
        this.cdr.markForCheck();
        return this.componentsWithSheetContext(remapped.components ?? [], region.sheet);
      });
      const localized = localizedGroups.flat();

      this.components = this.mergeLocalizedComponents(this.components, localized);
      if (this.takeoff) this.takeoff = { ...this.takeoff, components: this.components };
      if (this.result) this.result = { ...this.result, components: this.components, takeoff: this.takeoff ?? this.result.takeoff };
      this.snackBar.open('Sombreado localizado. Ya puedes generar el PDF de revisión.', 'Cerrar');
    } catch (error) {
      this.snackBar.open(this.userErrorMessage(error, 'No se pudo localizar el sombreado.'), 'Cerrar', { duration: 7000 });
    } finally {
      this.locating = false;
      this.cdr.markForCheck();
    }
  }

  downloadExcel(): void {
    if (this.result) this.exports.excel(this.result, this.aiReadings, this.visibleComponents, this.result.sheets ?? this.selectedSheets, this.safeName());
  }


  downloadComponentText(): void {
    if (this.visibleComponents.length) this.exports.text(this.visibleComponents, this.safeName());
  }


  downloadPdf(): void {
    if (this.result) this.exports.budgetPdf(this.result, this.safeName());
  }


  async downloadReviewPdf(): Promise<void> {
    if (!this.selectedSheetImages.length) {
      this.snackBar.open('Primero analiza el plano para generar las hojas de revisión.', 'Cerrar');
      return;
    }
    this.exports.reviewPdf(this.selectedSheetImages, this.selectedSheets, this.visibleComponents, this.safeName());
  }


  currency(value: number): string { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0); }
  percent(value?: number): string { return `${Math.round((value ?? 0) * 100)}%`; }
  componentDimensions(item: AiComponentItem): string {
    const values = [item.width, item.height, item.length];
    if (values.some(value => value !== undefined && value !== null)) {
      return values.map(value => value ?? '—').join(' × ');
    }
    return item.size || '—';
  }
  componentSource(item: AiComponentItem): 'Extraído' | 'Calculado' | '—' {
    if (item.measurement_method === 'annotation' || (item.measurement_method === 'not_applicable' && !!item.raw_annotation)) return 'Extraído';
    if (['scale', 'calculated', 'estimated'].includes(item.measurement_method || '')) return 'Calculado';
    return '—';
  }

  private componentBoxesForSheet(item: AiComponentItem, sheet: ProjectSheetInfo | undefined, index: number): ComponentBoundingBox[] {
    const boxes = item.bboxes?.length ? item.bboxes : (item.bbox ? [item.bbox] : []);
    return boxes.filter(box => {
      if (box.page && sheet?.page) return box.page === sheet.page;
      if (box.sheet_number && sheet?.sheet_number) return box.sheet_number.toUpperCase() === sheet.sheet_number.toUpperCase();
      return this.selectedSheets.length === 1 && index === 0;
    });
  }

  private clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
  }

  private parameters(): ProjectParameters {
    const v = this.form.getRawValue();
    return { projectName: v.projectName!, location: v.location!, milesFromShop: +v.milesFromShop!, crewSize: +v.crewSize!, mpg: +v.mpg!, gasPrice: +v.gasPrice!, hotelRate: +v.hotelRate!, mealRate: +v.mealRate!, salesTaxRate: +v.salesTaxRate!, indirectRate: +v.indirectRate!, profitRate: +v.profitRate! };
  }

  private safeName(): string { return (this.result?.project.projectName || this.form.controls.projectName.value || 'ibider').replace(/[^a-z0-9]+/gi, '_').toLowerCase(); }

  private estimatorConfig(maxTokens: number): EstimatorConfig | undefined {
    return this.providerConfig.resolve({
      apiKey: this.apiKey, openAiApiKey: this.openAiApiKey, groqApiKey: this.groqApiKey,
      model: this.model, openAiModel: this.openAiModel, groqModel: this.groqModel,
      endpoint: this.endpoint, maxTokens, seed: this.seed,
    });
  }

  private async callEstimatorWithBackoff(image: string | string[], prompt: string, config: EstimatorConfig, retryMalformed = true, maxAttempts = 3): Promise<AiEstimate> {
    const effectiveConfig = this.runtimeFallbackConfig ?? config;
    await this.waitForGroqBudget(effectiveConfig);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const result = await this.aiEstimator.estimate(image, prompt, effectiveConfig);
        if (effectiveConfig.provider === 'groq') this.recordGroqUsage(result);
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const realMessage = message.replace('AI_RATE_LIMIT: ', '');
        if (retryMalformed && this.isMalformedAiResponse(realMessage) && attempt < maxAttempts - 1) {
          if (effectiveConfig.provider === 'groq') {
            const used = Number(realMessage.match(/API_USAGE_TOTAL:(\d+)/)?.[1] ?? 4500);
            this.groqTokenWindow.push({ at: Date.now(), tokens: used || 4500 });
            await this.waitForGroqBudget(effectiveConfig);
          }
          continue;
        }
        if (/insufficient_quota|billing|credit balance|quota exceeded/i.test(realMessage) && effectiveConfig.provider === 'openai') {
          const groqConfig = await this.groqFallbackConfig(effectiveConfig.maxTokens ?? 2600);
          if (groqConfig) {
            this.runtimeFallbackConfig = groqConfig;
            this.setActiveAi(groqConfig);
            this.snackBar.open(`OpenAI sin cuota. Cambiando inmediatamente a ${this.activeAi}.`, 'Cerrar', { duration: 7000 });
            this.cdr.markForCheck();
            const remainingAttempts = Math.max(1, maxAttempts - attempt - 1);
            return this.callEstimatorWithBackoff(image, prompt, groqConfig, retryMalformed, remainingAttempts);
          }
          throw new Error(`${realMessage} No se reintentará porque no es un límite temporal.`);
        }
        if (!message.includes('AI_RATE_LIMIT') || attempt === maxAttempts - 1) {
          throw new Error(realMessage);
        }

        const duration = message.match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)s/i);
        const tokenReset = message.match(/Token-Reset:\s*([^)]+)/i)?.[1];
        const retryAfter = Number(message.match(/retry-after[:= ]+([\d.]+)/i)?.[1]);
        let waitSeconds = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.ceil(retryAfter + 1)
          : tokenReset
            ? Math.ceil(this.durationSeconds(tokenReset) + 1)
            : duration
              ? Math.ceil(Number(duration[1] ?? 0) * 60 + Number(duration[2] ?? 0) + 1)
              : 21;
        if (waitSeconds > 120) {
          const minutes = Math.floor(waitSeconds / 60);
          const seconds = waitSeconds % 60;
          throw new Error(`El proveedor de IA agotó la cuota de tokens. Podrás reintentar en aproximadamente ${minutes}m ${seconds}s. Las hojas completadas quedaron guardadas.`);
        }
        this.snackBar.open(`${realMessage} Reintentando en ${waitSeconds}s…`, 'Cerrar', { duration: 8000 });
        await this.delayWithCountdown(waitSeconds);
      }
    }
    throw new Error('El proveedor de IA alcanzó el rate limit.');
  }

  private isMalformedAiResponse(message: string): boolean {
    return /JSON inválido|JSON incompleto|mal formado|truncado|no devolvió contenido/i.test(message);
  }

  private concurrencyFor(config: EstimatorConfig): number {
    if (config.provider === 'openai') return 3;
    return /llama-4-scout/i.test(config.model ?? '') ? 2 : 1;
  }

  private async mapConcurrent<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;
    const run = async (): Promise<void> => {
      while (true) {
        const index = nextIndex++;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    };
    const workers = Math.min(Math.max(1, concurrency), items.length);
    await Promise.all(Array.from({ length: workers }, () => run()));
    return results;
  }

  private async delayWithCountdown(seconds: number): Promise<void> {
    this.retryWaitSeconds = seconds;
    this.cdr.markForCheck();
    while (this.retryWaitSeconds > 0) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      this.retryWaitSeconds--;
      this.cdr.markForCheck();
    }
  }

  private durationSeconds(value: string): number {
    const hours = Number(value.match(/([\d.]+)h/i)?.[1] ?? 0);
    const minutes = Number(value.match(/([\d.]+)m/i)?.[1] ?? 0);
    const seconds = Number(value.match(/([\d.]+)s/i)?.[1] ?? 0);
    const total = hours * 3600 + minutes * 60 + seconds;
    return Number.isFinite(total) && total > 0 ? total : 20;
  }

  private async waitForGroqBudget(config: EstimatorConfig): Promise<void> {
    if (config.provider !== 'groq') return;
    while (true) {
      this.pruneGroqWindow();
      const used = this.groqTokenWindow.reduce((sum, entry) => sum + entry.tokens, 0);
      if (used + this.predictedGroqRequestTokens <= this.groqTokenLimit || !this.groqTokenWindow.length) return;
      const headerWait = this.groqTokenResetAt ? Math.ceil((this.groqTokenResetAt - Date.now()) / 1000) + 1 : 0;
      const rollingWait = 61 - Math.floor((Date.now() - this.groqTokenWindow[0].at) / 1000);
      const waitSeconds = Math.max(1, headerWait, rollingWait);
      await this.delayWithCountdown(waitSeconds);
    }
  }

  private recordGroqUsage(result: AiEstimate): void {
    const reported = Number(result.api_usage?.total_tokens);
    const tokens = Number.isFinite(reported) && reported > 0 ? reported : 4500;
    this.predictedGroqRequestTokens = Math.max(500, tokens);
    const reportedLimit = Number(result.api_usage?.token_limit);
    if (Number.isFinite(reportedLimit) && reportedLimit > 0) this.groqTokenLimit = reportedLimit;
    if (result.api_usage?.reset_tokens) {
      this.groqTokenResetAt = Date.now() + this.durationSeconds(result.api_usage.reset_tokens) * 1000;
    }
    this.groqTokenWindow.push({ at: Date.now(), tokens });
    this.pruneGroqWindow();
  }

  private pruneGroqWindow(): void {
    const cutoff = Date.now() - 61000;
    while (this.groqTokenWindow.length && this.groqTokenWindow[0].at <= cutoff) this.groqTokenWindow.shift();
  }

  private setActiveAi(config: EstimatorConfig): void {
    const provider = config.provider === 'openai' ? 'OpenAI' : 'Groq';
    this.activeAi = `${provider} · ${config.model ?? 'modelo no especificado'}`;
  }

  private remapRegionBoxes(reading: AiEstimate, region: SheetRegion): AiEstimate {
    const remap = (box: ComponentBoundingBox): ComponentBoundingBox => ({
      ...box,
      page: region.sheet.page,
      sheet_number: region.sheet.sheet_number,
      x: region.crop.x + this.clamp01(Number(box.x)) * region.crop.width,
      y: region.crop.y + this.clamp01(Number(box.y)) * region.crop.height,
      width: this.clamp01(Number(box.width)) * region.crop.width,
      height: this.clamp01(Number(box.height)) * region.crop.height,
    });
    const components = (reading.components ?? []).map(component => {
      const boxes = component.bboxes ?? (component.bbox ? [component.bbox] : []);
      const bboxes = boxes.map(remap);
      return { ...component, bbox: bboxes[0], bboxes };
    });
    return { ...reading, components };
  }

  private async groqFallbackConfig(maxTokens: number): Promise<EstimatorConfig | undefined> {
    const config = this.providerConfig.resolveGroq({
      apiKey: this.apiKey,
      groqApiKey: this.groqApiKey,
      openAiApiKey: this.openAiApiKey,
      openAiModel: this.openAiModel,
      groqModel: this.groqModel,
      endpoint: undefined,
      maxTokens,
      seed: this.seed,
    });
    return config ? this.providerConfig.withLatestAvailableModel(config) : undefined;
  }

  private validateReadingEvidence(reading: AiEstimate, sheet?: ProjectSheetInfo): AiEstimate {
    const source = this.normalizeEvidence(sheet?.extracted_text ?? '');
    const warnings = [...(reading.warnings ?? [])];
    const numericDimension = (value: unknown): number | undefined => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    };

    const components = (reading.components ?? []).map(component => {
      const item: AiComponentItem = {
        ...component,
        quantity: Number.isFinite(Number(component.quantity)) ? Number(component.quantity) : 0,
        width: numericDimension(component.width),
        height: numericDimension(component.height),
        length: numericDimension(component.length),
        plan_reference: component.plan_reference || sheet?.sheet_number,
      };
      if (/^\s*0(?:\.0+)?\s*[x×]\s*0(?:\.0+)?/i.test(item.size || '')) item.size = undefined;

      if (item.measurement_method === 'annotation') {
        const evidence = this.normalizeEvidence(item.raw_annotation ?? '');
        if (!evidence || !source || !source.includes(evidence)) {
          item.measurement_method = 'estimated';
          item.raw_annotation = undefined;
          item.confidence = Math.min(item.confidence ?? 0.4, 0.4);
          warnings.push(`${item.id || item.tag || item.type}: la anotación declarada no existe literalmente en el texto del PDF; se reclasificó como calculada.`);
        }
      }
      return item;
    }).filter(item => item.quantity > 0);

    const compactSheet = sheet ? { page: sheet.page, sheet_number: sheet.sheet_number, title: sheet.title, discipline: sheet.discipline } : undefined;
    return { ...reading, sheets: compactSheet ? [compactSheet] : reading.sheets, components, warnings: [...new Set(warnings)] };
  }

  private normalizeEvidence(value: string): string {
    return value.toUpperCase().replace(/\[X=[^\]]+\]/g, '').replace(/[\s\u00a0]+/g, ' ').trim();
  }

  private userErrorMessage(error: unknown, fallback: string): string {
    const message = error instanceof Error ? error.message : String(error || fallback);
    if (/Expected .* after array element in JSON|JSON\.parse|Unexpected token|unterminated|JSON inválido|JSON invalid/i.test(message)) {
      return `${this.activeAi}: JSON incompleto o mal formado. Error real: ${message}`;
    }
    const detail = message || fallback;
    return this.activeAi && !detail.includes(this.activeAi) ? `${this.activeAi}: ${detail}` : detail;
  }

  private buildLocalizationPrompt(sheet: ProjectSheetInfo | undefined, components: AiComponentItem[], region?: SheetRegion): string {
    const candidates = components
      .filter(item => item.quantity > 0)
      .slice(0, 60)
      .map(item => ({
        id: item.id || item.tag || item.label || item.type,
        type: item.type,
        tag: item.tag || item.label || '',
        label: item.label || '',
        quantity: item.quantity,
        unit: item.unit || 'ea',
      }));

    return `Localiza visualmente componentes HVAC SOLO en esta hoja ${sheet?.sheet_number ?? ''} página ${sheet?.page ?? ''}, región ${region?.id ?? 'completa'}.
No hagas takeoff ni costos. Devuelve SOLO JSON minificado:
{"components":[{"id":"mismo id/tag recibido","type":"...","tag":"...","label":"...","bboxes":[{"page":${sheet?.page ?? 1},"sheet_number":"${sheet?.sheet_number ?? ''}","x":0,"y":0,"width":0,"height":0}],"confidence":0.0,"notes":"..."}]}
 Coordenadas bbox normalizadas 0..1 respecto al recorte recibido. Si un tag aparece varias veces, devuelve una caja por ocurrencia en bboxes. Si no encuentras un componente, bboxes:[] y confidence bajo.
Componentes a buscar: ${JSON.stringify(candidates)}.`;
  }

  private mergeLocalizedComponents(base: AiComponentItem[], localized: AiComponentItem[]): AiComponentItem[] {
    return base.map(item => {
      const matches = localized.filter(candidate => this.sameComponent(item, candidate));
      const bboxes = matches.flatMap(candidate => candidate.bboxes ?? (candidate.bbox ? [candidate.bbox] : []));
      if (!bboxes.length) return item;
      return {
        ...item,
        bbox: bboxes[0],
        bboxes,
        confidence: Math.max(item.confidence ?? 0, ...matches.map(candidate => candidate.confidence ?? 0)),
        notes: [item.notes, ...matches.map(candidate => candidate.notes).filter(Boolean)].filter(Boolean).join(' | '),
      };
    });
  }

  private componentsWithSheetContext(components: AiComponentItem[], sheet: ProjectSheetInfo | undefined): AiComponentItem[] {
    return components.map(component => {
      const boxes = component.bboxes ?? (component.bbox ? [component.bbox] : []);
      const bboxes = boxes.map(box => ({
        ...box,
        page: box.page ?? sheet?.page,
        sheet_number: box.sheet_number ?? sheet?.sheet_number,
      }));
      return {
        ...component,
        bbox: bboxes[0],
        bboxes,
      };
    });
  }

  private sameComponent(a: AiComponentItem, b: AiComponentItem): boolean {
    const aKeys = [a.id, a.tag, a.label].filter(Boolean).map(value => String(value).toLowerCase());
    const bKeys = [b.id, b.tag, b.label].filter(Boolean).map(value => String(value).toLowerCase());
    if (aKeys.length && bKeys.length) return a.type === b.type && aKeys.some(key => bKeys.includes(key));
    return a.type === b.type && !aKeys.length && !bKeys.length;
  }

  private buildPrompt(location: string, scope: string[], sheets: ProjectSheetInfo[] = [], extractedText = '', region?: SheetRegion): string {
    const scopeText = scope.join(', ');
    const sheetText = sheets.map(sheet => `${sheet.sheet_number}=p${sheet.page}`).join(', ') || 'página inicial';
    const relevantText = this.mechanicalPdf.relevantText(extractedText);
    const boundedText = relevantText.length > 2000
      ? `${relevantText.slice(0, 1400)}\n[...omitido...]\n${relevantText.slice(-600)}`
      : relevantText;
    return `Extrae takeoff HVAC SOLO de ${sheetText}, región ${region?.id ?? 'completa'}. Ubicación: ${location}. Alcance: ${scopeText}.
Recorte de hoja: x=${region?.crop.x ?? 0},y=${region?.crop.y ?? 0},w=${region?.crop.width ?? 1},h=${region?.crop.height ?? 1}; escala render=${region?.renderScale ?? 1}. bbox debe ser 0..1 relativo a la imagen recibida. No midas por píxeles sin escala gráfica visible.
El texto PDF es autoritativo. Copia raw_annotation literalmente; annotation solo si existe en el texto. Si falta medida usa scale/calculated/estimated y warning. Conserva unidades.
Detecta componentes visibles, notas y cada tramo/accesorio separado. Evita duplicar schedule y planta. IDs: ${sheets[0]?.sheet_number ?? 'M'}-TIPO-###.
Devuelve SOLO JSON minificado:
{"components":[{"id":"","type":"ductwork|transition|size_change|reducer|elbow|tee|tap|flex_duct|supply_diffuser|return_grille|transfer_grille|vav|vsv|thermostat|exhaust_fan|package_unit|piu|fcu|chilled_water_piping|refrigerant_piping|condensate_piping|damper|control_device|note|other","label":"","tag":"","description":"","material":"","size":"","width":null,"height":null,"length":null,"quantity":1,"unit":"ea|lf|lot","raw_annotation":"","measurement_method":"annotation|scale|calculated|estimated|not_applicable","occurrence_source":"plan|schedule|note","confidence":0.0,"bbox":{"x":0,"y":0,"width":0,"height":0},"plan_reference":"","notes":""}],"equipment":{},"air_distribution":{},"piping":{},"warnings":[]}
TEXTO PDF DE ESTA REGIÓN:\n${boundedText || '[sin texto]'}`;
  }





  private patchTakeoffForm(takeoff: AiEstimate): void {
    this.takeoffForm.patchValue({
      tonnage_total: takeoff.tonnage_total ?? 5,
      package_units: takeoff.equipment?.['package_units'] ?? 0,
      piu_units: takeoff.equipment?.['piu_units'] ?? 0,
      vav_units: takeoff.equipment?.['vav_units'] ?? 0,
      fcu_units: takeoff.equipment?.['fcu_units'] ?? 0,
      exhaust_fans: takeoff.equipment?.['exhaust_fans'] ?? 0,
      supply_diffusers: takeoff.air_distribution?.['supply_diffusers'] ?? 0,
      return_grilles: takeoff.air_distribution?.['return_grilles'] ?? 0,
      transfer_grilles: takeoff.air_distribution?.['transfer_grilles'] ?? 0,
      demo_hours_estimate: takeoff.demo_hours_estimate ?? 25,
      installation_days_estimate: takeoff.installation_days_estimate ?? 10,
      condensate_piping_ft: takeoff.piping?.['condensate_piping_ft'] as number ?? 0,
      ductwork_complexity: takeoff.ductwork_complexity ?? 'medium',
      needs_spiral_duct: takeoff.ductwork_factors?.['needs_spiral_duct'] ?? false,
      needs_flex_duct: takeoff.ductwork_factors?.['needs_flex_duct'] ?? true,
      needs_liner: takeoff.ductwork_factors?.['needs_liner'] ?? false,
      refrigeration_lines_needed: takeoff.piping?.['refrigeration_lines_needed'] as boolean ?? true,
      needs_high_lift: takeoff.needs_high_lift ?? false,
      needs_test_balance: takeoff.needs_test_balance ?? true,
      technical_notes: takeoff.technical_notes ?? '',
    });
  }

  private takeoffFromForm(): AiEstimate {
    const v = this.takeoffForm.getRawValue();
    const takeoff: AiEstimate = {
      tonnage_total: +v.tonnage_total!,
      equipment: {
        package_units: +v.package_units!,
        piu_units: +v.piu_units!,
        vav_units: +v.vav_units!,
        fcu_units: +v.fcu_units!,
        exhaust_fans: +v.exhaust_fans!,
      },
      air_distribution: {
        supply_diffusers: +v.supply_diffusers!,
        return_grilles: +v.return_grilles!,
        transfer_grilles: +v.transfer_grilles!,
      },
      ductwork_complexity: (v.ductwork_complexity || 'medium') as 'low' | 'medium' | 'high',
      ductwork_factors: {
        needs_spiral_duct: !!v.needs_spiral_duct,
        needs_flex_duct: !!v.needs_flex_duct,
        needs_liner: !!v.needs_liner,
      },
      piping: {
        refrigeration_lines_needed: !!v.refrigeration_lines_needed,
        condensate_piping_ft: +v.condensate_piping_ft!,
      },
      demo_hours_estimate: +v.demo_hours_estimate!,
      installation_days_estimate: +v.installation_days_estimate!,
      needs_high_lift: !!v.needs_high_lift,
      needs_test_balance: !!v.needs_test_balance,
      technical_notes: v.technical_notes ?? '',
      warnings: this.takeoff?.warnings ?? [],
      sheets: this.takeoff?.sheets ?? this.selectedSheets,
      ductwork_weight_kg: this.takeoff?.ductwork_weight_kg,
      piping_weight_kg: this.takeoff?.piping_weight_kg,
      confidence: this.takeoff?.confidence,
    };
    takeoff.components = this.componentsFromTakeoff(takeoff);
    return takeoff;
  }



  private componentsFromTakeoff(takeoff: AiEstimate): AiComponentItem[] {
    const aggregate = this.aggregateComponentsFromQuantities(takeoff).map(item => this.enrichComponent(item));
    const aiDetails = (takeoff.components ?? []).map(item => this.enrichComponent(item));
    if (!aiDetails.length) return aggregate.filter(item => item.quantity > 0).sort((a, b) => a.type.localeCompare(b.type));

    const detailedTypes = new Set(aiDetails.map(item => item.type));
    const missingAggregates = aggregate.filter(item => item.quantity > 0 && !detailedTypes.has(item.type));
    return [...aiDetails.filter(item => item.quantity > 0), ...missingAggregates]
      .sort((a, b) => a.type.localeCompare(b.type) || (a.id || '').localeCompare(b.id || ''));
  }

  private aggregateComponentsFromQuantities(takeoff: AiEstimate): AiComponentItem[] {
    const equipment = takeoff.equipment ?? {};
    const air = takeoff.air_distribution ?? {};
    const piping = takeoff.piping ?? {};
    const factors = takeoff.ductwork_factors ?? {};
    const confidence = takeoff.confidence;
    const item = (type: string, label: string, quantity: number, unit = 'ea', itemConfidence?: number, notes = '', specifications = ''): AiComponentItem => ({
      id: type,
      type,
      label,
      description: label,
      specifications,
      quantity,
      unit,
      confidence: itemConfidence,
      notes,
    });

    return [
      item('package_unit', 'Package / RTU', +(equipment['package_units'] ?? 0), 'ea', confidence?.equipment?.['package_units']),
      item('piu', 'PIU', +(equipment['piu_units'] ?? 0), 'ea', confidence?.equipment?.['piu_units']),
      item('vav', 'VAV box', +(equipment['vav_units'] ?? 0), 'ea', confidence?.equipment?.['vav_units']),
      item('fcu', 'CHW fan coil unit', +(equipment['fcu_units'] ?? 0), 'ea', confidence?.equipment?.['fcu_units']),
      item('exhaust_fan', 'Exhaust fan', +(equipment['exhaust_fans'] ?? 0), 'ea', confidence?.equipment?.['exhaust_fans']),
      item('supply_diffuser', 'Supply air diffuser', +(air['supply_diffusers'] ?? 0), 'ea', confidence?.air_distribution?.['supply_diffusers']),
      item('return_grille', 'Return grille', +(air['return_grilles'] ?? 0), 'ea', confidence?.air_distribution?.['return_grilles']),
      item('transfer_grille', 'Transfer grille', +(air['transfer_grilles'] ?? 0), 'ea', confidence?.air_distribution?.['transfer_grilles']),
      item('ductwork', `${takeoff.ductwork_complexity ?? 'medium'} ductwork lot`, 1, 'lot', confidence?.ductwork_complexity, 'Incluye duct metal, snaplock/fittings e insulation según complejidad.'),
      item('chilled_water_piping', 'CHW piping / insulation', factors['needs_spiral_duct'] || factors['needs_liner'] || factors['needs_flex_duct'] ? 1 : 0, 'lot', undefined, 'Derivado de flags de ductwork/piping.'),
      item('refrigerant_piping', 'Refrigeration lines', piping['refrigeration_lines_needed'] === false ? 0 : 1, 'lot', confidence?.piping?.['refrigeration_lines_needed']),
      item('condensate_piping', 'Condensate piping', +(piping['condensate_piping_ft'] ?? 0), 'lf', confidence?.piping?.['condensate_piping_ft']),
    ];
  }

  private enrichComponent(component: AiComponentItem): AiComponentItem {
    const type = this.normalizeComponentType(component.type);
    const symbol = this.technicalSymbols.find(type);
    return {
      ...component,
      type,
      specifications: component.specifications || this.defaultComponentSpecifications(type),
      quantity: Number.isFinite(+component.quantity) ? +component.quantity : 0,
      unit: component.unit || 'ea',
      confidence: Number.isFinite(component.confidence) ? component.confidence : undefined,
      image_url: symbol.dataUrl,
      image_source_url: undefined,
      image_source_name: symbol.name,
      symbol_id: symbol.id,
      symbol_standard: symbol.standard,
      symbol_view: symbol.view,
    };
  }

  private normalizeComponentType(type: string): string {
    const normalized = (type || 'other').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (normalized.includes('vav')) return 'vav';
    if (normalized.includes('vsv')) return 'vsv';
    if (normalized.includes('thermostat')) return 'thermostat';
    if (normalized.includes('fan_coil') || normalized === 'fcu' || normalized.includes('chw_fcu')) return 'fcu';
    if (normalized.includes('piu')) return 'piu';
    if (normalized.includes('package') || normalized.includes('rtu')) return 'package_unit';
    if (normalized.includes('exhaust')) return 'exhaust_fan';
    if (normalized.includes('transition')) return 'transition';
    if (normalized.includes('size_change') || normalized.includes('change_size')) return 'size_change';
    if (normalized.includes('reducer')) return 'reducer';
    if (normalized.includes('elbow')) return 'elbow';
    if (normalized === 'tee' || normalized.includes('duct_tee')) return 'tee';
    if (normalized === 'tap' || normalized.includes('duct_tap')) return 'tap';
    if (normalized.includes('flex')) return 'flex_duct';
    if (normalized.includes('supply') || normalized === 'sa' || normalized.includes('diffuser')) return 'supply_diffuser';
    if (normalized.includes('return') || normalized === 'ra') return 'return_grille';
    if (normalized.includes('transfer') || normalized === 'ta') return 'transfer_grille';
    if (normalized.includes('condensate')) return 'condensate_piping';
    if (normalized.includes('refriger')) return 'refrigerant_piping';
    if (normalized.includes('pipe') || normalized.includes('chw')) return 'chilled_water_piping';
    if (normalized.includes('duct')) return 'ductwork';
    if (normalized.includes('note')) return 'note';
    return normalized || 'other';
  }

  private defaultComponentSpecifications(type: string): string {
    const specs: Record<string, string> = {
      package_unit: 'Package/RTU unit; validar tonnage, CFM, alimentación eléctrica, curb/base, controles y accesorios.',
      piu: 'Powered induction unit; validar tag, tamaño, CFM, controles, duct connections y requisitos de instalación.',
      vav: 'VAV box; validar tag, tamaño, CFM, controles, reheat si aplica, damper y conexiones de ducto.',
      fcu: 'CHW fan coil unit; validar capacidad, coil, fan, drenaje de condensado, conexiones CHW, válvulas y controles.',
      exhaust_fan: 'Exhaust fan; validar CFM, presión estática, ubicación, descarga, backdraft damper y alimentación.',
      supply_diffuser: 'Supply diffuser; validar tipo, tamaño, cuello, patrón de tiro, damper y balance de aire.',
      return_grille: 'Return grille; validar tamaño, mounting, plenum/duct connection y acabado.',
      transfer_grille: 'Transfer grille; validar tamaño, ubicación, acústica y rating si aplica.',
      ductwork: 'Ductwork lot; incluye ducto, fittings, sellado, soportes e insulation/liner según alcance.',
      chilled_water_piping: 'CHW piping; validar diámetros, insulation, válvulas, soportes, tie-ins, pruebas y flushing.',
      refrigerant_piping: 'Refrigeration piping; validar diámetros, aislamiento, recorrido, prueba de presión/vacío y carga.',
      condensate_piping: 'Condensate piping; validar longitud, pendiente, drenaje, cleanouts y punto de conexión.',
      damper: 'Damper; validar tipo, tamaño, accionamiento, acceso y rating si aplica.',
      thermostat: 'Thermostat/control sensor; validar ubicación, cableado, compatibilidad y programación.',
      control_device: 'Control device; validar señal, alimentación, integración BMS y cableado.',
      other: 'Componente detectado por IA; validar contra plano, especificaciones del proyecto y notas.',
    };
    return specs[type] ?? specs['other'];
  }




}
