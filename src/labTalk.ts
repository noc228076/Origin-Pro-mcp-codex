import path from "node:path";
import { AxisName, AxisTickDirection, ExportFormat, GraphTheme, PageType, PlotType } from "./types.js";

export const pageTypeCodes: Record<PageType, number> = {
  matrix: 1,
  worksheet: 2,
  graph: 3,
  layout: 4,
  notes: 5
};

export const plotTypeCodes: Record<PlotType, number> = {
  line: 200,
  scatter: 201,
  line_symbol: 202,
  column: 203
};

export const exportFormats: readonly ExportFormat[] = [
  "png",
  "jpg",
  "tif",
  "pdf",
  "eps",
  "bmp",
  "emf"
];

export const tickDirectionCodes: Record<AxisTickDirection, number> = {
  none: 0,
  in: 1,
  out: 2,
  both: 3
};

const rasterExportFormats = new Set<ExportFormat>(["png", "jpg", "tif", "bmp"]);

/**
 * Splits a LabTalk script on unquoted semicolons while keeping quoted strings intact.
 */
export function splitLabTalkScript(script: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inQuote = false;
  let quoteChar = "";

  for (let i = 0; i < script.length; i++) {
    const ch = script[i];
    if ((ch === '"' || ch === "'") && (i === 0 || script[i - 1] !== "\\")) {
      if (!inQuote) {
        inQuote = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuote = false;
      }
      current += ch;
    } else if (ch === ";" && !inQuote) {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = "";
    } else {
      current += ch;
    }
  }

  const remainder = current.trim();
  if (remainder.length > 0) {
    statements.push(remainder);
  }

  return statements;
}

/**
 * Guards against LabTalk statements known to open blocking modal dialogs in hidden Origin COM,
 * specifically bare `set <dataset>` calls without option switches.
 */
export function validateLabTalkSafety(script: string, allowInteractiveSet = false): void {
  if (allowInteractiveSet) {
    return;
  }

  for (const statement of splitLabTalkScript(script)) {
    if (/^set\s+[^\s;]+$/i.test(statement)) {
      throw new Error(
        `Unsafe LabTalk statement '${statement}': calling 'set <dataset>' without option switches opens a blocking Plot Details modal dialog in Origin COM and hangs the bridge. Pass explicit flags (e.g. '-pfb', '-k') or set allowInteractiveSet=true.`
      );
    }
  }
}

export function buildWorksheetXYRange(
  worksheetRange: string,
  xColumn: number,
  yColumns: number[]
): string {
  const normalizedRange = worksheetRange.trim().replace(/!+$/, "");

  if (normalizedRange.length === 0) {
    throw new Error("worksheetRange must be a non-empty LabTalk worksheet range.");
  }

  const columns = [xColumn, ...yColumns];
  if (columns.some((column) => !Number.isInteger(column) || column < 1)) {
    throw new Error("xColumn and yColumns must use 1-based positive column indexes.");
  }

  return `iy:=${normalizedRange}!(${columns.join(",")})`;
}

export function buildPlotXYScript(
  worksheetRange: string,
  xColumn: number,
  yColumns: number[],
  plotType: PlotType,
  graphName?: string,
  templateName?: string
): string {
  const range = buildWorksheetXYRange(worksheetRange, xColumn, yColumns);
  const output = buildNewGraphTarget(graphName, templateName);
  return `plotxy ${range} plot:=${plotTypeCodes[plotType]}${output};`;
}

export function buildExportGraphScript(
  absolutePath: string,
  format: ExportFormat,
  graphName?: string,
  widthPx?: number
): string {
  const directory = path.dirname(absolutePath);
  const basename = path.basename(absolutePath, path.extname(absolutePath));
  const graphSelector = graphName
    ? ` export:=specified pages:="${escapeLabTalkString(graphName)}"`
    : "";
  const widthOpt =
    widthPx !== undefined && rasterExportFormats.has(format)
      ? ` tr1.Unit:=2 tr1.Width:=${positiveInteger(widthPx, "widthPx")}`
      : "";

  return `expgraph -sw type:=${format} path:="${escapeLabTalkPath(directory)}" filename:="${escapeLabTalkPath(
    basename
  )}"${graphSelector}${widthOpt} overwrite:=replace;`;
}

export interface PlotStyleOptions {
  readonly graphName?: string;
  readonly layerIndex?: number;
  readonly plotIndex: number;
  readonly color?: string;
  readonly lineWidth?: number;
  readonly symbolSize?: number;
  readonly fillColor?: string;
}

