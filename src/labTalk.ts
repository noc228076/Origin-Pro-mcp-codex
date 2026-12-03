import path from "node:path";
import {
  AxisName,
  AxisTickDirection,
  ColumnDesignation,
  ExportFormat,
  GraphLabelSpec,
  GraphTheme,
  ImportMode,
  PageType,
  PlotType,
  XmlNodePatch
} from "./types.js";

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

export const xmlTickTypeCodes: Record<AxisTickDirection, string> = {
  in: "1",
  out: "2",
  both: "0",
  none: "3"
};

export const importModeCodes: Record<ImportMode, number> = {
  replace: 0,
  append: 1,
  new_cols: 2,
  new_sheets: 3
};

const designationTypeCodes: Record<ColumnDesignation, number> = {
  Y: 1,
  L: 2,
  E: 3,
  X: 4,
  M: 5,
  Z: 6
};

const labelAttachCodes = {
  page: 1,
  data: 0,
  scale: 2
} as const;

const rasterExportFormats = new Set<ExportFormat>(["png", "jpg", "tif", "bmp"]);

/**
 * Splits a LabTalk script on top-level unquoted semicolons while keeping quoted strings
 * and parenthesized/braced blocks (e.g. `for(int i=0; i<3; i++) { ... }`) intact.
 */
export function splitLabTalkScript(script: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inQuote = false;
  let quoteChar = "";
  let parenDepth = 0;
  let braceDepth = 0;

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
    } else if (!inQuote) {
      if (ch === "(") {
        parenDepth++;
        current += ch;
      } else if (ch === ")") {
        parenDepth = Math.max(0, parenDepth - 1);
        current += ch;
      } else if (ch === "{") {
        braceDepth++;
        current += ch;
      } else if (ch === "}") {
        braceDepth = Math.max(0, braceDepth - 1);
        current += ch;
      } else if (ch === ";" && parenDepth === 0 && braceDepth === 0) {
        const trimmed = current.trim();
        if (trimmed.length > 0) {
          statements.push(trimmed);
        }
        current = "";
      } else {
        current += ch;
      }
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
  const normalizedRange = worksheetRange.trim().replace(/!+$/, "");
  if (normalizedRange.length === 0) {
    throw new Error("worksheetRange must be a non-empty LabTalk worksheet range.");
  }
  if (!Number.isInteger(xColumn) || xColumn < 1 || yColumns.length === 0 || yColumns.some((c) => !Number.isInteger(c) || c < 1)) {
    throw new Error("xColumn and yColumns must use 1-based positive column indexes.");
  }

  const code = plotTypeCodes[plotType];
  const output = buildNewGraphTarget(graphName, templateName);

  if (yColumns.length === 1) {
    return `plotxy iy:=${normalizedRange}!(${xColumn},${yColumns[0]}) plot:=${code}${output};`;
  }

  const isContiguous = yColumns.every((col, idx) => idx === 0 || col === yColumns[idx - 1] + 1);
  if (isContiguous) {
    const startCol = yColumns[0];
    const endCol = yColumns[yColumns.length - 1];
    return `plotxy iy:=${normalizedRange}!(${xColumn},${startCol}:${endCol}) plot:=${code}${output};`;
  }

  const commands = [
    `plotxy iy:=${normalizedRange}!(${xColumn},${yColumns[0]}) plot:=${code}${output};`
  ];
  for (let i = 1; i < yColumns.length; i++) {
    commands.push(`plotxy iy:=${normalizedRange}!(${xColumn},${yColumns[i]}) plot:=${code} ogl:=1;`);
  }
  return commands.join("");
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
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly connectLine?: boolean;
  readonly dropLineVertical?: boolean;
  readonly dropLineColor?: string;
  readonly dropLineWidth?: number;
  readonly autoUngroup?: boolean;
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
  readonly tickLabelFontName?: string;
  readonly tickLabelBold?: boolean;
  readonly titleLinkToVars?: boolean;
  readonly minorTickDirection?: AxisTickDirection;
  readonly preserveBorder?: boolean;
  readonly showLabels?: boolean;
  readonly opposite?: boolean;
  readonly tickDirection?: AxisTickDirection;
  readonly thickness?: number;
}

