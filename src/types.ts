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
