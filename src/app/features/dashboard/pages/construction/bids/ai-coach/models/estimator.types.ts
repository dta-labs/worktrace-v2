export interface EstimatorConfig {
  provider?: 'openai' | 'groq';
  model?: string;
  endpoint?: string;
  maxTokens?: number;
  seed?: number;
}

export interface ProjectParameters {
  projectName: string;
  location: string;
  milesFromShop: number;
  crewSize: number;
  mpg: number;
  gasPrice: number;
  hotelRate: number;
  mealRate: number;
  salesTaxRate: number;
  indirectRate: number;
  profitRate: number;
}

export interface AiEstimate {
  sheets?: ProjectSheetInfo[];
  components?: AiComponentItem[];
  tonnage_total?: number;
  ductwork_weight_kg?: number;
  piping_weight_kg?: number;
  equipment?: Record<string, number>;
  air_distribution?: Record<string, number>;
  ductwork_complexity?: 'low' | 'medium' | 'high';
  ductwork_factors?: Record<string, boolean>;
  piping?: Record<string, boolean | number>;
  demo_hours_estimate?: number;
  installation_days_estimate?: number;
  needs_high_lift?: boolean;
  needs_test_balance?: boolean;
  technical_notes?: string;
  warnings?: string[];
  confidence?: AiEstimateConfidence;
}

export interface AiComponentItem {
  id?: string;
  type: string;
  label?: string;
  description?: string;
  specifications?: string;
  material?: string;
  size?: string;
  width?: number;
  height?: number;
  length?: number;
  thickness?: string;
  material_code?: 'ga' | 'st' | 'al' | 'bl' | 'fi' | string;
  connection_in?: string;
  connection_out?: string;
  system?: string;
  raw_annotation?: string;
  measurement_method?: 'annotation' | 'scale' | 'calculated' | 'estimated' | 'not_applicable' | string;
  occurrence_source?: 'plan' | 'schedule' | 'note' | string;
  tag?: string;
  quantity: number;
  unit?: string;
  weight_kg?: number;
  confidence?: number;
  bbox?: ComponentBoundingBox;
  bboxes?: ComponentBoundingBox[];
  plan_reference?: string;
  notes?: string;
  image_url?: string;
  image_source_url?: string;
  image_source_name?: string;
}

export interface ComponentBoundingBox {
  page?: number;
  sheet_number?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProjectSheetInfo {
  page: number;
  sheet_number: string;
  title?: string;
  discipline?: string;
  extracted_text?: string;
}

export interface AiEstimateConfidence {
  tonnage_total?: number;
  equipment?: Record<string, number>;
  air_distribution?: Record<string, number>;
  ductwork_complexity?: number;
  ductwork_factors?: Record<string, number>;
  piping?: Record<string, number>;
  demo_hours_estimate?: number;
  installation_days_estimate?: number;
  needs_high_lift?: number;
  needs_test_balance?: number;
}

export interface EstimateLine {
  description: string;
  quantity: number;
  unitCost: number;
  total: number;
}

export interface EstimateDivision {
  name: string;
  lines: EstimateLine[];
  total: number;
}

export interface EstimateTotals {
  material: number;
  labor: number;
  rental: number;
  subcontract: number;
  tax: number;
  indirect: number;
  profit: number;
  grandTotal: number;
}

export interface EstimateResult {
  project: ProjectParameters;
  takeoff: AiEstimate;
  aiReadings: AiEstimate[];
  sheets: ProjectSheetInfo[];
  components: AiComponentItem[];
  divisions: EstimateDivision[];
  totals: EstimateTotals;
  technicalNotes: string;
  warnings: string[];
}

export interface AnalyzeSheetRequest {
  images: string[];
  prompt: string;
  config: EstimatorConfig;
}