export interface ImportFileScriptOptions {
  readonly worksheetRange: string;
  readonly filePath: string;
  readonly importMode: ImportMode;
  readonly hasLongNames: boolean;
  readonly renameBook: boolean;
  readonly renameSheet: boolean;
  readonly designations?: ColumnDesignation[];
  readonly longNames?: string[];
  readonly units?: string[];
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
    const richTitle = formatOriginRichText(options.title);
    const escaped = escapeLabTalkString(richTitle);
    const formatted =
      options.bold && !richTitle.trimStart().startsWith("\\b(")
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
    // Preserve frame lines when preserveBorder=true and tickDirection='none' by patching XML instead of ticks=0.
    if (!(options.tickDirection === "none" && options.preserveBorder)) {
      script.push(`${axisPrefix}.ticks=${tickDirectionCodes[options.tickDirection]};`);
    }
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

/**
 * Extracts XML-level plot style patches for options that LabTalk cannot set reliably across DropLines/Offsets.
 */
export function buildPlotStyleXmlPatches(options: PlotStyleOptions): XmlNodePatch[] {
  const plotIndex = positiveInteger(options.plotIndex, "plotIndex");
  const prefix = `Curves/Curve${plotIndex}`;
  const patches: XmlNodePatch[] = [];

  if (options.offsetX !== undefined) {
    patches.push({ path: `${prefix}/Offset/X`, value: String(finiteNumber(options.offsetX, "offsetX")) });
  }
  if (options.offsetY !== undefined) {
    patches.push({ path: `${prefix}/Offset/Y`, value: String(finiteNumber(options.offsetY, "offsetY")) });
  }
  if (options.connectLine !== undefined) {
    patches.push({ path: `${prefix}/Line/Connect`, value: options.connectLine ? "1" : "0" });
  }
  if (options.lineWidth !== undefined && (options.dropLineVertical || options.offsetY !== undefined)) {
    patches.push({ path: `${prefix}/Line/Width`, value: String(positiveNumber(options.lineWidth, "lineWidth")) });
  }
  if (options.dropLineVertical !== undefined) {
    patches.push({ path: `${prefix}/DropLines/Vertical`, value: options.dropLineVertical ? "1" : "0" });
  }
  if (options.dropLineColor !== undefined) {
    patches.push({
      path: `${prefix}/DropLines/VerticalColor`,
      value: String(hexColorToOriginInt(options.dropLineColor))
    });
  }
  if (options.dropLineWidth !== undefined) {
    patches.push({
      path: `${prefix}/DropLines/VerticalWidth`,
      value: String(positiveNumber(options.dropLineWidth, "dropLineWidth"))
    });
  }
  return patches;
}

/**
 * Extracts XML-level axis patches for font face IDs, non-bold ticks, zero minor ticks, and border preservation.
 */
export function buildAxisStyleXmlPatches(options: AxisStyleOptions): XmlNodePatch[] {
  const patches: XmlNodePatch[] = [];
  const isX = options.axis === "x";
  const axisGroup = isX ? "Axes/X" : "Axes/Y";
  const primaryTicks = isX ? "BottomTicks" : options.axis === "y" ? "LeftTicks" : "RightTicks";
  const primaryLabels = isX ? "BottomLabels" : options.axis === "y" ? "LeftLabels" : "RightLabels";
  const primaryTitle = isX ? "BottomTitle" : options.axis === "y" ? "LeftTitle" : "RightTitle";

  if (options.minorTicks !== undefined && isX) {
    patches.push({ path: `${axisGroup}/Scale/MinorTicksCount`, value: String(options.minorTicks) });
  }
  if (options.tickDirection === "none" && options.preserveBorder !== false) {
    patches.push(
      { path: `${axisGroup}/Ticks/${primaryTicks}/Show`, value: "1" },
      { path: `${axisGroup}/Ticks/${primaryTicks}/LineShow`, value: "1" },
      { path: `${axisGroup}/Ticks/${primaryTicks}/Major`, value: "3" },
      { path: `${axisGroup}/Ticks/${primaryTicks}/Minor`, value: "3" }
    );
  } else if (options.tickDirection !== undefined && options.preserveBorder) {
    patches.push(
      { path: `${axisGroup}/Ticks/${primaryTicks}/Show`, value: "1" },
      { path: `${axisGroup}/Ticks/${primaryTicks}/LineShow`, value: "1" },
      { path: `${axisGroup}/Ticks/${primaryTicks}/Major`, value: xmlTickTypeCodes[options.tickDirection] }
    );
  }
  if (options.minorTickDirection !== undefined) {
    patches.push({
      path: `${axisGroup}/Ticks/${primaryTicks}/Minor`,
      value: xmlTickTypeCodes[options.minorTickDirection]
    });
  }
  if (options.thickness !== undefined && options.preserveBorder) {
    patches.push({
      path: `${axisGroup}/Ticks/${primaryTicks}/Width`,
      value: String(positiveNumber(options.thickness, "thickness"))
    });
  }

  if (options.tickLabelFontName !== undefined) {
    const faceId = resolveXmlFontFaceId(options.tickLabelFontName);
    if (faceId !== undefined) {
      patches.push({ path: `${axisGroup}/Labels/${primaryLabels}/Font/Face`, value: String(faceId) });
    }
  }
  if (options.tickLabelBold !== undefined) {
    patches.push({ path: `${axisGroup}/Labels/${primaryLabels}/Font/Bold`, value: options.tickLabelBold ? "1" : "0" });
  }
  if (options.labelFontSize !== undefined && (options.tickLabelFontName !== undefined || options.tickLabelBold !== undefined)) {
    patches.push({
      path: `${axisGroup}/Labels/${primaryLabels}/Font/Size`,
      value: String(positiveNumber(options.labelFontSize, "labelFontSize"))
    });
  }

  if (options.fontName !== undefined && options.titleLinkToVars !== undefined) {
    const faceId = resolveXmlFontFaceId(options.fontName);
    if (faceId !== undefined) {
      patches.push({ path: `${axisGroup}/Titles/${primaryTitle}/Font/Face`, value: String(faceId) });
    }
  }
  if (options.titleLinkToVars !== undefined) {
    patches.push({
      path: `${axisGroup}/Titles/${primaryTitle}/LinkToVars`,
      value: options.titleLinkToVars ? "1" : "0"
    });
  }
  if (options.title !== undefined && options.titleLinkToVars === false) {
    patches.push(
      { path: `${axisGroup}/Titles/${primaryTitle}/Show`, value: "1" },
      { path: `${axisGroup}/Titles/${primaryTitle}/Text`, value: formatOriginRichText(options.title) }
    );
  }
  if (options.fontSize !== undefined && options.titleLinkToVars === false) {
    patches.push({
      path: `${axisGroup}/Titles/${primaryTitle}/Font/Size`,
      value: String(positiveNumber(options.fontSize, "fontSize"))
    });
  }

  return patches;
}

/**
 * Builds a LabTalk impASC file import command without FNameToCol (invalid in Origin 2021).
 */
export function buildImportFileScript(options: ImportFileScriptOptions): {
  bookName: string;
  sheetPart: string;
  script: string;
} {
  const match = /^\[([^\]]+)\]([^!]*)!?$/.exec(options.worksheetRange.trim());
  if (!match) {
    throw new Error(`Expected [Book]Sheet! worksheet range, got: ${options.worksheetRange}`);
  }
  const bookName = match[1].trim();
  const sheetPart = match[2].trim();
  const lines: string[] = [`win -a ${formatLabTalkWindowName(bookName)};`];
  if (sheetPart.length > 0) {
    if (/^\d+$/.test(sheetPart)) {
      lines.push(`page.active=${sheetPart};`);
    } else {
      lines.push(`page.active$="${escapeLabTalkString(sheetPart)}";`);
    }
  }

