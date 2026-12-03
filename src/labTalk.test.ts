import { describe, expect, it } from "vitest";
import {
  buildApplyGraphThemeScript,
  buildCreateComboChartScript,
  buildExportGraphScript,
  buildPlotXYScript,
  buildSetAxisStyleScript,
  buildSetPlotStyleScript,
  buildWorksheetXYRange,
  validateLabTalkSafety
} from "./labTalk.js";

describe("LabTalk builders", () => {
  it("builds a worksheet XY range using 1-based columns", () => {
    expect(buildWorksheetXYRange("[Book1]Sheet1", 1, [2, 3])).toBe(
      "iy:=[Book1]Sheet1!(1,2,3)"
    );
  });

  it("normalizes worksheet ranges that already include a trailing bang", () => {
    expect(buildWorksheetXYRange("[Book1]Sheet1!", 1, [2])).toBe(
      "iy:=[Book1]Sheet1!(1,2)"
    );
  });

  it("rejects invalid column indexes", () => {
    expect(() => buildWorksheetXYRange("[Book1]Sheet1", 0, [2])).toThrow(
      "1-based positive column"
    );
  });

  it("builds plotxy scripts with optional graph output", () => {
    expect(buildPlotXYScript("[Book1]Sheet1", 1, [2], "scatter", "Plot1", "Origin")).toBe(
      "plotxy iy:=[Book1]Sheet1!(1,2) plot:=201 ogl:=[<new template:=Origin name:=Plot1>];"
    );
  });

  it("builds expGraph scripts from a resolved file path with silent warnings and width", () => {
    const script = buildExportGraphScript("workspace/exports/plot.png", "png", "Plot1", 2400);
    expect(script).toContain("expgraph -sw type:=png");
    expect(script).toContain('filename:="plot"');
    expect(script).toContain("export:=specified");
    expect(script).toContain('pages:="Plot1"');
    expect(script).toContain("tr1.Unit:=2 tr1.Width:=2400");
    expect(script).toContain("overwrite:=replace");
  });

  it("exports pdf vector format without raster tr1 pixel width flags", () => {
    const script = buildExportGraphScript("workspace/exports/plot.pdf", "pdf", "Plot1", 2400);
    expect(script).toContain("expgraph -sw type:=pdf");
    expect(script).not.toContain("tr1.Unit:=2");
  });

  it("escapes backslashes in Windows file paths for expGraph scripts", () => {
    const script = buildExportGraphScript("C:\\exports\\run1\\plot.png", "png", "Plot1");
    expect(script).toContain('path:="C:\\\\exports\\\\run1"');
    expect(script).toContain('filename:="plot"');
  });

  it("builds axis style scripts using valid layer.x/y/y2 and xb/yl/yr targets", () => {
    const script = buildSetAxisStyleScript({
      graphName: "Plot1",
      layerIndex: 2,
      axis: "y",
      title: "Intensity (a.u.)",
      fontSize: 20,
      fontName: "Times New Roman",
      bold: true,
      from: 0,
      to: 100,
      majorTickIncrement: 20,
      minorTicks: 0,
      tickDirection: "out",
      showLabels: false,
      opposite: true,
      thickness: 1.5
    });
    expect(script).toContain("win -a Plot1;");
    expect(script).toContain("page.active=2;");
    expect(script).toContain('yl.text$="\\b(Intensity (a.u.))";');
    expect(script).toContain('yl.font=font("Times New Roman");');
    expect(script).toContain("yl.fsize=20;");
    expect(script).toContain("layer.y.from=0;");
    expect(script).toContain("layer.y.to=100;");
    expect(script).toContain("layer.y.inc=20;");
    expect(script).toContain("layer.y.minorTicks=0;");
    expect(script).toContain("layer.y.ticks=2;");
    expect(script).toContain("layer.y.showLabels=0;");
    expect(script).toContain("layer.y.opposite=1;");
    expect(script).toContain("layer.y.thickness=1.5;");
  });

  it("builds working plot style scripts using layer.plotN properties", () => {
    const script = buildSetPlotStyleScript({
      graphName: "Plot1",
      layerIndex: 1,
      plotIndex: 1,
      color: "#E64B35",
      fillColor: "#4E79A7",
      lineWidth: 2,
      symbolSize: 8
    });

    expect(script).toContain("win -a Plot1;");
    expect(script).toContain("page.active=1;");
    expect(script).toContain('layer.plot1.color=color("#E64B35");');
    expect(script).toContain("layer.plot1.line.width=2;");
    expect(script).toContain("layer.plot1.symbol.size=8;");
  });

  it("builds journal theme scripts with working layer.plot1 and layer.x/y properties", () => {
    const script = buildApplyGraphThemeScript("Plot1", "nature");
    expect(script).toContain('layer.plot1.color=color("#3C5488");');
    expect(script).toContain("page.active=2;");
    expect(script).toContain('layer.plot1.color=color("#E64B35");');
    expect(script).toContain("layer.plot1.line.width=2.4;");
    expect(script).toContain("xb.fsize=22;");
    expect(script).toContain("yl.fsize=22;");
  });

  it("builds combo chart scripts with a column and line plot and valid axis titles", () => {
    const script = buildCreateComboChartScript({
      worksheetRange: "[Book1]Sheet1!",
      xColumn: 1,
      columnYColumn: 2,
      lineYColumn: 3,
      graphName: "Combo1",
      xTitle: "2θ (°)",
      leftYTitle: "Counts",
      rightYTitle: "Ratio"
    });

    expect(script).toContain("plotxy iy:=[Book1]Sheet1!(1,2) plot:=203");
    expect(script).toContain("plotxy iy:=[Book1]Sheet1!(1,3) plot:=202");
    expect(script).toContain("template:=doubleY");
    expect(script).toContain('layer.plot1.color=color("#3C5488");');
    expect(script).toContain('page.active=2;layer.plot1.color=color("#E64B35");');
    expect(script).toContain('xb.text$="2θ (°)";');
    expect(script).toContain('yl.text$="Counts";');
    expect(script).toContain('yr.text$="Ratio";');
  });

  it("rejects bare set commands without flags that trigger blocking COM dialogs", () => {
    expect(() => validateLabTalkSafety("win -a Graph1; set %C;")).toThrow("blocking Plot Details modal dialog");
    expect(() => validateLabTalkSafety("set A3456_B -c color(0,0,0);")).not.toThrow();
    expect(() => validateLabTalkSafety("set %C;", true)).not.toThrow();
  });

  it("splits LabTalk statements while preserving semicolons inside quotes", async () => {
    const { splitLabTalkScript } = await import("./originService.js");
    const statements = splitLabTalkScript(
      'win -a Graph1; xb.text$="Voltage (V); Current (A)"; page.active=1;'
    );
    expect(statements).toEqual([
      "win -a Graph1",
      'xb.text$="Voltage (V); Current (A)"',
      "page.active=1"
    ]);
  });
});
