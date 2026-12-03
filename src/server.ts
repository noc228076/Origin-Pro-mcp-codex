import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { OriginService, VisibleState } from "./originService.js";
import { toolInputSchemas } from "./toolSchemas.js";
import { ToolResult } from "./types.js";

function toolResult<T extends object>(structuredContent: T): ToolResult<T> {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(structuredContent, null, 2)
      }
    ],
    structuredContent
  };
}

export function createOriginProMcpServer(service = new OriginService()): McpServer {
  const server = new McpServer({
    name: "originpro-mcp",
    version: "0.4.0"
  });

  server.registerTool(
    "origin_status",
    {
      title: "OriginPro Status",
      description: "Report whether the MCP bridge is running and whether OriginPro is connected.",
      inputSchema: toolInputSchemas.origin_status
    },
    async () => toolResult(await service.status())
  );

  server.registerTool(
    "origin_connect",
    {
      title: "Connect OriginPro",
      description: "Attach to an existing OriginPro COM session or start a new one.",
      inputSchema: toolInputSchemas.origin_connect
    },
    async ({ visibleState }) => toolResult(await service.connect(visibleState as VisibleState | undefined))
  );

  server.registerTool(
    "origin_set_visible",
    {
      title: "Set OriginPro Visibility",
      description: "Set the OriginPro main window visibility state.",
      inputSchema: toolInputSchemas.origin_set_visible
    },
    async ({ state }) => toolResult(await service.setVisible(state as VisibleState))
  );

  server.registerTool(
    "origin_new_project",
    {
      title: "New OriginPro Project",
      description: "Create a new OriginPro project in the active session.",
      inputSchema: toolInputSchemas.origin_new_project
    },
    async () => toolResult(await service.newProject())
  );

  server.registerTool(
    "origin_load_project",
    {
      title: "Load OriginPro Project",
      description:
        "Load an OriginPro project from a workspace-relative or absolute path. Supports readOnlyCopy for safe template reuse.",
      inputSchema: toolInputSchemas.origin_load_project
    },
    async ({ relativePath, readOnlyCopy }) =>
      toolResult(await service.loadProject(relativePath, readOnlyCopy))
  );

  server.registerTool(
    "origin_save_project",
    {
      title: "Save OriginPro Project",
      description: "Save the active OriginPro project to a workspace-relative or absolute path.",
      inputSchema: toolInputSchemas.origin_save_project
    },
    async ({ relativePath, timeoutMs }) =>
      toolResult(await service.saveProject(relativePath, timeoutMs))
  );

  server.registerTool(
    "origin_run",
    {
      title: "Run OriginPro",
      description: "Let OriginPro process pending automation commands.",
      inputSchema: toolInputSchemas.origin_run
    },
    async () => toolResult(await service.run())
  );

  server.registerTool(
    "origin_exit",
    {
      title: "Exit OriginPro",
      description: "Exit the attached OriginPro session, stop the bridge, and terminate any lingering tracked Origin process.",
      inputSchema: toolInputSchemas.origin_exit
    },
    async () => toolResult(await service.exit())
  );

  server.registerTool(
    "origin_create_page",
    {
      title: "Create OriginPro Page",
      description: "Create a worksheet, matrix, graph, layout, or notes page.",
      inputSchema: toolInputSchemas.origin_create_page
    },
    async ({ pageType, name, template }) => {
      const defaultTemplate = template ?? (pageType === "worksheet" ? "Origin" : undefined);
      return toolResult(await service.createPage(pageType, name, defaultTemplate));
    }
  );

  server.registerTool(
    "origin_list_pages",
    {
      title: "List OriginPro Pages",
      description: "List all open workbooks, graphs, matrices, and notes pages in the active OriginPro project.",
      inputSchema: toolInputSchemas.origin_list_pages
    },
    async () => toolResult(await service.listPages())
  );

  server.registerTool(
    "origin_inspect_graph",
    {
      title: "Inspect OriginPro Graph",
      description: "Return structured layer geometry, axis limits/ticks, plots, and label/legend properties of a graph.",
      inputSchema: toolInputSchemas.origin_inspect_graph
    },
    async ({ graphName }) => toolResult(await service.inspectGraph(graphName))
  );

  server.registerTool(
    "origin_format_layer_xml",
    {
      title: "Format Graph Layer XML",
      description:
        "Inspect or surgically patch nested Origin graph layer XML settings (such as DropLines VerticalColor/Width, Curve Offset Y, BottomTicks Minor/Offset) safely via Origin C GetFormat/ApplyFormat. Supports autoUngroup and batchTargets.",
      inputSchema: toolInputSchemas.origin_format_layer_xml
    },
    async ({ graphName, layerIndex, action, sectionFilter, keepSections, patches, autoUngroup, batchTargets }) =>
      toolResult(
        await service.formatLayerXml({
          graphName,
          layerIndex,
          action,
          sectionFilter,
          keepSections,
          patches,
          autoUngroup,
          batchTargets
        })
      )
  );

  server.registerTool(
    "origin_put_worksheet",
    {
      title: "Write OriginPro Worksheet",
      description:
        "Write a rectangular JSON matrix into an OriginPro worksheet range, with optional row truncation and column metadata.",
      inputSchema: toolInputSchemas.origin_put_worksheet
    },
    async ({
      worksheetRange,
      data,
      rowOffset,
      columnOffset,
      truncateRows,
      longNames,
      units,
      comments,
      designations
    }) =>
      toolResult(
        await service.putWorksheet(worksheetRange, data, rowOffset, columnOffset, {
          truncateRows,
          longNames,
          units,
          comments,
          designations
        })
      )
  );

  server.registerTool(
    "origin_get_worksheet",
    {
      title: "Read OriginPro Worksheet",
      description: "Read worksheet data from an OriginPro worksheet range.",
      inputSchema: toolInputSchemas.origin_get_worksheet
    },
    async ({ worksheetRange, rowOffset, columnOffset, rowCount, columnCount }) =>
      toolResult(
        await service.getWorksheet(worksheetRange, rowOffset, columnOffset, rowCount, columnCount)
      )
  );

  server.registerTool(
    "origin_import_file",
    {
      title: "Import ASCII/CSV File into Worksheet",
      description:
        "Directly import a CSV, TSV, TXT, or ASCII data file into an OriginPro worksheet using impASC without intermediate JSON arrays.",
      inputSchema: toolInputSchemas.origin_import_file
    },
    async ({
      worksheetRange,
      filePath,
      importMode,
      hasLongNames,
      renameBook,
      renameSheet,
      designations,
      longNames,
      units
    }) =>
      toolResult(
        await service.importFile({
          worksheetRange,
          filePath,
          importMode,
          hasLongNames,
          renameBook,
          renameSheet,
          designations,
          longNames,
          units
        })
      )
  );

  server.registerTool(
    "origin_execute_labtalk",
    {
      title: "Execute LabTalk",
      description:
        "Execute a LabTalk script in OriginPro, optionally per-statement with batch result diagnostics and inline variable/string readback.",
      inputSchema: toolInputSchemas.origin_execute_labtalk
    },
    async ({
      script,
      context,
      perStatement,
      stopOnError,
      returnVars,
      returnStrs,
      timeoutMs,
      allowInteractiveSet
    }) =>
      toolResult(
        await service.executeLabTalk(script, {
          context,
          perStatement,
          stopOnError,
          returnVars,
          returnStrs,
          timeoutMs,
          allowInteractiveSet
        })
      )
  );

  server.registerTool(
    "origin_get_ltvar",
    {
      title: "Get LabTalk Variable",
      description: "Read a numeric LabTalk variable through OriginPro COM.",
      inputSchema: toolInputSchemas.origin_get_ltvar
    },
    async ({ name }) => toolResult(await service.getLtVar(name))
  );

  server.registerTool(
    "origin_set_ltvar",
    {
      title: "Set LabTalk Variable",
      description: "Set a numeric LabTalk variable through OriginPro COM.",
      inputSchema: toolInputSchemas.origin_set_ltvar
    },
    async ({ name, value }) => toolResult(await service.setLtVar(name, value))
  );

  server.registerTool(
    "origin_get_ltstr",
    {
      title: "Get LabTalk String",
      description: "Read a LabTalk string variable through OriginPro COM.",
      inputSchema: toolInputSchemas.origin_get_ltstr
    },
    async ({ name }) => toolResult(await service.getLtStr(name))
  );

  server.registerTool(
    "origin_set_ltstr",
    {
      title: "Set LabTalk String",
      description: "Set a LabTalk string variable through OriginPro COM.",
      inputSchema: toolInputSchemas.origin_set_ltstr
    },
    async ({ name, value }) => toolResult(await service.setLtStr(name, value))
  );

  server.registerTool(
    "origin_plot_xy",
    {
      title: "Plot XY Data",
      description: "Create an OriginPro XY plot from a worksheet range.",
      inputSchema: toolInputSchemas.origin_plot_xy
    },
    async ({ worksheetRange, xColumn, yColumns, plotType, graphName, templateName }) =>
      toolResult(
        await service.plotXY(worksheetRange, xColumn, yColumns, plotType, graphName, templateName)
      )
  );

  server.registerTool(
    "origin_export_graph",
    {
      title: "Export OriginPro Graph",
      description:
        "Export the active or named OriginPro graph to a workspace-relative or absolute path with optional raster pixel width.",
      inputSchema: toolInputSchemas.origin_export_graph
    },
    async ({ relativePath, format, graphName, widthPx, timeoutMs }) =>
      toolResult(await service.exportGraph(relativePath, format, graphName, widthPx, timeoutMs))
  );

  server.registerTool(
    "origin_create_publication_figure",
    {
      title: "Create OriginPro Publication Figure",
      description:
        "Create a publication-oriented column plus line chart from worksheet data, apply theme and titles, and export it.",
      inputSchema: toolInputSchemas.origin_create_publication_figure
    },
    async ({
      data,
      worksheetName,
      graphName,
      xColumn,
      columnYColumn,
      lineYColumn,
      theme,
      titles,
      exportPath,
      exportFormat,
      widthPx
    }) =>
      toolResult(
        await service.createPublicationFigure({
          data,
          worksheetName,
          graphName,
          xColumn,
          columnYColumn,
          lineYColumn,
          theme,
          titles,
          exportPath: exportPath ?? "exports/publication_figure.png",
          exportFormat,
          widthPx
        })
      )
  );

  server.registerTool(
    "origin_set_plot_style",
    {
      title: "Set OriginPro Plot Style",
      description:
        "Set plot color, fill color, line width, symbol size, X/Y offset, line connect, and vertical drop lines (with autoUngroup for grouped curves).",
      inputSchema: toolInputSchemas.origin_set_plot_style
    },
    async ({
      graphName,
      layerIndex,
      plotIndex,
      color,
      lineWidth,
      symbolSize,
      fillColor,
      offsetX,
      offsetY,
      connectLine,
      dropLineVertical,
      dropLineColor,
      dropLineWidth,
      autoUngroup
    }) =>
      toolResult(
        await service.setPlotStyle({
          graphName,
          layerIndex,
          plotIndex,
          color,
          lineWidth,
          symbolSize,
          fillColor,
          offsetX,
          offsetY,
          connectLine,
          dropLineVertical,
          dropLineColor,
          dropLineWidth,
          autoUngroup
        })
      )
  );

  server.registerTool(
    "origin_set_axis_style",
    {
      title: "Set OriginPro Axis Style",
      description:
        "Set X, Y, or Y2 axis title, limits, major/minor ticks, tick/border preservation, tick & title font/size/bold, label visibility, and spine thickness.",
      inputSchema: toolInputSchemas.origin_set_axis_style
    },
    async ({
      graphName,
      layerIndex,
      axis,
      title,
      from,
      to,
      majorTicks,
      majorTickIncrement,
      minorTicks,
      fontSize,
      labelFontSize,
      fontName,
      bold,
      tickLabelFontName,
      tickLabelBold,
      titleLinkToVars,
      minorTickDirection,
      preserveBorder,
      showLabels,
      opposite,
      tickDirection,
      thickness
    }) =>
      toolResult(
        await service.setAxisStyle({
          graphName,
          layerIndex,
          axis,
          title,
          from,
          to,
          majorTicks,
          majorTickIncrement,
          minorTicks,
          fontSize,
          labelFontSize,
          fontName,
          bold,
          tickLabelFontName,
          tickLabelBold,
          titleLinkToVars,
          minorTickDirection,
          preserveBorder,
          showLabels,
          opposite,
          tickDirection,
          thickness
        })
      )
  );

  server.registerTool(
    "origin_manage_labels",
    {
      title: "Manage Graph Labels",
      description:
        "List, create/update (safe at negative coordinates), delete, or clear custom text labels on a graph layer.",
      inputSchema: toolInputSchemas.origin_manage_labels
    },
    async ({ graphName, layerIndex, action, labels, names, prefix }) =>
      toolResult(
        await service.manageLabels({
          graphName,
          layerIndex,
          action,
          labels,
          names,
          prefix
        })
      )
  );

  server.registerTool(
    "origin_apply_graph_theme",
    {
      title: "Apply OriginPro Graph Theme",
      description: "Apply a journal-style color and typography theme to the active or named graph.",
      inputSchema: toolInputSchemas.origin_apply_graph_theme
    },
    async ({ graphName, theme }) => toolResult(await service.applyGraphTheme(graphName, theme))
  );

  server.registerTool(
    "origin_create_combo_chart",
    {
      title: "Create OriginPro Combo Chart",
      description:
        "Create a publication-oriented column plus line chart from worksheet columns, then apply safe colors and titles.",
      inputSchema: toolInputSchemas.origin_create_combo_chart
    },
    async ({
      worksheetRange,
      xColumn,
      columnYColumn,
      lineYColumn,
      graphName,
      columnColor,
      lineColor,
      xTitle,
      leftYTitle,
      rightYTitle
    }) =>
      toolResult(
        await service.createComboChart({
          worksheetRange,
          xColumn,
          columnYColumn,
          lineYColumn,
          graphName,
          columnColor,
          lineColor,
          xTitle,
          leftYTitle,
          rightYTitle
        })
      )
  );

  server.registerTool(
    "origin_create_stacked_plot",
    {
      title: "Create Publication Stacked Spectroscopy / XRD Plot",
      description:
        "Create a publication-ready stacked plot (XRD, Raman, FTIR, XPS, etc.) with optional 0-2 bottom PDF reference card strips, Arial 36 pt minimalist styling, collision-free labels, and high-DPI export.",
      inputSchema: toolInputSchemas.origin_create_stacked_plot
    },
    async (params) => toolResult(await service.createStackedPlot(params))
  );

  return server;
}