  const impMode = importModeCodes[options.importMode];
  const fToBk = options.renameBook ? 1 : 0;
  const fToSht = options.renameSheet ? 1 : 0;
  const lNames = options.hasLongNames ? 1 : 0;
  lines.push(
    `impASC fname:="${escapeLabTalkPath(options.filePath)}" options.ImpMode:=${impMode} options.Names.FNameToBk:=${fToBk} options.Names.FNameToSht:=${fToSht} options.Hdr.LNames:=${lNames};`
  );

  if (options.designations) {
    options.designations.forEach((d, idx) => {
      lines.push(`wks.col${idx + 1}.type=${designationTypeCodes[d]};`);
    });
  }
  if (options.longNames) {
    options.longNames.forEach((ln, idx) => {
      lines.push(`col(${idx + 1})[L]$="${escapeLabTalkString(ln)}";`);
    });
  }
  if (options.units) {
    options.units.forEach((u, idx) => {
      lines.push(`col(${idx + 1})[U]$="${escapeLabTalkString(u)}";`);
    });
  }

  return { bookName, sheetPart, script: lines.join("\n") };
}

const UNICODE_SUBSCRIPT_MAP: Record<string, string> = {
  "₀": "0",
  "₁": "1",
  "₂": "2",
  "₃": "3",
  "₄": "4",
  "₅": "5",
  "₆": "6",
  "₇": "7",
  "₈": "8",
  "₉": "9"
};

