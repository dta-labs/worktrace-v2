import { AsyncPipe, CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, ViewChild, inject } from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { firstValueFrom } from 'rxjs';
import { ClientsService } from '../clients.service';
import { ComponentInventoryTableComponent } from './components/component-inventory-table.component';
import { AiComponentItem, AiEstimate, AiEstimateConfidence, ComponentBoundingBox, EstimatorConfig, EstimateResult, ProjectParameters, ProjectSheetInfo } from './models/estimator.types';
import { AiEstimatorProxyService } from './services/ai-estimator-proxy.service';
import { AiProviderConfigService } from './services/ai-provider-config.service';
import { EstimateConsolidationService } from './services/estimate-consolidation.service';
import { EstimateCostService } from './services/estimate-cost.service';
import { EstimateExportService } from './services/estimate-export.service';
import { EstimatorCacheService } from './services/estimator-cache.service';
import { MechanicalPdfService } from './services/mechanical-pdf.service';

const DEFAULT_SCOPE = ['Demolition as noted', 'Relocate (2) VAV', '(1) new PIU', 'CHW FCU', 'CHW piping & insulation', '(12) relocated SA', '(6) new SA', '(18) new RA', '(3) TA', 'CTAB'];

const COMPONENT_REFERENCES: Record<string, Pick<AiComponentItem, 'image_url' | 'image_source_url' | 'image_source_name'>> = {
  package_unit: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2f/Shaft_dupont_mississauga_on.jpg/250px-Shaft_dupont_mississauga_on.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Duct_(flow)',
    image_source_name: 'Wikimedia / Duct (flow)',
  },
  piu: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Vaviable_Air_Volume_System.png',
    image_source_url: 'https://en.wikipedia.org/wiki/Variable_air_volume',
    image_source_name: 'Wikimedia / Variable air volume',
  },
  vav: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Vaviable_Air_Volume_System.png',
    image_source_url: 'https://en.wikipedia.org/wiki/Variable_air_volume',
    image_source_name: 'Wikimedia / Variable air volume',
  },
  fcu: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Fan-Coil_Unit.jpg/330px-Fan-Coil_Unit.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Fan_coil_unit',
    image_source_name: 'Wikimedia / Fan coil unit',
  },
  exhaust_fan: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Floor_Register.jpg/250px-Floor_Register.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Register_(air_and_heating)',
    image_source_name: 'Wikimedia / Register',
  },
  supply_diffuser: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/0/01/Central_ventilation_tube2.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Diffuser_(thermodynamics)',
    image_source_name: 'Wikimedia / Diffuser',
  },
  return_grille: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Floor_Register.jpg/250px-Floor_Register.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Register_(air_and_heating)',
    image_source_name: 'Wikimedia / Register',
  },
  transfer_grille: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Floor_Register.jpg/250px-Floor_Register.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Register_(air_and_heating)',
    image_source_name: 'Wikimedia / Register',
  },
  ductwork: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/0/01/Central_ventilation_tube2.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Duct_(flow)',
    image_source_name: 'Wikimedia / Ductwork',
  },
  chilled_water_piping: {
    image_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2f/Shaft_dupont_mississauga_on.jpg/250px-Shaft_dupont_mississauga_on.jpg',
    image_source_url: 'https://en.wikipedia.org/wiki/Pipe_insulation',
    image_source_name: 'Wikimedia / Pipe insulation',
  },
};