export interface AxisStyleOptions {
  readonly graphName?: string;
  readonly layerIndex?: number;
  readonly axis: AxisName;
  readonly title?: string;
  readonly from?: number;
  readonly to?: number;
  readonly majorTicks?: number;
  readonly majorTickIncrement?: number;
  readonly minorTicks?: number;
  readonly fontSize?: number;
  readonly labelFontSize?: number;
  readonly fontName?: string;
  readonly bold?: boolean;
  readonly showLabels?: boolean;
  readonly opposite?: boolean;
  readonly tickDirection?: AxisTickDirection;
  readonly thickness?: number;
}

export interface ComboChartOptions {
  readonly worksheetRange: string;
  readonly xColumn: number;
  readonly columnYColumn: number;
  readonly lineYColumn: number;
  readonly graphName?: string;
  readonly columnColor?: string;
  readonly lineColor?: string;
  readonly xTitle?: string;
  readonly leftYTitle?: string;
  readonly rightYTitle?: string;
}

export const graphThemePalettes: Record<GraphTheme, { column: string; line: string; accent: string }> = {
  journal: { column: "#4E79A7", line: "#E15759", accent: "#111111" },
  nature: { column: "#3C5488", line: "#E64B35", accent: "#222222" },
  science: { column: "#0072B2", line: "#D55E00", accent: "#111111" },
  cell: { column: "#00A087", line: "#E64B35", accent: "#222222" }
};

export function buildSetPlotStyleScript(options: PlotStyleOptions): string {
  const script: string[] = [];
  appendActivateGraph(script, options.graphName);

  const plotIndex = positiveInteger(options.plotIndex, "plotIndex");
  const layerPlot = `layer.plot${plotIndex}`;

  if (options.layerIndex !== undefined) {
    script.push(`page.active=${positiveInteger(options.layerIndex, "layerIndex")};`);
  }
  const effectiveColor = options.color ?? options.fillColor;
  if (effectiveColor) {
    script.push(`${layerPlot}.color=${labTalkColor(effectiveColor)};`);
  }
  if (options.lineWidth !== undefined) {
    script.push(`${layerPlot}.line.width=${positiveNumber(options.lineWidth, "lineWidth")};`);
  }
  if (options.symbolSize !== undefined) {
    script.push(`${layerPlot}.symbol.size=${positiveNumber(options.symbolSize, "symbolSize")};`);
  }

  return script.join("");
}

export function buildSetAxisStyleScript(options: AxisStyleOptions): string {
  const script: string[] = [];
  appendActivateGraph(script, options.graphName);

  if (options.layerIndex !== undefined) {
    script.push(`page.active=${positiveInteger(options.layerIndex, "layerIndex")};`);
  }

  const axisPrefix = axisLabTalkPrefix(options.axis);
  const titleObj = axisTitleObject(options.axis);

  if (options.title !== undefined) {
    const escaped = escapeLabTalkString(options.title);
    const formatted =
      options.bold && !options.title.trimStart().startsWith("\\b(")
        ? `\\b(${escaped})`
        : escaped;
    script.push(`${titleObj}.text$="${formatted}";`);
  }
  if (options.fontName) {
    script.push(`${titleObj}.font=font("${escapeLabTalkString(options.fontName)}");`);
  }
  if (options.fontSize !== undefined) {
    script.push(`${titleObj}.fsize=${positiveNumber(options.fontSize, "fontSize")};`);
  } else if (options.title !== undefined) {
    script.push(`${titleObj}.fsize=22;`);
  }
  if (options.labelFontSize !== undefined) {
    script.push(`${axisPrefix}.label.pt=${positiveNumber(options.labelFontSize, "labelFontSize")};`);
  }
  if (options.from !== undefined) {
    script.push(`${axisPrefix}.from=${finiteNumber(options.from, "from")};`);
  }
  if (options.to !== undefined) {
    script.push(`${axisPrefix}.to=${finiteNumber(options.to, "to")};`);
  }
  const incValue = options.majorTickIncrement ?? options.majorTicks;
  if (incValue !== undefined) {
    script.push(`${axisPrefix}.inc=${positiveNumber(incValue, "majorTickIncrement")};`);
  }
  if (options.minorTicks !== undefined) {
    if (!Number.isInteger(options.minorTicks) || options.minorTicks < 0) {
      throw new Error("minorTicks must be a non-negative integer.");
    }
    script.push(`${axisPrefix}.minorTicks=${options.minorTicks};`);
  }
  if (options.tickDirection !== undefined) {
    script.push(`${axisPrefix}.ticks=${tickDirectionCodes[options.tickDirection]};`);
  }
  if (options.showLabels !== undefined) {
    script.push(`${axisPrefix}.showLabels=${options.showLabels ? 1 : 0};`);
  }
  if (options.opposite !== undefined) {
    script.push(`${axisPrefix}.opposite=${options.opposite ? 1 : 0};`);
  }
  if (options.thickness !== undefined) {
    script.push(`${axisPrefix}.thickness=${positiveNumber(options.thickness, "thickness")};`);
  }

  return script.join("");
}