const UNICODE_SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁺": "+",
  "⁻": "-"
};

function isLikelyChemicalFormulaToken(token: string): boolean {
  if (!token || token.length < 2) {
    return false;
  }
  if (/^(?:PDF|JCPDS|ICDD|COD|AMCSD)#/i.test(token)) {
    return false;
  }
  if (/[=/:\\]/.test(token)) {
    return false;
  }
  if (!/^(?:[A-Z]|\([A-Z])/.test(token) || !/\d/.test(token)) {
    return false;
  }
  if (/[a-z]{2,}/.test(token)) {
    return false;
  }
  if (/^[A-Z]{3,}\d+$/.test(token)) {
    return false;
  }
  if (!/[A-Za-z].*[A-Za-z]/.test(token)) {
    return false;
  }
  return /[A-Za-z\)]\d+(?:\.\d+)?/.test(token);
}

/**
 * Formats Unicode sub/superscripts, TeX `_{}` / `^{}`, and optional stoichiometric chemical formula
 * digits into Origin rich-text escape sequences (`\-(...)` and `\+(...)`).
 */
export function formatOriginRichText(
  raw: string,
  options: { autoChemicalSubscripts?: boolean } = {}
): string {
  const segments = raw.split(/(\\[-+biug]\([^)]*\))/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) {
        return segment;
      }

      let out = segment.replace(/[₀-₉]+/g, (m) => {
        const mapped = Array.from(m)
          .map((ch) => UNICODE_SUBSCRIPT_MAP[ch] ?? ch)
          .join("");
        return `\\-(${mapped})`;
      });
      out = out.replace(/[⁰-⁹⁺⁻]+/g, (m) => {
        const mapped = Array.from(m)
          .map((ch) => UNICODE_SUPERSCRIPT_MAP[ch] ?? ch)
          .join("");
        return `\\+(${mapped})`;
      });

      out = out.replace(/\^\{([^}]+)\}/g, "\\+($1)");
      out = out.replace(/_\{([^}]+)\}/g, "\\-($1)");
      out = out.replace(
        /(?<=[A-Za-z0-9\)])\^([+-]?\d+[+-]?|[+-])(?![A-Za-z0-9])/g,
        "\\+($1)"
      );
      out = out.replace(/(?<=[A-Za-z\)])_(\d+(?:\.\d+)?)(?![A-Za-z0-9])/g, "\\-($1)");

      if (!options.autoChemicalSubscripts) {
        return out;
      }

      const subParts = out.split(/(\\[-+]\([^)]*\))/g);
      return subParts
        .map((part, pIdx) => {
          if (pIdx % 2 === 1) {
            return part;
          }
          return part.replace(/[^\s]+/g, (tok) => {
            if (tok.includes("-")) {
              return tok
                .split("-")
                .map((sub) =>
                  isLikelyChemicalFormulaToken(sub)
                    ? sub.replace(/(?<=[A-Za-z\)])(\d+(?:\.\d+)?)/g, "\\-($1)")
                    : sub
                )
                .join("-");
            }
            if (!isLikelyChemicalFormulaToken(tok)) {
              return tok;
            }
            return tok.replace(/(?<=[A-Za-z\)])(\d+(?:\.\d+)?)/g, "\\-($1)");
          });
        })
        .join("");
    })
    .join("");
}

