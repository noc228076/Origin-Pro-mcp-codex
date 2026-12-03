import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildApplyGraphThemeScript,
  buildCreateComboChartScript,
  buildExportGraphScript,
  buildPlotXYScript,
  buildSetAxisStyleScript,
  buildSetPlotStyleScript,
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
  AxisName,
  AxisTickDirection,
  ExportFormat,
  GraphTheme,
  PageType,
  PlotType,
  RelativeWorkspacePath,
  WorksheetData,
  WorksheetWriteOptions,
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

    return getSharedOriginBridge().request<Record<string, unknown>>(
      "formatLayerXml",
      { ...options },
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
  }) {
    this.assertWindows();
    const script = buildSetPlotStyleScript(options);
    const commandResults = await this.executeLabTalkStatements(script);
    const ok =
      commandResults.length === 0 || commandResults.every(({ result }) => result !== false);

    return {
      ok,
      script,
      commandResults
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
    showLabels?: boolean;
    opposite?: boolean;
    tickDirection?: AxisTickDirection;
    thickness?: number;
  }) {
    this.assertWindows();
    const script = buildSetAxisStyleScript(options);
    const commandResults = await this.executeLabTalkStatements(script);
    const ok =
      commandResults.length === 0 || commandResults.every(({ result }) => result !== false);

    return {
      ok,
      script,
      commandResults
    };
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
