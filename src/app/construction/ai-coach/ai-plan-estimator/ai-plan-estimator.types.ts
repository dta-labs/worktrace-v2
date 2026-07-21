export interface AiPlanEstimatorConfig {
  apiKey?: string;
  model?: string;
  endpoint?: string;
  maxTokens?: number;
}

export interface AiPlanTakeoffItem {
  item: string;
  quantity: number;
  unit: string;
  notes?: string;
}

export interface AiPlanTakeoffResult {
  summary: string;
  confidence: number;
  warnings: string[];
  assumptions: string[];
  notes: string;
  takeoff: AiPlanTakeoffItem[];
}

export interface AiPlanEstimatorRequest {
  projectName: string;
  clientName: string;
  jobsiteLocation: string;
  notes?: string;
  assumptions?: string;
  fileName?: string;
}
