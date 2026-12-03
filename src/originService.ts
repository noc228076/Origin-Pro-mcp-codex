import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildApplyGraphThemeScript,
  buildAxisStyleXmlPatches,
  buildCreateComboChartScript,
  buildExportGraphScript,
  buildImportFileScript,
  buildPlotStyleXmlPatches,
  buildPlotXYScript,
  buildSetAxisStyleScript,
  buildSetPlotStyleScript,
  buildUpsertLabelsScript,
  formatLabTalkWindowName,
  pageTypeCodes,
  splitLabTalkScript,
  validateLabTalkSafety
} from "./labTalk.js";
import {
  getExistingOriginBridge,
  getSharedOriginBridge,
  resetSharedOriginBridge
} from "./powerShellBridge.js";
import {
  CreateStackedPlotOptions,
  executeCreateStackedPlot
} from "./stackedPlot.js";
import {
  AxisName,
  AxisTickDirection,
  ColumnDesignation,
  ExportFormat,
  GraphLabelSpec,
  GraphTheme,
  ImportMode,
  LabelAction,
  PageType,
  PlotType,
  RelativeWorkspacePath,
  WorksheetData,
  WorksheetWriteOptions,
  XmlBatchTarget,
  XmlNodePatch
} from "./types.js";
import { getWorkspaceRoot, resolveWorkspacePath } from "./workspacePaths.js";
import { validateWorksheetData } from "./worksheet.js";

export { splitLabTalkScript } from "./labTalk.js";

export type VisibleState = "show" | "hide" | "front" | "maximize" | "minimize";

const visibleModes: Record<VisibleState, number> = {
  hide: 0,
  show: 1,
  minimize: 2,
  maximize: 3,
  front: 100
};

export interface ExecuteLabTalkOptions {
  context?: string;
  perStatement?: boolean;
  stopOnError?: boolean;
  returnVars?: string[];
  returnStrs?: string[];
  timeoutMs?: number;
  allowInteractiveSet?: boolean;
}

export interface FormatLayerXmlOptions {
  graphName?: string;
  layerIndex: number;
  action: "get" | "patch";
  sectionFilter?: string[];
  keepSections?: string[];
  patches?: XmlNodePatch[];
  autoUngroup?: boolean;
  batchTargets?: XmlBatchTarget[];
}

export interface ImportFileOptions {
  worksheetRange: string;
  filePath: RelativeWorkspacePath;
  importMode?: ImportMode;
  hasLongNames?: boolean;
  renameBook?: boolean;
  renameSheet?: boolean;
  designations?: ColumnDesignation[];
  longNames?: string[];
  units?: string[];
}

export interface ManageLabelsOptions {
  graphName?: string;
  layerIndex?: number;
  action: LabelAction;
  labels?: GraphLabelSpec[];
  names?: string[];
  prefix?: string;
}

export class OriginService {
  private readonly tempCopyPaths = new Set<string>();

  async status() {
    const bridge = getExistingOriginBridge();
    const workspaceRoot = getWorkspaceRoot();

    if (!bridge?.isRunning()) {
      return {
        bridgeRunning: false,
        connected: false,
        trackedOriginPid: bridge?.getTrackedOriginPid() ?? 0,
        workspace: this.workspaceInfo(workspaceRoot)
      };
    }

    const remoteStatus = await bridge.request<Record<string, unknown>>("status");
    return {
      bridgeRunning: true,
      workspace: this.workspaceInfo(workspaceRoot),
      ...remoteStatus
    };
  }

  async connect(visibleState?: VisibleState) {
    this.assertWindows();
    const bridge = getSharedOriginBridge();
    const workspaceRoot = getWorkspaceRoot();
    const result = await bridge.request<Record<string, unknown>>("connect");

    if (visibleState) {
      await this.setVisible(visibleState);
    }

    return {
      bridgeRunning: true,
      workspace: this.workspaceInfo(workspaceRoot),
      ...result
    };
  }

  async setVisible(state: VisibleState) {
    this.assertWindows();
    const bridge = getSharedOriginBridge();
    return bridge.request<Record<string, unknown>>("setVisible", {
      visibleMode: visibleModes[state],
      state
    });
  }

  async newProject() {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("newProject");
  }

