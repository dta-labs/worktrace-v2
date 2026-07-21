export type FittingCategory =
  | 'All'
  | 'Ducts'
  | 'Elbows'
  | 'Transitions'
  | 'Offsets'
  | 'Reducers'
  | 'Branches'
  | 'Caps'
  | 'Boxes'
  | 'Boots'
  | 'Accessories';

export type BuilderKind =
  | 'straight'
  | 'elbow90'
  | 'elbow45'
  | 'transition'
  | 'offset'
  | 'generic';

export type TransitionVariant =
  | 'Centered'
  | 'Flat Top'
  | 'Flat Bottom'
  | 'Flat Left'
  | 'Flat Right';

export type ConnectionType = 'TDF' | 'TDC' | 'S&D' | 'Slip' | 'Drive' | 'Raw Edge' | 'Custom';
export type FabricationOrderType = 'Fabrication Only' | 'Internal Project' | 'From Bid';
export type ShopOrderSource = 'project' | 'fabricationOnly' | 'estimate';
export type HorizontalDirection = 'Left' | 'Right';
export type VerticalDirection = 'Up' | 'Down';
export type ConstructionType = 'Single Wall' | 'Lined Inside' | 'Double Wall';
export type PressureMode = 'Positive' | 'Negative';
export type DuctReinforcementType = 'None' | 'External Reinforcement' | 'Internal Tie Rods' | 'Both';

export interface DimensionField {
  key: string;
  label: string;
  unit: 'in' | 'deg' | 'qty' | 'text';
  defaultValue?: string | number;
}

export interface FittingDefinition {
  id: string;
  name: string;
  spanishAlias: string;
  category: FittingCategory;
  family?: string;
  image: string;
  builderKind: BuilderKind;
  description: string;
  status?: 'available' | 'comingSoon';
  engineKey?: string;
  icon?: string;
  tags?: string[];
  fields: DimensionField[];
  buildStatus: 'Generated Preview' | 'Catalog Preview Only';
}


export interface ShopConnectionMaterialBreakdown {
  tdfLinearFt?: number;
  tdfMaterialFt2?: number;
  tdcLinearFt?: number;
  slipPieces?: number;
  drivePieces?: number;
  rawEdgeLinearFt?: number;
  customLinearFt?: number;
}

export interface ShopAccessoryBreakdown {
  corners?: number;
  screws?: number;
  cleats?: number;
  tieRods?: number;
  gClips?: number;
}

export interface ShopWeightBreakdown {
  sheetMetalLb: number;
  connectionsLb: number;
  reinforcementLb: number;
  accessoriesLb: number;
  totalLb: number;
}

export interface ShopLaborBreakdown {
  connectionMinutes: number;
  assemblyMinutes: number;
  totalMinutes: number;
}

export interface ShopManufacturingBreakdown {
  sheetMetalFt2: number;
  developedAreaFt2: number;
  connectionMaterial: ShopConnectionMaterialBreakdown;
  accessories: ShopAccessoryBreakdown;
  weight: ShopWeightBreakdown;
  labor: ShopLaborBreakdown;
  notes: string[];
}

export interface FabricationPiece {
  id: string;
  fittingId: string;
  fittingName: string;
  spanishAlias: string;
  category: string;
  image: string;
  builderKind: BuilderKind;
  variant?: string;
  horizontalDirection?: HorizontalDirection;
  verticalDirection?: VerticalDirection;
  dimensions: Record<string, string | number>;
  widthA?: number;
  heightB?: number;
  lengthL?: number;
  gauge: string;
  material: string;
  quantity: number;
  inletConnection: ConnectionType;
  outletConnection: ConnectionType;
  connectionNote?: string;
  notes?: string;
  constructionType: ConstructionType;
  linerThickness?: number;
  innerSkinGauge?: string;
  outerSkinGauge?: string;
  perforatedInnerLiner?: boolean;
  estimatedAreaFt2?: number;
  estimatedWeightLb?: number;
  developedAreaFt2?: number;
  materialLbFt2?: number;
  sheetWeightLb?: number;
  connectionWeightLb?: number;
  reinforcementWeightLb?: number;
  laborMinutes?: number;
  materialCost?: number;
  laborCost?: number;
  totalCost?: number;
  smacnaStatus?: 'compliant' | 'warning' | 'nonCompliant' | 'unverified' | 'Unverified' | 'Needs Review' | 'SMACNA Checked' | 'Approved for Fabrication';
  smacnaMessage?: string;
  smacnaRuleReference?: string;
  smacnaNotes?: string[];
  smacnaMissingFields?: string[];
  connectionSummary?: string;
  pressureClass?: string | null;
  pressureMode?: PressureMode | null;
  ductConstructionClass?: string;
  reinforcementClass?: string;
  jointType?: string;
  seamType?: string;
  supportNote?: string;
  reinforcementRequired?: boolean;
  reinforcementType?: DuctReinforcementType;
  reinforcementSize?: string;
  reinforcementSpacing?: number | null;
  reinforcementQty?: number;
  tieRodQty?: number;
  reinforcementNote?: string;
  tdfFt?: number;
  tdcFt?: number;
  slipCount?: number;
  driveCount?: number;
  cleatCount?: number;
  screwCount?: number;
  cornerCount?: number;
  shopNotes?: string;
  markNumber?: string;
  productionNotes?: string;
  manufacturingBreakdown?: ShopManufacturingBreakdown;
  engineId?: string;
}

export type FabricationOrderStatus =
  | 'Draft'
  | 'Submitted'
  | 'Pending Approval'
  | 'Approved'
  | 'Production'
  | 'In Production'
  | 'Completed'
  | 'Cancelled';

export interface FabricationOrder {
  id: string;
  orderNumber: string;
  source?: ShopOrderSource;
  estimateId?: string | null;
  bidId?: string | null;
  orderType?: FabricationOrderType;
  revision?: number;
  isLocked?: boolean;
  projectId?: string | null;
  projectName: string;
  customerId?: string;
  customerName: string;
  requestedBy: string;
  dateRequired: string;
  status: FabricationOrderStatus;
  totalArea?: number;
  totalWeight?: number;
  totalAreaFt2?: number;
  totalWeightLb?: number;
  totalPieces?: number;
  finalFabricationPrice?: number;
  manufacturingCost?: number;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  submittedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  productionAt?: string;
  completedAt?: string;
  pieces: FabricationPiece[];
}
