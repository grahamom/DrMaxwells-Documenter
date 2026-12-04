/**
 * @file tableauTypes.ts
 * @author Ruaidhrí Maxwell
 * @description Shared TypeScript domain types for parsed Tableau workbooks (.twb/.twbx),
 * standalone data sources (.tds/.tdsx), lineage graphs, consolidated bundles, and AI explanations.
 */

export type TableauFileFormat = 'twb' | 'twbx' | 'tds' | 'tdsx';

export type LineageNodeType =
  | 'connection'
  | 'custom_sql'
  | 'raw_field'
  | 'parameter'
  | 'calculated_field'
  | 'worksheet'
  | 'dashboard';

export type AiProviderId =
  | 'gemini'
  | 'anthropic'
  | 'azure_openai'
  | 'github_models'
  | 'openai_compatible';

export interface TableauConnection {
  id: string;
  name: string;
  caption: string;
  connectionClass: string;
  server: string;
  dbname: string;
  schema: string;
  warehouse: string;
  port: string;
  username: string;
  filename: string;
  authentication: string;
  isPublished: boolean;
}

export interface CustomSqlBlock {
  id: string;
  workbookName: string;
  datasourceName: string;
  connectionName: string;
  name: string;
  sql: string;
  aiSummary?: string;
}

export interface TableauDataSource {
  id: string;
  workbookId: string;
  workbookName: string;
  internalName: string;
  caption: string;
  hasExtract: boolean;
  isPublished: boolean;
  publishedName: string;
  connections: TableauConnection[];
  tables: string[];
  customSqls: CustomSqlBlock[];
  rawFieldCount: number;
  calculatedFieldCount: number;
}

export interface TableauRawField {
  id: string;
  workbookId: string;
  workbookName: string;
  datasourceId: string;
  datasourceName: string;
  internalName: string;
  caption: string;
  datatype: string;
  role: string;
  semanticType: string;
  remoteName: string;
  parentTable: string;
  hidden: boolean;
  aggregation: string;
  folder: string;
  comment: string;
  usedInWorksheets: string[];
  usedInCalculatedFields: string[];
  usageCount: number;
  isUnused: boolean;
}

export interface TableauCalculatedField {
  id: string;
  workbookId: string;
  workbookName: string;
  datasourceId: string;
  datasourceName: string;
  internalName: string;
  caption: string;
  datatype: string;
  role: string;
  semanticType: string;
  defaultAggregation: string;
  formulaRaw: string;
  formulaReadable: string;
  calculationClass: string;
  hasLod: boolean;
  lodType: string;
  hasTableCalc: boolean;
  hidden: boolean;
  folder: string;
  comment: string;
  aiSummary?: string;
  referencedFields: string[];
  referencedParameters: string[];
  usedInWorksheets: string[];
  usedInDashboards: string[];
  usageCount: number;
  isUnused: boolean;
}

export interface ParameterMember {
  value: string;
  alias: string;
}

export interface TableauParameter {
  id: string;
  workbookId: string;
  workbookName: string;
  internalName: string;
  caption: string;
  datatype: string;
  role: string;
  currentValue: string;
  currentAlias: string;
  domainType: 'all' | 'list' | 'range' | string;
  allowableValues: ParameterMember[];
  rangeMin: string;
  rangeMax: string;
  rangeStep: string;
  displayFormat: string;
  comment: string;
  referencedByCalcs: string[];
  usedInWorksheets: string[];
  usedInDashboards: string[];
  usageCount: number;
  isUnused: boolean;
}

export interface TableauWorksheet {
  id: string;
  workbookId: string;
  workbookName: string;
  name: string;
  title: string;
  datasourcesUsed: string[];
  fieldsUsed: string[];
  parametersUsed: string[];
  dashboards: string[];
}

export interface TableauDashboard {
  id: string;
  workbookId: string;
  workbookName: string;
  name: string;
  title: string;
  worksheetsUsed: string[];
  parametersUsed: string[];
}

export interface LineageNode {
  id: string;
  workbookId: string;
  workbookName: string;
  type: LineageNodeType;
  label: string;
  sublabel: string;
  metadata: Record<string, string | number | boolean>;
}

export interface LineageEdge {
  id: string;
  workbookId: string;
  workbookName: string;
  sourceId: string;
  targetId: string;
  relationship: 'contains' | 'feeds_calc' | 'parameter_input' | 'visualizes' | 'embeds';
}

export interface TableauDocument {
  id: string;
  fileName: string;
  fileFormat: TableauFileFormat;
  workbookName: string;
  tableauVersion: string;
  sourcePlatform: string;
  parsedAt: string;
  fileSizeBytes: number;
  datasources: TableauDataSource[];
  rawFields: TableauRawField[];
  calculatedFields: TableauCalculatedField[];
  parameters: TableauParameter[];
  worksheets: TableauWorksheet[];
  dashboards: TableauDashboard[];
  customSqls: CustomSqlBlock[];
  lineageNodes: LineageNode[];
  lineageEdges: LineageEdge[];
}

export interface ConsolidatedSummary {
  totalFiles: number;
  totalDataSources: number;
  totalConnections: number;
  totalCustomSqls: number;
  totalRawFields: number;
  totalCalculatedFields: number;
  unusedCalculatedFields: number;
  totalParameters: number;
  unusedParameters: number;
  totalWorksheets: number;
  totalDashboards: number;
  totalLineageEdges: number;
}

export interface ConsolidatedReportBundle {
  schemaVersion: '1.0';
  generatedAt: string;
  generatedBy: string;
  summary: ConsolidatedSummary;
  documents: TableauDocument[];
}

export interface AiExplanationRequestItem {
  id: string;
  kind: 'calculated_field' | 'custom_sql';
  name: string;
  datasourceName: string;
  code: string;
  datatype?: string;
}

export interface AiExplanationResult {
  id: string;
  summary: string;
  provider: string;
  model: string;
}

export interface AiProviderStatus {
  available: boolean;
  provider: AiProviderId;
  providerLabel: string;
  model: string;
}
