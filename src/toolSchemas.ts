import { z } from "zod/v4";
import { exportFormats } from "./labTalk.js";

export const pageTypeSchema = z.enum(["worksheet", "matrix", "graph", "layout", "notes"]);
export const plotTypeSchema = z.enum(["line", "scatter", "line_symbol", "column"]);
export const exportFormatSchema = z.enum(exportFormats);
export const visibleStateSchema = z.enum(["show", "hide", "front", "maximize", "minimize"]);
export const axisNameSchema = z.enum(["x", "y", "y2"]);
export const axisTickDirectionSchema = z.enum(["in", "out", "both", "none"]);
export const columnDesignationSchema = z.enum(["X", "Y", "Z", "E", "L", "M"]);
export const graphThemeSchema = z.enum(["journal", "nature", "science", "cell"]);
export const importModeSchema = z.enum(["replace", "append", "new_cols", "new_sheets"]);
export const labelActionSchema = z.enum(["list", "upsert", "delete", "clear_prefix"]);
export const labelAttachSchema = z.enum(["data", "page", "scale"]);
export const stackedPresetSchema = z.enum(["minimal_arial_36", "journal_classic"]);
export const normalizationModeSchema = z.enum(["per_curve", "global", "none"]);

export const colorSchema = z
  .string()
  .trim()
  .regex(/^(#[0-9a-fA-F]{6}|\d+)$/, "Use #RRGGBB or an Origin color index.");

export const relativePathSchema = z
  .string()
  .trim()
  .min(1)
  .describe("Workspace-relative or absolute file path.");

export const worksheetCellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const worksheetDataSchema = z.array(z.array(worksheetCellSchema));

export const xmlNodePatchSchema = z.object({
  path: z.string().trim().min(1),
  value: z.string()
});

export const xmlBatchTargetSchema = z.object({
  graphName: z.string().trim().min(1).optional(),
  layerIndex: z.number().int().min(1)
});

export const graphLabelSpecSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Label name must be a valid LabTalk identifier."),
  text: z.string(),
  x: z.number().finite(),
  y: z.number().finite(),
  fontName: z.string().trim().min(1).optional(),
  fontSize: z.number().positive().optional(),
  color: colorSchema.optional(),
  bold: z.boolean().optional(),
  attach: labelAttachSchema.optional(),
  show: z.boolean().optional(),
  autoSubscripts: z.boolean().optional()
});

export const stackedCurveSpecSchema = z.object({
  yColumn: z.number().int().min(1),
  label: z.string().trim().min(1),
  color: colorSchema.optional()
});

export const stackedCardSpecSchema = z.object({
  worksheetRange: z.string().trim().min(1).optional(),
  xColumn: z.number().int().min(1),
  yColumn: z.number().int().min(1),
  label: z.string().trim().min(1),
  color: colorSchema.optional()
});