@Component({
  selector: 'app-bids-ai-coach',
  imports: [
    CommonModule,
    AsyncPipe,
    ReactiveFormsModule,
    ComponentInventoryTableComponent,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatChipsModule,
    MatDividerModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSnackBarModule,
    MatTableModule,
    MatToolbarModule,
  ],
  templateUrl: './ai-coach.component.html',
  styleUrl: './ai-coach.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BidsAiCoachComponent {
  private readonly fb = inject(FormBuilder);
  private readonly aiEstimator = inject(AiEstimatorProxyService);
  private readonly providerConfig = inject(AiProviderConfigService);
  private readonly cache = inject(EstimatorCacheService);
  private readonly mechanicalPdf = inject(MechanicalPdfService);
  private readonly consolidation = inject(EstimateConsolidationService);
  private readonly costs = inject(EstimateCostService);
  private readonly exports = inject(EstimateExportService);
  private readonly clients = inject(ClientsService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly clients$ = this.clients.clients$();

  readonly form = this.fb.group({
    projectName: ['', Validators.required],
    clientName: ['', Validators.required],
    location: ['Orlando, FL', Validators.required],
    provider: ['groq' as 'openai' | 'groq', Validators.required],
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
    scopes: this.fb.array(DEFAULT_SCOPE.map((label) => this.fb.group({ label, selected: true }))),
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

  openAiModel = 'gpt-5.4';
  groqModel = 'meta-llama/llama-4-scout-17b-16e-instruct';
  endpoint = '';
  readings = 1;
  maxMechanicalSheets = 30;
  aggregationStrategy: 'average' | 'conservative' = 'conservative';
  seed = 24012026;

  selectedFile?: File;
  loading = false;
  result?: EstimateResult;
  takeoff?: AiEstimate;
  aiReadings: AiEstimate[] = [];
  selectedSheets: ProjectSheetInfo[] = [];
  selectedSheetImages: string[] = [];
  components: AiComponentItem[] = [];
  locating = false;
  readonly columns = ['description', 'quantity', 'unitCost', 'total'];
  readonly readingColumns = ['run', 'tons', 'vav', 'fcu', 'supply', 'days', 'demo'];

  @ViewChild('takeoffPanel') private takeoffPanel?: ElementRef<HTMLElement>;
  @ViewChild('resultPanel') private resultPanel?: ElementRef<HTMLElement>;

  get scopes(): FormArray {
    return this.form.controls.scopes;
  }

  get confidence(): AiEstimateConfidence | undefined {
    return this.takeoff?.confidence;
  }

  get visibleComponents(): AiComponentItem[] {
    return this.components.filter((item) => Number(item.quantity) !== 0);
  }

  get confirmedComponents(): AiComponentItem[] {
    return this.visibleComponents.filter((item) => this.componentSource(item) === 'Extraído');
  }

  get calculatedComponents(): AiComponentItem[] {
    return this.visibleComponents.filter((item) => this.componentSource(item) !== 'Extraído');
  }

  onCompanyChanged(name: string): void {
    this.form.controls.clientName.setValue(name || '');
  }

  onFileSelected(event: Event): void {
    this.selectedFile = (event.target as HTMLInputElement).files?.[0];
  }

  addScope(): void {
    const label = this.form.controls.newScope.value?.trim();
    if (!label) {
      return;
    }
    this.scopes.push(this.fb.group({ label, selected: true }));
    this.form.controls.newScope.setValue('');
  }

  async analyzePlan(): Promise<void> {
    if (!this.selectedFile || this.form.invalid) {
      this.snackBar.open('Indica proyecto, cliente, ubicación y un plano PDF.', 'Cerrar');
      return;
    }

    this.resetAnalysis();

    try {
      const projectImages = await this.mechanicalPdf.render(this.selectedFile, this.maxMechanicalSheets);
      this.selectedSheets = projectImages.sheets;
      this.selectedSheetImages = projectImages.images;
      const scope = this.selectedScope();
      const config = this.estimatorConfig(2600);
      const cacheKey = await this.cache.extractionKey(this.selectedFile, scope, config, this.form.controls.location.value!);
      const cached = this.cache.readExtraction(cacheKey);

      if (cached) {
        this.presentTakeoff(cached.takeoff, cached.aiReadings, 'Inventario recuperado del caché para este PDF.');
        return;
      }

      const readings = await this.collectAiReadings(projectImages.images, scope, config, cacheKey);
      const takeoff = this.consolidation.consolidateProject(readings, this.selectedSheets, this.aggregationStrategy);

      if (!this.cache.writeExtraction(cacheKey, { takeoff, aiReadings: readings })) {
        this.snackBar.open('El inventario se generó, pero no se pudo guardar en caché local.', 'Cerrar');
      }

      this.presentTakeoff(takeoff, readings, 'Takeoff generado. Revisa y valida las cantidades.');
    } catch (error) {
      this.snackBar.open(this.userErrorMessage(error, 'No se pudo generar el takeoff.'), 'Cerrar', { duration: 7000 });
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  generateEstimate(): void {
    if (!this.takeoff && !this.aiReadings.length) {
      this.snackBar.open('Primero analiza el plano para generar un takeoff.', 'Cerrar');
      return;
    }
    if (this.form.invalid || this.takeoffForm.invalid) {
      this.snackBar.open('Revisa datos del proyecto y cantidades detectadas.', 'Cerrar');
      return;
    }

    const validatedTakeoff = this.takeoffFromForm();
    this.takeoff = validatedTakeoff;
    this.components = this.componentsFromTakeoff(validatedTakeoff);
    this.result = this.costs.calculate(validatedTakeoff, this.parameters(), this.aiReadings, this.componentsFromTakeoff(validatedTakeoff));

    this.cdr.detectChanges();
    queueMicrotask(() => this.resultPanel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    this.snackBar.open('Presupuesto calculado con cantidades validadas.', 'Cerrar');
  }

  async localizeComponents(): Promise<void> {
    if (!this.selectedSheetImages.length || !this.components.length) {
      this.snackBar.open('Primero genera el takeoff para tener hojas y componentes a localizar.', 'Cerrar');
      return;
    }

    this.locating = true;
    this.cdr.markForCheck();

    try {
      const config = this.estimatorConfig(900);
      const localized: AiComponentItem[] = [];

      for (let index = 0; index < this.selectedSheetImages.length; index++) {
        const sheet = this.selectedSheets[index];
        const prompt = this.buildLocalizationPrompt(sheet, this.components);
        const response = await this.callEstimatorWithBackoff(this.selectedSheetImages[index], prompt, config);
        localized.push(...this.componentsWithSheetContext(response.components ?? [], sheet));
      }

      this.components = this.mergeLocalizedComponents(this.components, localized);
      if (this.takeoff) {
        this.takeoff = { ...this.takeoff, components: this.components };
      }
      if (this.result) {
        this.result = { ...this.result, components: this.components, takeoff: this.takeoff ?? this.result.takeoff };
      }
      this.snackBar.open('Sombreado localizado. Ya puedes generar el PDF de revisión.', 'Cerrar');
    } catch (error) {
      this.snackBar.open(this.userErrorMessage(error, 'No se pudo localizar el sombreado.'), 'Cerrar', { duration: 7000 });
    } finally {
      this.locating = false;
      this.cdr.markForCheck();
    }
  }

  downloadExcel(): void {
    if (this.result) {
      this.exports.excel(this.result, this.aiReadings, this.visibleComponents, this.result.sheets ?? this.selectedSheets, this.safeName());
    }
  }

  downloadComponentText(): void {
    if (this.visibleComponents.length) {
      this.exports.text(this.visibleComponents, this.safeName());
    }
  }

  downloadPdf(): void {
    if (this.result) {
      this.exports.budgetPdf(this.result, this.safeName());
    }
  }

  downloadReviewPdf(): void {
    if (!this.selectedSheetImages.length) {
      this.snackBar.open('Primero analiza el plano para generar hojas de revisión.', 'Cerrar');
      return;
    }
    this.exports.reviewPdf(this.selectedSheetImages, this.selectedSheets, this.visibleComponents, this.safeName());
  }

  currency(value: number): string {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
  }

  percent(value?: number): string {
    return `${Math.round((value ?? 0) * 100)}%`;
  }

  componentDimensions(item: AiComponentItem): string {
    const values = [item.width, item.height, item.length];
    if (values.some((value) => value !== undefined && value !== null)) {
      return values.map((value) => value ?? '—').join(' × ');
    }
    return item.size || '—';
  }

  componentSource(item: AiComponentItem): 'Extraído' | 'Calculado' | '—' {
    if (item.measurement_method === 'annotation' || (item.measurement_method === 'not_applicable' && !!item.raw_annotation)) {
      return 'Extraído';
    }
    if (['scale', 'calculated', 'estimated'].includes(item.measurement_method || '')) {
      return 'Calculado';
    }
    return '—';
  }

  private resetAnalysis(): void {
    this.loading = true;
    this.result = undefined;
    this.takeoff = undefined;
    this.aiReadings = [];
    this.selectedSheets = [];
    this.selectedSheetImages = [];
    this.components = [];
    this.cdr.markForCheck();
  }

  private selectedScope(): string[] {
    return this.scopes.controls.filter((control) => control.value.selected).map((control) => control.value.label);
  }

  private estimatorConfig(maxTokens: number): EstimatorConfig {
    const provider = this.form.controls.provider.value || 'groq';
    return this.providerConfig.resolve({
      provider,
      model: undefined,
      openAiModel: this.openAiModel,
      groqModel: this.groqModel,
      endpoint: this.endpoint || undefined,
      maxTokens,
      seed: this.seed,
    });
  }

  private async collectAiReadings(images: string[], scope: string[], config: EstimatorConfig, cacheKey: string): Promise<AiEstimate[]> {
    const readings: AiEstimate[] = [];
    const runCount = Math.max(1, Math.min(5, Math.round(this.readings || 1)));
    for (let run = 0; run < runCount; run++) {
      for (const batch of this.mechanicalPdf.batches(images, this.selectedSheets)) {
        const sheetKey = `${cacheKey}:run:${run}:page:${batch.sheets[0]?.page ?? 1}`;
        const reading = this.cache.readSheet(sheetKey) ?? await this.extractSheet(batch.images, batch.sheets[0], scope, config);
        readings.push(reading);
        this.cache.writeSheet(sheetKey, reading);
      }
    }
    return readings;
  }

  private async extractSheet(images: string[], sheet: ProjectSheetInfo | undefined, scope: string[], config: EstimatorConfig): Promise<AiEstimate> {
    const prompt = this.buildPrompt(this.form.controls.location.value!, scope, sheet ? [sheet] : [], sheet?.extracted_text ?? '');
    const reading = await this.callEstimatorWithBackoff(images, prompt, config);
    return this.validateReadingEvidence(reading, sheet);
  }

  private async callEstimatorWithBackoff(images: string | string[], prompt: string, config: EstimatorConfig): Promise<AiEstimate> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.aiEstimator.estimate(images, prompt, config);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('AI_RATE_LIMIT') || attempt === 2) {
          throw new Error(message.replace('AI_RATE_LIMIT: ', 'El proveedor de IA alcanzó el rate limit. '));
        }

        const duration = message.match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)s/i);
        const waitSeconds = duration
          ? Math.ceil(Number(duration[1] ?? 0) * 60 + Number(duration[2] ?? 0) + 1)
          : Math.ceil(Number(message.match(/retry-after[:= ]+([\d.]+)/i)?.[1] ?? 20) + 1);

        if (waitSeconds > 120) {
          const minutes = Math.floor(waitSeconds / 60);
          const seconds = waitSeconds % 60;
          throw new Error(`El proveedor de IA agotó la cuota. Reintento sugerido en ${minutes}m ${seconds}s. Las hojas ya completadas quedaron guardadas.`);
        }

        this.snackBar.open(`Rate limit detectado. Reintentando en ${waitSeconds}s…`, 'Cerrar', { duration: 5000 });
        await this.delay(waitSeconds * 1000);
      }
    }
    throw new Error('El proveedor de IA alcanzó el rate limit.');
  }

  private presentTakeoff(takeoff: AiEstimate, readings: AiEstimate[], message: string): void {
    this.takeoff = takeoff;
    this.aiReadings = readings;
    this.components = this.componentsFromTakeoff(takeoff);
    this.patchTakeoffForm(takeoff);
    this.loading = false;
    this.cdr.detectChanges();
    queueMicrotask(() => this.takeoffPanel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    this.snackBar.open(message, 'Cerrar');
  }

  private validateReadingEvidence(reading: AiEstimate, sheet?: ProjectSheetInfo): AiEstimate {
    const source = this.normalizeEvidence(sheet?.extracted_text ?? '');
    const warnings = [...(reading.warnings ?? [])];
    const numericDimension = (value: unknown): number | undefined => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    };

    const components = (reading.components ?? []).map((component) => {
      const item: AiComponentItem = {
        ...component,
        quantity: Number.isFinite(Number(component.quantity)) ? Number(component.quantity) : 0,
        width: numericDimension(component.width),
        height: numericDimension(component.height),
        length: numericDimension(component.length),
        plan_reference: component.plan_reference || sheet?.sheet_number,
      };

      if (/^\s*0(?:\.0+)?\s*[x×]\s*0(?:\.0+)?/i.test(item.size || '')) {
        item.size = undefined;
      }

      if (item.measurement_method === 'annotation') {
        const evidence = this.normalizeEvidence(item.raw_annotation ?? '');
        if (!evidence || !source || !source.includes(evidence)) {
          item.measurement_method = 'estimated';
          item.raw_annotation = undefined;
          item.confidence = Math.min(item.confidence ?? 0.4, 0.4);
          warnings.push(`${item.id || item.tag || item.type}: anotación no encontrada literalmente en el texto del PDF; reclasificada como calculada.`);
        }
      }
      return item;
    }).filter((item) => item.quantity > 0);

    const compactSheet = sheet
      ? { page: sheet.page, sheet_number: sheet.sheet_number, title: sheet.title, discipline: sheet.discipline }
      : undefined;

    return {
      ...reading,
      sheets: compactSheet ? [compactSheet] : reading.sheets,
      components,
      warnings: [...new Set(warnings)],
    };
  }

  private normalizeEvidence(value: string): string {
    return value
      .toUpperCase()
      .replace(/\[X=[^\]]+\]/g, '')
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  }

  private userErrorMessage(error: unknown, fallback: string): string {
    const message = error instanceof Error ? error.message : String(error || fallback);
    if (/Expected .* after array element in JSON|JSON\.parse|Unexpected token|unterminated|JSON inválido|JSON invalid/i.test(message)) {
      return 'El proveedor de IA devolvió JSON incompleto o mal formado para una hoja. Reintenta.';
    }
    return message || fallback;
  }

  private buildLocalizationPrompt(sheet: ProjectSheetInfo | undefined, components: AiComponentItem[]): string {
    const candidates = components
      .filter((item) => item.quantity > 0)
      .slice(0, 60)
      .map((item) => ({
        id: item.id || item.tag || item.label || item.type,
        type: item.type,
        tag: item.tag || item.label || '',
        label: item.label || '',
        quantity: item.quantity,
        unit: item.unit || 'ea',
      }));

    return `Localiza visualmente componentes HVAC SOLO en esta hoja ${sheet?.sheet_number ?? ''} página ${sheet?.page ?? ''}.
No hagas takeoff ni costos. Devuelve SOLO JSON minificado:
{"components":[{"id":"mismo id/tag recibido","type":"...","tag":"...","label":"...","bboxes":[{"page":${sheet?.page ?? 1},"sheet_number":"${sheet?.sheet_number ?? ''}","x":0,"y":0,"width":0,"height":0}],"confidence":0.0,"notes":"..."}]}
Coordenadas bbox normalizadas 0..1 respecto a la imagen completa. Si un tag aparece varias veces, devuelve una caja por ocurrencia. Si no encuentras un componente, devuelve bboxes:[].
Componentes a buscar: ${JSON.stringify(candidates)}.`;
  }

  private mergeLocalizedComponents(base: AiComponentItem[], localized: AiComponentItem[]): AiComponentItem[] {
    return base.map((item) => {
      const matches = localized.filter((candidate) => this.sameComponent(item, candidate));
      const bboxes = matches.flatMap((candidate) => candidate.bboxes ?? (candidate.bbox ? [candidate.bbox] : []));
      if (!bboxes.length) {
        return item;
      }
      return {
        ...item,
        bbox: bboxes[0],
        bboxes,
        confidence: Math.max(item.confidence ?? 0, ...matches.map((candidate) => candidate.confidence ?? 0)),
        notes: [item.notes, ...matches.map((candidate) => candidate.notes).filter(Boolean)].filter(Boolean).join(' | '),
      };
    });
  }

  private componentsWithSheetContext(components: AiComponentItem[], sheet: ProjectSheetInfo | undefined): AiComponentItem[] {
    return components.map((component) => {
      const boxes = component.bboxes ?? (component.bbox ? [component.bbox] : []);
      const bboxes = boxes.map((box) => ({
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
    const aKeys = [a.id, a.tag, a.label].filter(Boolean).map((value) => String(value).toLowerCase());
    const bKeys = [b.id, b.tag, b.label].filter(Boolean).map((value) => String(value).toLowerCase());
    if (aKeys.length && bKeys.length) {
      return a.type === b.type && aKeys.some((key) => bKeys.includes(key));
    }
    return a.type === b.type && !aKeys.length && !bKeys.length;
  }

  private buildPrompt(location: string, scope: string[], sheets: ProjectSheetInfo[] = [], extractedText = ''): string {
    const scopeText = scope.join(', ');
    const sheetText = sheets.map((sheet) => `${sheet.sheet_number}=p${sheet.page}`).join(', ') || 'página inicial';
    return `Extrae un takeoff HVAC exhaustivo de estas hojas mecánicas (${sheetText}). Ubicación: ${location}. Alcance: ${scopeText}. No calcules costos.
FUENTE AUTORITATIVA DE TEXTO: al final se proporciona el texto extraído del PDF con coordenadas. Para raw_annotation copia exclusivamente fragmentos literales de esa fuente.
Identifica todos los componentes visibles y notas que afectan al takeoff. Separa ductwork por tramos/accesorios (transition, size_change, reducer, elbow, tee, tap).
Regla prioritaria: transcribe exactamente anotaciones impresas. Si no existe anotación de longitud, usa scale o calculated. Si no hay escala fiable, usa estimated y agrega warning.
Responde solo JSON minificado. Claves requeridas: components, sheets, tonnage_total, ductwork_weight_kg, piping_weight_kg, equipment, air_distribution, ductwork_complexity, ductwork_factors, piping, demo_hours_estimate, installation_days_estimate, needs_high_lift, needs_test_balance, technical_notes, warnings, confidence.
TIPOS: ductwork,transition,size_change,reducer,elbow,tee,tap,flex_duct,supply_diffuser,return_grille,transfer_grille,vav,vsv,thermostat,exhaust_fan,package_unit,piu,fcu,chilled_water_piping,refrigerant_piping,condensate_piping,damper,control_device,note,other.
Texto extraído del PDF:\n${this.mechanicalPdf.relevantText(extractedText) || '[PDF sin capa de texto]'}`;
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
    const aggregate = this.aggregateComponentsFromQuantities(takeoff).map((item) => this.enrichComponent(item));
    const aiDetails = (takeoff.components ?? []).map((item) => this.enrichComponent(item));
    if (!aiDetails.length) {
      return aggregate.filter((item) => item.quantity > 0).sort((a, b) => a.type.localeCompare(b.type));
    }

    const detailedTypes = new Set(aiDetails.map((item) => item.type));
    const missingAggregates = aggregate.filter((item) => item.quantity > 0 && !detailedTypes.has(item.type));
    return [...aiDetails.filter((item) => item.quantity > 0), ...missingAggregates]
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
    const reference = COMPONENT_REFERENCES[type] ?? COMPONENT_REFERENCES['ductwork'];
    return {
      ...component,
      type,
      specifications: component.specifications || this.defaultComponentSpecifications(type),
      quantity: Number.isFinite(+component.quantity) ? +component.quantity : 0,
      unit: component.unit || 'ea',
      confidence: Number.isFinite(component.confidence) ? component.confidence : undefined,
      image_url: component.image_url || reference.image_url,
      image_source_url: component.image_source_url || reference.image_source_url,
      image_source_name: component.image_source_name || reference.image_source_name,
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

  private parameters(): ProjectParameters {
    const v = this.form.getRawValue();
    return {
      projectName: v.projectName!,
      location: v.location!,
      milesFromShop: +v.milesFromShop!,
      crewSize: +v.crewSize!,
      mpg: +v.mpg!,
      gasPrice: +v.gasPrice!,
      hotelRate: +v.hotelRate!,
      mealRate: +v.mealRate!,
      salesTaxRate: +v.salesTaxRate!,
      indirectRate: +v.indirectRate!,
      profitRate: +v.profitRate!,
    };
  }

  private safeName(): string {
    return (this.result?.project.projectName || this.form.controls.projectName.value || 'ibider').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
