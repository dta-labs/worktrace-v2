import { ConnectionType, ConstructionType } from './shop.models';

export type PressureClass =
  | '0.5 in. w.g.'
  | '1 in. w.g.'
  | '2 in. w.g.'
  | '3 in. w.g.'
  | '4 in. w.g.'
  | '6 in. w.g.'
  | '10 in. w.g.'
  | 'Custom';

export type PressureMode = 'Positive' | 'Negative';

export type SeamType =
  | 'Pittsburgh'
  | 'Snap Lock'
  | 'Grooved Seam'
  | 'Button Punch Snap Lock'
  | 'Welded Seam'
  | 'Standing Seam'
  | 'Custom';

export type SmacnaStatus = 'Unverified' | 'Needs Review' | 'SMACNA Checked' | 'Approved for Fabrication';

export type SmacnaMissingField =
  | 'width'
  | 'height'
  | 'length'
  | 'gauge'
  | 'material'
  | 'constructionType'
  | 'pressureClass'
  | 'pressureMode'
  | 'inletConnection'
  | 'outletConnection'
  | 'seamType';

export type ConstructionClassResult = 'Pending Calculation';

export type DuctShape = 'Rectangular';

export interface SmacnaWarning {
  code: 'SMACNA_TABLE_NOT_IMPLEMENTED' | 'SMACNA_MANUAL_REVIEW_REQUIRED';
  message: string;
}

export interface SmacnaError {
  code: 'SMACNA_MISSING_REQUIRED_INPUT';
  field: SmacnaMissingField;
  message: string;
}

export interface ReinforcementRecommendation {
  reinforcementRequired: boolean | null;
  type: 'Pending Calculation';
  size: 'Pending Calculation';
  spacing: 'Pending Calculation';
}

export interface SmacnaCheckInput {
  shape: DuctShape;
  width: number;
  height: number;
  length: number;
  gauge: string;
  material: string;
  constructionType: ConstructionType;
  pressureClass: PressureClass | null;
  pressureMode: PressureMode | null;
  inletConnection: ConnectionType;
  outletConnection: ConnectionType;
  jointType?: string | null;
  seamType: SeamType | null;
}

export interface SmacnaCheckResult {
  status: SmacnaStatus;
  constructionClass: ConstructionClassResult;
  reinforcementClass: ConstructionClassResult;
  reinforcementRequired: null;
  missingFields: SmacnaMissingField[];
  warnings: SmacnaWarning[];
  errors: SmacnaError[];
  recommendation: ReinforcementRecommendation;
  notes: string[];
}