export const toolInputSchemas = {
  origin_status: z.object({}),
  origin_connect: z.object({
    visibleState: visibleStateSchema.optional()
  }),
  origin_set_visible: z.object({
    state: visibleStateSchema
  }),
  origin_new_project: z.object({}),
  origin_load_project: z.object({
    relativePath: relativePathSchema,
    readOnlyCopy: z
      .boolean()
      .optional()
      .describe("When true, loads an isolated temp copy so templates are never accidentally modified.")
  }),
  origin_save_project: z.object({
    relativePath: relativePathSchema,
    timeoutMs: z.number().int().min(1000).max(300000).optional()
  }),
  origin_run: z.object({}),
  origin_exit: z.object({}),
  origin_create_page: z.object({
    pageType: pageTypeSchema,
    name: z.string().trim().min(1).optional(),
    template: z.string().trim().min(1).optional()
  }),
  origin_list_pages: z.object({}),
  origin_inspect_graph: z.object({
    graphName: z.string().trim().min(1).optional()
  }),
  origin_format_layer_xml: z.object({
    graphName: z.string().trim().min(1).optional(),
    layerIndex: z.number().int().min(1).default(1),
    action: z.enum(["get", "patch"]),
    sectionFilter: z.array(z.string().trim().min(1)).optional(),
    keepSections: z.array(z.string().trim().min(1)).optional(),
    patches: z.array(xmlNodePatchSchema).optional(),
    autoUngroup: z
      .boolean()
      .optional()
      .describe("Automatically run 'layer -gu;' if Curves/* patch hits grouped plots."),
    batchTargets: z
      .array(xmlBatchTargetSchema)
      .min(1)
      .optional()
      .describe("Optional multi-graph/layer batch targets for action='patch'.")
  }),
  origin_put_worksheet: z.object({
    worksheetRange: z.string().trim().min(1),
    data: worksheetDataSchema,
    rowOffset: z.number().int().min(0).default(0),
    columnOffset: z.number().int().min(0).default(0),
    truncateRows: z.boolean().optional(),
    longNames: z.array(z.string()).optional(),
    units: z.array(z.string()).optional(),
    comments: z.array(z.string()).optional(),
    designations: z.array(columnDesignationSchema).optional()
  }),
  origin_get_worksheet: z.object({
    worksheetRange: z.string().trim().min(1),
    rowOffset: z.number().int().min(0).default(0),
    columnOffset: z.number().int().min(0).default(0),
    rowCount: z.number().int().positive().optional(),
    columnCount: z.number().int().positive().optional()
  }),
  origin_import_file: z.object({
    worksheetRange: z.string().trim().min(1),
    filePath: relativePathSchema,
    importMode: importModeSchema.default("replace"),
    hasLongNames: z.boolean().default(true),
    renameBook: z.boolean().default(false),
    renameSheet: z.boolean().default(false),
    designations: z.array(columnDesignationSchema).optional(),
    longNames: z.array(z.string()).optional(),
    units: z.array(z.string()).optional()
  }),
  origin_execute_labtalk: z.object({
    script: z.string().trim().min(1),
    context: z.string().trim().min(1).optional(),
    perStatement: z.boolean().optional(),
    stopOnError: z.boolean().optional(),
    returnVars: z.array(z.string().trim().min(1)).optional(),
    returnStrs: z.array(z.string().trim().min(1)).optional(),
    timeoutMs: z.number().int().min(1000).max(300000).optional(),
    allowInteractiveSet: z.boolean().optional()
  }),
  origin_get_ltvar: z.object({
    name: z.string().trim().min(1)
  }),
  origin_set_ltvar: z.object({
    name: z.string().trim().min(1),
    value: z.number()
  }),
  origin_get_ltstr: z.object({
    name: z.string().trim().min(1)
  }),
  origin_set_ltstr: z.object({
    name: z.string().trim().min(1),
    value: z.string()
  }),
  origin_plot_xy: z.object({
    worksheetRange: z.string().trim().min(1),
    xColumn: z.number().int().min(1),
    yColumns: z.array(z.number().int().min(1)).min(1),
    plotType: plotTypeSchema,
    graphName: z.string().trim().min(1).optional(),
    templateName: z.string().trim().min(1).optional()
  }),
  origin_set_plot_style: z.object({
    graphName: z.string().trim().min(1).optional(),
    layerIndex: z.number().int().min(1).optional(),
    plotIndex: z.number().int().min(1),
    color: colorSchema.optional(),
    lineWidth: z.number().positive().optional(),
    symbolSize: z.number().positive().optional(),
    fillColor: colorSchema.optional(),
    offsetX: z.number().finite().optional(),
    offsetY: z.number().finite().optional(),
    connectLine: z.boolean().optional(),
    dropLineVertical: z.boolean().optional(),
    dropLineColor: colorSchema.optional(),
    dropLineWidth: z.number().positive().optional(),
    autoUngroup: z.boolean().optional()
  }),
  origin_set_axis_style: z.object({
    graphName: z.string().trim().min(1).optional(),
    layerIndex: z.number().int().min(1).optional(),
    axis: axisNameSchema,
    title: z.string().trim().min(1).optional(),
    from: z.number().optional(),
    to: z.number().optional(),
    majorTicks: z.number().positive().optional(),
    majorTickIncrement: z.number().positive().optional(),
    minorTicks: z.number().int().min(0).optional(),
    fontSize: z.number().positive().optional(),
    labelFontSize: z.number().positive().optional(),
    fontName: z.string().trim().min(1).optional(),
    bold: z.boolean().optional(),
    tickLabelFontName: z.string().trim().min(1).optional(),
    tickLabelBold: z.boolean().optional(),
    titleLinkToVars: z.boolean().optional(),
    minorTickDirection: axisTickDirectionSchema.optional(),
    preserveBorder: z.boolean().optional(),
    showLabels: z.boolean().optional(),
    opposite: z.boolean().optional(),
    tickDirection: axisTickDirectionSchema.optional(),
    thickness: z.number().positive().optional()
  }),
  origin_manage_labels: z.object({
    graphName: z.string().trim().min(1).optional(),
    layerIndex: z.number().int().min(1).default(1),
    action: labelActionSchema,
    labels: z.array(graphLabelSpecSchema).optional(),
    names: z.array(z.string().trim().min(1)).optional(),
    prefix: z.string().trim().min(1).optional()
  }),
  origin_apply_graph_theme: z.object({
    graphName: z.string().trim().min(1).optional(),
    theme: graphThemeSchema.default("nature")
  }),
  origin_create_combo_chart: z.object({
    worksheetRange: z.string().trim().min(1),
    xColumn: z.number().int().min(1),
    columnYColumn: z.number().int().min(1),
    lineYColumn: z.number().int().min(1),
    graphName: z.string().trim().min(1).optional(),
    columnColor: colorSchema.optional(),
    lineColor: colorSchema.optional(),
    xTitle: z.string().trim().min(1).optional(),
    leftYTitle: z.string().trim().min(1).optional(),
    rightYTitle: z.string().trim().min(1).optional()
  }),
  origin_export_graph: z.object({
    relativePath: relativePathSchema,
    format: exportFormatSchema,
    graphName: z.string().trim().min(1).optional(),
    widthPx: z.number().int().positive().max(20000).optional(),
    timeoutMs: z.number().int().min(1000).max(300000).optional()
  }),
  origin_create_publication_figure: z.object({
    data: worksheetDataSchema,
    worksheetName: z.string().trim().min(1).optional(),
    graphName: z.string().trim().min(1).optional(),
    xColumn: z.number().int().min(1),
    columnYColumn: z.number().int().min(1),
    lineYColumn: z.number().int().min(1),
    theme: graphThemeSchema.default("nature"),
    titles: z
      .object({
        x: z.string().trim().min(1).optional(),
        leftY: z.string().trim().min(1).optional(),
        rightY: z.string().trim().min(1).optional()
      })
      .default({}),
    exportPath: relativePathSchema.optional(),
    exportFormat: exportFormatSchema.default("png"),
    widthPx: z.number().int().positive().max(20000).optional()
  }),
  origin_create_stacked_plot: z.object({
    worksheetRange: z.string().trim().min(1).optional(),
    data: worksheetDataSchema.optional(),
    worksheetName: z.string().trim().min(1).optional(),
    xColumn: z.number().int().min(1).default(1),
    curves: z.array(stackedCurveSpecSchema).min(1).max(8),
    cards: z.array(stackedCardSpecSchema).max(2).default([]),
    graphName: z.string().trim().min(1).default("StackedPlot"),
    xRange: z
      .object({
        from: z.number().finite().optional(),
        to: z.number().finite().optional(),
        majorInc: z.number().positive().optional(),
        minorTicks: z.number().int().min(0).optional()
      })
      .optional(),
    xTitle: z.string().trim().min(1).default("2θ (degree)"),
    yTitle: z.string().trim().min(1).default("Intensity (a.u.)"),
    preset: stackedPresetSchema.default("minimal_arial_36"),
    normalize: normalizationModeSchema.default("per_curve"),
    lineWidth: z.number().positive().default(3),
    fontSize: z.number().positive().default(36),
    labelFontSize: z.number().positive().default(22),
    autoSubscripts: z.boolean().default(true),
    exportPath: relativePathSchema.optional(),
    exportFormat: exportFormatSchema.default("png"),
    widthPx: z.number().int().positive().max(20000).default(2400)
  })
};
