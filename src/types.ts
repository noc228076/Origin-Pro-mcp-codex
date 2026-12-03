export type RelativeWorkspacePath = string;

export type PageType = "worksheet" | "matrix" | "graph" | "layout" | "notes";

export type WorksheetCell = string | number | boolean | null;

export type WorksheetData = WorksheetCell[][];

export type PlotType = "line" | "scatter" | "line_symbol" | "column";

export type ExportFormat = "png" | "jpg" | "tif" | "pdf" | "eps" | "bmp" | "emf";

export type AxisName = "x" | "y" | "y2";

export type AxisTickDirection = "in" | "out" | "both" | "none";

export type ColumnDesignation = "X" | "Y" | "Z" | "E" | "L" | "M";

export type GraphTheme = "journal" | "nature" | "science" | "cell";

export type ImportMode = "replace" | "append" | "new_cols" | "new_sheets";

export type LabelAction = "list" | "upsert" | "delete" | "clear_prefix";

export type LabelAttach = "data" | "page" | "scale";

export type StackedPreset = "minimal_arial_36" | "journal_classic";

export type NormalizationMode = "per_curve" | "global" | "none";

export interface WorksheetWriteOptions {
  truncateRows?: boolean;
  longNames?: string[];
  units?: string[];
  comments?: string[];
  designations?: ColumnDesignation[];
}

export interface XmlNodePatch {
  path: string;
  value: string;
}

export interface XmlBatchTarget {
  graphName?: string;
  layerIndex: number;
}

export interface GraphLabelSpec {
  name: string;
  text: string;
  x: number;
  y: number;
  fontName?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  attach?: LabelAttach;
  show?: boolean;
  autoSubscripts?: boolean;
}

export interface StackedCurveSpec {
  yColumn: number;
  label: string;
  color?: string;
}

export interface StackedCardSpec {
  worksheetRange?: string;
  xColumn: number;
  yColumn: number;
  label: string;
  color?: string;
}

export interface ResolvedWorkspacePath {
  readonly relativePath: RelativeWorkspacePath;
  readonly absolutePath: string;
  readonly workspaceRoot: string;
}

export interface OriginBridge {
  request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<T>;
  close(): Promise<void>;
}

export interface ToolResult<T extends object = Record<string, unknown>> extends Record<string, unknown> {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: T;
}