  async loadProject(relativePath: RelativeWorkspacePath, readOnlyCopy = false) {
    this.assertWindows();
    const resolved = resolveWorkspacePath(relativePath, undefined, { allowAbsolute: true });
    if (!fs.existsSync(resolved.absolutePath)) {
      throw new Error(`Project file does not exist: ${resolved.absolutePath}`);
    }

    let loadTarget = resolved.absolutePath;
    if (readOnlyCopy) {
      this.cleanupTempCopies();
      const copyDir = path.join(os.tmpdir(), "originpro-mcp-readonly");
      fs.mkdirSync(copyDir, { recursive: true });
      const parsed = path.parse(resolved.absolutePath);
      const copyPath = path.join(copyDir, `${parsed.name}-${Date.now()}${parsed.ext}`);
      fs.copyFileSync(resolved.absolutePath, copyPath);
      this.tempCopyPaths.add(copyPath);
      loadTarget = copyPath;
    }

    const result = await getSharedOriginBridge().request<Record<string, unknown>>(
      "loadProject",
      {
        ...resolved,
        absolutePath: loadTarget,
        sourcePath: resolved.absolutePath,
        readOnlyCopy
      },
      60000
    );

    return {
      ...result,
      readOnlyCopy,
      ...(readOnlyCopy ? { workingCopyPath: loadTarget } : {})
    };
  }

  async saveProject(relativePath: RelativeWorkspacePath, timeoutMs?: number) {
    this.assertWindows();
    const resolved = resolveWorkspacePath(relativePath, undefined, { allowAbsolute: true });
    fs.mkdirSync(path.dirname(resolved.absolutePath), { recursive: true });
    return getSharedOriginBridge().request<Record<string, unknown>>(
      "saveProject",
      { ...resolved },
      timeoutMs ?? 60000
    );
  }

  async executeLabTalk(script: string, options: ExecuteLabTalkOptions = {}) {
    this.assertWindows();
    validateLabTalkSafety(script, options.allowInteractiveSet);

    if (options.perStatement) {
      const statements = splitLabTalkScript(script);
      return getSharedOriginBridge().request<Record<string, unknown>>(
        "executeBatch",
        {
          statements,
          stopOnError: options.stopOnError ?? true,
          returnVars: options.returnVars,
          returnStrs: options.returnStrs
        },
        options.timeoutMs
      );
    }

    return getSharedOriginBridge().request<Record<string, unknown>>(
      "execute",
      {
        script,
        context: options.context,
        returnVars: options.returnVars,
        returnStrs: options.returnStrs
      },
      options.timeoutMs
    );
  }

  async run() {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("run");
  }

  async exit() {
    const bridge = getExistingOriginBridge();
    if (bridge?.isRunning()) {
      try {
        await bridge.request("exit");
      } catch {
        // Proceed to forced bridge + Origin PID cleanup
      }
    }
    await resetSharedOriginBridge(true);
    this.cleanupTempCopies();
    return {
      bridgeRunning: false,
      connected: false,
      trackedOriginPid: 0
    };
  }