/**
 * Builds LabTalk label upsert commands that anchor at (0,0) first to dodge the `-y` CLI flag trap,
 * then apply exact center (.x, .y), Arial/font, point size, and Origin RGB integer color.
 */
export function buildUpsertLabelsScript(
  labels: readonly GraphLabelSpec[],
  graphName?: string,
  layerIndex = 1
): string {
  const lines: string[] = [];
  appendActivateGraph(lines, graphName);
  lines.push(`page.active=${positiveInteger(layerIndex, "layerIndex")};`);

  for (const lbl of labels) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(lbl.name)) {
      throw new Error(`Invalid LabTalk label identifier: ${lbl.name}`);
    }
    const richText = formatOriginRichText(lbl.text, {
      autoChemicalSubscripts: lbl.autoSubscripts ?? false
    });
    const textVal = lbl.bold && !richText.trimStart().startsWith("\\b(")
      ? `\\b(${richText})`
      : richText;
    const escapedText = escapeLabTalkString(textVal);
    lines.push(`label -r ${lbl.name};`);
    // Anchor at 0,0 first because Origin treats leading `-` in `label -a x -y` as a flag.
    lines.push(`label -a 0 0 -n ${lbl.name} "${escapedText}";`);
    if (lbl.attach) {
      lines.push(`${lbl.name}.attach=${labelAttachCodes[lbl.attach]};`);
    }
    lines.push(`${lbl.name}.x=${finiteNumber(lbl.x, "x")};`);
    lines.push(`${lbl.name}.y=${finiteNumber(lbl.y, "y")};`);
    if (lbl.fontName) {
      lines.push(`${lbl.name}.font=font("${escapeLabTalkString(lbl.fontName)}");`);
    }
    if (lbl.fontSize !== undefined) {
      lines.push(`${lbl.name}.fsize=${positiveNumber(lbl.fontSize, "fontSize")};`);
    }
    if (lbl.color !== undefined) {
      lines.push(`${lbl.name}.color=${hexColorToOriginInt(lbl.color)};`);
    }
    if (lbl.show !== undefined) {
      lines.push(`${lbl.name}.show=${lbl.show ? 1 : 0};`);
    }
  }
  return lines.join("\n");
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
    options.push(`name:=${formatLabTalkWindowName(graphName)}`);
  }

  return ` ogl:=[<new ${options.join(" ")}>]`;
}

export const ORIGIN_XML_FONT_FACES: Record<string, number> = {
  arial: 1827217952,
  "times new roman": 1852392883
};

export function resolveXmlFontFaceId(fontName: string): number | undefined {
  return ORIGIN_XML_FONT_FACES[fontName.trim().toLowerCase()];
}

export function hexColorToOriginInt(color: string): number {
  const trimmed = color.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const match = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (!match) {
    throw new Error("Color must be a #RRGGBB hex color or an Origin color integer.");
  }
  const hex = match[1];
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return 0x01000000 + r + (g << 8) + (b << 16);
}

export function formatLabTalkWindowName(value: string): string {
  const trimmed = value.trim();
  if (/^[A-Za-z0-9_]+$/.test(trimmed)) {
    return trimmed;
  }
  return `"${escapeLabTalkString(trimmed)}"`;
}

function escapeLabTalkString(value: string): string {
  return value.replace(/"/g, '\\"');
}

function escapeLabTalkPath(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function appendActivateGraph(script: string[], graphName?: string) {
  if (graphName) {
    script.push(`win -a ${formatLabTalkWindowName(graphName)};`);
  }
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

export function labTalkColor(color: string): string {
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