export function buildApplyGraphThemeScript(graphName: string | undefined, theme: GraphTheme): string {
  const palette = graphThemePalettes[theme];
  const script: string[] = [];
  appendActivateGraph(script, graphName);
  script.push("page -u;");
  script.push("layer -a;");
  script.push("legend -r;");
  script.push("page.active=1;");
  script.push(`layer.plot1.color=${labTalkColor(palette.column)};`);
  script.push("page.active=2;");
  script.push(`layer.plot1.color=${labTalkColor(palette.line)};`);
  script.push("layer.plot1.line.width=2.4;");
  script.push("layer.plot1.symbol.size=7;");
  script.push("page.active=1;");
  script.push("layer.x.label.pt=20;");
  script.push("layer.y.label.pt=20;");
  script.push("xb.fsize=22;");
  script.push("yl.fsize=22;");
  script.push("doc -uw;");
  return script.join("");
}

export function buildCreateComboChartScript(options: ComboChartOptions): string {
  const palette = graphThemePalettes.nature;
  const columnColor = options.columnColor ?? palette.column;
  const lineColor = options.lineColor ?? palette.line;
  const columnScript = buildPlotXYScript(
    options.worksheetRange,
    options.xColumn,
    [options.columnYColumn],
    "column",
    options.graphName,
    "doubleY"
  );
  const lineRange = buildWorksheetXYRange(options.worksheetRange, options.xColumn, [options.lineYColumn]);
  const script: string[] = [
    columnScript,
    `plotxy ${lineRange} plot:=202 ogl:=2;`,
    "page.active=1;",
    `layer.plot1.color=${labTalkColor(columnColor)};`,
    "page.active=2;",
    `layer.plot1.color=${labTalkColor(lineColor)};`,
    "layer.plot1.line.width=2.4;",
    "layer.plot1.symbol.size=7;",
    "layer -a;",
    "legend -r;"
  ];

  if (options.xTitle) {
    script.push("page.active=1;");
    script.push(`xb.text$="${escapeLabTalkString(options.xTitle)}";`);
  }
  if (options.leftYTitle) {
    script.push("page.active=1;");
    script.push(`yl.text$="${escapeLabTalkString(options.leftYTitle)}";`);
  }
  if (options.rightYTitle) {
    script.push("page.active=2;");
    script.push(`yr.text$="${escapeLabTalkString(options.rightYTitle)}";`);
  }
  script.push("page.active=1;");
  script.push("doc -uw;");

  return script.join("");
}

function buildNewGraphTarget(graphName?: string, templateName?: string): string {
  if (!graphName && !templateName) {
    return "";
  }

  const options: string[] = [];
  if (templateName) {
    options.push(`template:=${escapeLabTalkString(templateName)}`);
  }
  if (graphName) {
    options.push(`name:=${escapeLabTalkString(graphName)}`);
  }

  return ` ogl:=[<new ${options.join(" ")}>]`;
}

function escapeLabTalkString(value: string): string {
  return value.replace(/"/g, '\\"');
}

function escapeLabTalkPath(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function appendActivateGraph(script: string[], graphName?: string) {
  if (graphName) {
    script.push(`win -a ${escapeLabTalkIdentifier(graphName)};`);
  }
}

function escapeLabTalkIdentifier(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/g, "");
}

function axisLabTalkPrefix(axis: AxisName): string {
  if (axis === "x") {
    return "layer.x";
  }
  if (axis === "y") {
    return "layer.y";
  }
  return "layer.y2";
}

function axisTitleObject(axis: AxisName): string {
  if (axis === "x") {
    return "xb";
  }
  if (axis === "y") {
    return "yl";
  }
  return "yr";
}

function labTalkColor(color: string): string {
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `color("${trimmed}")`;
  }
  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }
  throw new Error("Color must be a #RRGGBB hex color or an Origin color index.");
}

function positiveNumber(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive finite number.`);
  }
  return value;
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a 1-based positive integer.`);
  }
  return value;
}

function finiteNumber(value: number, name: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number.`);
  }
  return value;
}