  async createPage(pageType: PageType, name?: string, template?: string) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("createPage", {
      pageType,
      pageCode: pageTypeCodes[pageType],
      name,
      template
    });
  }

  async listPages() {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("listPages");
  }

  async inspectGraph(graphName?: string) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("inspectGraph", { graphName });
  }

  async formatLayerXml(options: FormatLayerXmlOptions) {
    this.assertWindows();
    if (!Number.isInteger(options.layerIndex) || options.layerIndex < 1) {
      throw new Error("layerIndex must be a 1-based positive integer.");
    }
    if (options.action === "patch" && (!options.patches || options.patches.length === 0)) {
      throw new Error("patches must contain at least one { path, value } entry when action='patch'.");
    }

    const bridge = getSharedOriginBridge();
    if (options.batchTargets && options.batchTargets.length > 0) {
      const results: Array<Record<string, unknown>> = [];
      for (const target of options.batchTargets) {
        if (!Number.isInteger(target.layerIndex) || target.layerIndex < 1) {
          throw new Error("Each batchTarget.layerIndex must be a 1-based positive integer.");
        }
        const res = await bridge.request<Record<string, unknown>>(
          "formatLayerXml",
          {
            graphName: target.graphName ?? options.graphName,
            layerIndex: target.layerIndex,
            action: options.action,
            sectionFilter: options.sectionFilter,
            keepSections: options.keepSections,
            patches: options.patches,
            autoUngroup: options.autoUngroup ?? false
          },
          60000
        );
        results.push(res);
      }
      return {
        ok: results.every((r) => Boolean(r.ok)),
        action: options.action,
        batchCount: results.length,
        results
      };
    }

    return bridge.request<Record<string, unknown>>(
      "formatLayerXml",
      {
        graphName: options.graphName,
        layerIndex: options.layerIndex,
        action: options.action,
        sectionFilter: options.sectionFilter,
        keepSections: options.keepSections,
        patches: options.patches,
        autoUngroup: options.autoUngroup ?? false
      },
      60000
    );
  }

  async putWorksheet(
    worksheetRange: string,
    data: WorksheetData,
    rowOffset = 0,
    columnOffset = 0,
    options: WorksheetWriteOptions = {}
  ) {
    this.assertWindows();
    const validated = validateWorksheetData(data);
    return getSharedOriginBridge().request<Record<string, unknown>>("putWorksheet", {
      worksheetRange,
      data: validated,
      rowOffset,
      columnOffset,
      truncateRows: options.truncateRows ?? false,
      longNames: options.longNames,
      units: options.units,
      comments: options.comments,
      designations: options.designations
    });
  }

  async getWorksheet(
    worksheetRange: string,
    rowOffset = 0,
    columnOffset = 0,
    rowCount?: number,
    columnCount?: number
  ) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("getWorksheet", {
      worksheetRange,
      rowOffset,
      columnOffset,
      rowCount,
      columnCount
    });
  }

  async importFile(options: ImportFileOptions) {
    this.assertWindows();
    const resolved = resolveWorkspacePath(options.filePath, undefined, { allowAbsolute: true });
    if (!fs.existsSync(resolved.absolutePath)) {
      throw new Error(`Input file not found: ${resolved.relativePath}`);
    }

    const built = buildImportFileScript({
      worksheetRange: options.worksheetRange,
      filePath: resolved.absolutePath,
      importMode: options.importMode ?? "replace",
      hasLongNames: options.hasLongNames ?? true,
      renameBook: options.renameBook ?? false,
      renameSheet: options.renameSheet ?? false,
      designations: options.designations,
      longNames: options.longNames,
      units: options.units
    });
    const commandResults = await this.executeLabTalkStatements(built.script);
    const allOk = commandResults.every(({ result }) => result !== false);

    const sheetSelect = built.sheetPart
      ? /^\d+$/.test(built.sheetPart)
        ? `page.active=${built.sheetPart};`
        : `page.active$="${built.sheetPart.replace(/"/g, '\\"')}";`
      : "";
    const dimRes = await this.executeLabTalk(
      `win -a ${formatLabTalkWindowName(built.bookName)}; ${sheetSelect} __mcp_ir=wks.nRows; __mcp_ic=wks.nCols;`,
      {
        returnVars: ["__mcp_ir", "__mcp_ic"]
      }
    );

    const vars = (dimRes.vars ?? {}) as Record<string, unknown>;
    return {
      ok: allOk,
      worksheetRange: options.worksheetRange,
      filePath: resolved.relativePath,
      rows: typeof vars.__mcp_ir === "number" ? vars.__mcp_ir : null,
      cols: typeof vars.__mcp_ic === "number" ? vars.__mcp_ic : null,
      script: built.script,
      commandResults
    };
  }

  async getLtVar(name: string) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("getLtVar", { name });
  }

  async setLtVar(name: string, value: number) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("setLtVar", { name, value });
  }

  async getLtStr(name: string) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("getLtStr", { name });
  }

  async setLtStr(name: string, value: string) {
    this.assertWindows();
    return getSharedOriginBridge().request<Record<string, unknown>>("setLtStr", { name, value });
  }

  async plotXY(
    worksheetRange: string,
    xColumn: number,
    yColumns: number[],
    plotType: PlotType,
    graphName?: string,
    templateName?: string
  ) {
    this.assertWindows();
    const script = buildPlotXYScript(
      worksheetRange,
      xColumn,
      yColumns,
      plotType,
      graphName,
      templateName
    );

    const result = await getSharedOriginBridge().request<Record<string, unknown>>("execute", {
      script
    });

    return {
      script,
      ...result
    };
  }

  async exportGraph(
    relativePath: RelativeWorkspacePath,
    format: ExportFormat,
    graphName?: string,
    widthPx?: number,
    timeoutMs?: number
  ) {
    this.assertWindows();
    const resolved = resolveWorkspacePath(relativePath, undefined, { allowAbsolute: true });
    fs.mkdirSync(path.dirname(resolved.absolutePath), { recursive: true });

    const script = buildExportGraphScript(resolved.absolutePath, format, graphName, widthPx);
    const result = await getSharedOriginBridge().request<Record<string, unknown>>(
      "exportGraph",
      {
        absolutePath: resolved.absolutePath,
        relativePath: resolved.relativePath,
        format,
        graphName,
        widthPx
      },
      timeoutMs ?? 60000
    );
    const exists = fs.existsSync(resolved.absolutePath);
    const sizeBytes = exists ? fs.statSync(resolved.absolutePath).size : 0;
    const ok = exists && sizeBytes > 0 && result.result !== false;

    return {
      ...result,
      ok,
      exists,
      sizeBytes,
      relativePath: resolved.relativePath,
      format,
      script
    };
  }

  async setPlotStyle(options: {
    graphName?: string;
    layerIndex?: number;
    plotIndex: number;
    color?: string;
    lineWidth?: number;
    symbolSize?: number;
    fillColor?: string;
    offsetX?: number;
    offsetY?: number;
    connectLine?: boolean;
    dropLineVertical?: boolean;
    dropLineColor?: string;
    dropLineWidth?: number;
    autoUngroup?: boolean;
  }) {
    this.assertWindows();
    const script = buildSetPlotStyleScript(options);
    const commandResults = script.length > 0 ? await this.executeLabTalkStatements(script) : [];
    const labTalkOk =
      commandResults.length === 0 || commandResults.every(({ result }) => result !== false);

    const xmlPatches = buildPlotStyleXmlPatches(options);
    const xmlResult =
      xmlPatches.length > 0
        ? await this.formatLayerXml({
            graphName: options.graphName,
            layerIndex: options.layerIndex ?? 1,
            action: "patch",
            patches: xmlPatches,
            autoUngroup: options.autoUngroup ?? true
          })
        : undefined;

    return {
      ok: labTalkOk && (!xmlResult || Boolean(xmlResult.ok)),
      script,
      commandResults,
      xmlResult
    };
  }

  async setAxisStyle(options: {
    graphName?: string;
    layerIndex?: number;
    axis: AxisName;
    title?: string;
    from?: number;
    to?: number;
    majorTicks?: number;
    majorTickIncrement?: number;
    minorTicks?: number;
    fontSize?: number;
    labelFontSize?: number;
    fontName?: string;
    bold?: boolean;
    tickLabelFontName?: string;
    tickLabelBold?: boolean;
    titleLinkToVars?: boolean;
    minorTickDirection?: AxisTickDirection;
    preserveBorder?: boolean;
    showLabels?: boolean;
    opposite?: boolean;
    tickDirection?: AxisTickDirection;
    thickness?: number;
  }) {
    this.assertWindows();
    const script = buildSetAxisStyleScript(options);
    const commandResults = script.length > 0 ? await this.executeLabTalkStatements(script) : [];
    const labTalkOk =
      commandResults.length === 0 || commandResults.every(({ result }) => result !== false);

    const xmlPatches = buildAxisStyleXmlPatches(options);
    const xmlResult =
      xmlPatches.length > 0
        ? await this.formatLayerXml({
            graphName: options.graphName,
            layerIndex: options.layerIndex ?? 1,
            action: "patch",
            patches: xmlPatches
          })
        : undefined;

    return {
      ok: labTalkOk && (!xmlResult || Boolean(xmlResult.ok)),
      script,
      commandResults,
      xmlResult
    };
  }

  async manageLabels(options: ManageLabelsOptions) {
    this.assertWindows();
    const layerIndex = options.layerIndex ?? 1;

    if (options.action === "upsert") {
      if (!options.labels || options.labels.length === 0) {
        throw new Error("labels must contain at least one label when action='upsert'.");
      }
      const script = buildUpsertLabelsScript(options.labels, options.graphName, layerIndex);
      const commandResults = await this.executeLabTalkStatements(`${script}\ndoc -uw;`);
      const listRes = await getSharedOriginBridge().request<Record<string, unknown>>(
        "manageLabels",
        {
          graphName: options.graphName,
          layerIndex,
          action: "list"
        }
      );
      return {
        ...listRes,
        action: "upsert",
        ok:
          commandResults.every(({ result }) => result !== false) && Boolean(listRes.ok ?? true),
        script,
        commandResults
      };
    }

    if (options.action === "delete" && (!options.names || options.names.length === 0)) {
      throw new Error("names must contain at least one label name when action='delete'.");
    }
    if (options.action === "clear_prefix" && (!options.prefix || options.prefix.trim().length === 0)) {
      throw new Error("prefix must be a non-empty string when action='clear_prefix'.");
    }

    return getSharedOriginBridge().request<Record<string, unknown>>("manageLabels", {
      graphName: options.graphName,
      layerIndex,
      action: options.action,
      names: options.names,
      prefix: options.prefix
    });
  }

  async createStackedPlot(options: CreateStackedPlotOptions) {
    this.assertWindows();
    return executeCreateStackedPlot(this, options);
  }

  async applyGraphTheme(graphName: string | undefined, theme: GraphTheme) {
    this.assertWindows();
    const script = buildApplyGraphThemeScript(graphName, theme);
    const commandResults = await this.executeLabTalkStatements(script);
    const ok =
      commandResults.length === 0 || commandResults.every(({ result }) => result !== false);

    return {
      ok,
      script,
      theme,
      commandResults
    };
  }

  async createComboChart(options: {
    worksheetRange: string;
    xColumn: number;
    columnYColumn: number;
    lineYColumn: number;
    graphName?: string;
    columnColor?: string;
    lineColor?: string;
    xTitle?: string;
    leftYTitle?: string;
    rightYTitle?: string;
  }) {
    this.assertWindows();
    const script = buildCreateComboChartScript(options);
    const commandResults = await this.executeLabTalkStatements(script);
    const plotResults = commandResults.filter(({ statement }) => statement.startsWith("plotxy "));
    const plotOk = plotResults.length > 0 && plotResults.every(({ result }) => result !== false);
    const allOk = commandResults.every(({ result }) => result !== false);
    const styleApplied = commandResults.some(({ statement }) =>
      statement.startsWith("set ") || statement.startsWith("layer.plot1.")
    );

    return {
      ok: plotOk && allOk,
      plotOk,
      styleApplied,
      script,
      commandResults
    };
  }

  async createPublicationFigure(options: {
    data: WorksheetData;
    worksheetName?: string;
    graphName?: string;
    xColumn: number;
    columnYColumn: number;
    lineYColumn: number;
    theme: GraphTheme;
    titles: {
      x?: string;
      leftY?: string;
      rightY?: string;
    };
    exportPath?: RelativeWorkspacePath;
    exportFormat: ExportFormat;
    widthPx?: number;
  }) {
    this.assertWindows();
    const worksheetName = options.worksheetName ?? "publication_data";
    const graphName = options.graphName ?? "publication_figure";
    const page = await this.createPage("worksheet", worksheetName, "Origin");
    const worksheetRange = `[${page.result}]1!`;
    const write = await this.putWorksheet(worksheetRange, options.data);
    const combo = await this.createComboChart({
      worksheetRange,
      xColumn: options.xColumn,
      columnYColumn: options.columnYColumn,
      lineYColumn: options.lineYColumn,
      graphName,
      xTitle: options.titles.x,
      leftYTitle: options.titles.leftY,
      rightYTitle: options.titles.rightY
    });
    const theme = await this.applyGraphTheme(graphName, options.theme);
    const exportResult = options.exportPath
      ? await this.exportGraph(
          options.exportPath,
          options.exportFormat,
          graphName,
          options.widthPx
        )
      : undefined;

    return {
      ok: Boolean(combo.ok) && Boolean(theme.ok) && (!exportResult || Boolean(exportResult.ok)),
      worksheetName,
      worksheetRange,
      graphName,
      write,
      combo,
      theme,
      export: exportResult
    };
  }

  private async executeLabTalkStatements(script: string) {
    const bridge = getSharedOriginBridge();
    const statements = splitLabTalkScript(script);

    if (statements.length === 0) {
      return [];
    }

    try {
      const response = await bridge.request<{
        ok?: boolean;
        results?: Array<{ statement: string; ok?: boolean; result: unknown }>;
        result?: unknown;
      }>("executeBatch", { statements });

      if (Array.isArray(response?.results)) {
        return response.results;
      }
      return statements.map((statement) => ({
        statement,
        result: response?.result ?? true
      }));
    } catch {
      const results: Array<{ statement: string; result: unknown }> = [];
      for (const statement of statements) {
        const response = await bridge.request<Record<string, unknown>>("execute", {
          script: `${statement};`
        });
        results.push({ statement, result: response.result });
      }
      return results;
    }
  }

  private cleanupTempCopies(): void {
    for (const copyPath of this.tempCopyPaths) {
      try {
        fs.rmSync(copyPath, { force: true });
      } catch {}
    }
    this.tempCopyPaths.clear();
  }

  private assertWindows() {
    if (process.platform !== "win32") {
      throw new Error("OriginPro MCP requires Windows because OriginPro COM automation is Windows-only.");
    }
  }

  private workspaceInfo(workspaceRoot: string) {
    return {
      source: process.env.ORIGIN_MCP_WORKDIR ? "ORIGIN_MCP_WORKDIR" : "cwd",
      rootName: path.basename(workspaceRoot),
      absolutePathHidden: true
    };
  }
}
