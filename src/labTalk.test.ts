import { describe, expect, it } from "vitest";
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
  buildWorksheetXYRange,
  formatLabTalkWindowName,
  formatOriginRichText,
  hexColorToOriginInt,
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

  it("builds plotxy scripts with optional graph output and contiguous multi-Y colon ranges", () => {
    expect(buildPlotXYScript("[Book1]Sheet1", 1, [2], "scatter", "Plot1", "Origin")).toBe(
      "plotxy iy:=[Book1]Sheet1!(1,2) plot:=201 ogl:=[<new template:=Origin name:=Plot1>];"
    );
    expect(buildPlotXYScript("[Book1]Sheet1!", 1, [2, 3, 4, 5], "line", "G1")).toBe(
      "plotxy iy:=[Book1]Sheet1!(1,2:5) plot:=200 ogl:=[<new name:=G1>];"
    );
    expect(buildPlotXYScript("[Book1]Sheet1!", 1, [2, 4], "line", "G2")).toBe(
      "plotxy iy:=[Book1]Sheet1!(1,2) plot:=200 ogl:=[<new name:=G2>];plotxy iy:=[Book1]Sheet1!(1,4) plot:=200 ogl:=1;"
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

  it("preserves semicolons inside parenthesized/braced LabTalk loops", async () => {
    const { splitLabTalkScript } = await import("./originService.js");
    const statements = splitLabTalkScript(
      'win -a "Graph-01A"; for(int i=1; i<=3; i++) { page.active=i; doc -uw; }; legend -r;'
    );
    expect(statements).toEqual([
      'win -a "Graph-01A"',
      "for(int i=1; i<=3; i++) { page.active=i; doc -uw; }",
      "legend -r"
    ]);
  });

  it("quotes hyphenated and Unicode window names safely while leaving plain names bare", () => {
    expect(formatLabTalkWindowName("Graph1")).toBe("Graph1");
    expect(formatLabTalkWindowName("Graph-01A")).toBe('"Graph-01A"');
    expect(formatLabTalkWindowName("图1")).toBe('"图1"');
    expect(buildPlotXYScript("[Book1]Sheet1!", 1, [2], "line", "Graph-01A")).toBe(
      'plotxy iy:=[Book1]Sheet1!(1,2) plot:=200 ogl:=[<new name:="Graph-01A">];'
    );
  });

  it("converts hex colors to Origin BGR integers and builds XML plot patches", () => {
    expect(hexColorToOriginInt("#38BDF8")).toBe(0x01000000 + 0x38 + (0xbd << 8) + (0xf8 << 16));
    const patches = buildPlotStyleXmlPatches({
      plotIndex: 1,
      offsetY: 1.5,
      connectLine: false,
      dropLineVertical: true,
      dropLineColor: "#F472B6",
      dropLineWidth: 3
    });
    expect(patches).toEqual([
      { path: "Curves/Curve1/Offset/Y", value: "1.5" },
      { path: "Curves/Curve1/Line/Connect", value: "0" },
      { path: "Curves/Curve1/DropLines/Vertical", value: "1" },
      {
        path: "Curves/Curve1/DropLines/VerticalColor",
        value: String(0x01000000 + 0xf4 + (0x72 << 8) + (0xb6 << 16))
      },
      { path: "Curves/Curve1/DropLines/VerticalWidth", value: "3" }
    ]);
  });

  it("builds XML axis patches for Arial face ID, non-bold ticks, and preserved borders without ticks", () => {
    const patches = buildAxisStyleXmlPatches({
      axis: "x",
      title: "2θ (degree)",
      fontSize: 36,
      labelFontSize: 36,
      fontName: "Arial",
      tickLabelFontName: "Arial",
      tickLabelBold: false,
      titleLinkToVars: false,
      minorTicks: 0,
      tickDirection: "none",
      minorTickDirection: "none",
      preserveBorder: true,
      thickness: 3
    });
    expect(patches).toContainEqual({ path: "Axes/X/Scale/MinorTicksCount", value: "0" });
    expect(patches).toContainEqual({ path: "Axes/X/Ticks/BottomTicks/Show", value: "1" });
    expect(patches).toContainEqual({ path: "Axes/X/Ticks/BottomTicks/LineShow", value: "1" });
    expect(patches).toContainEqual({ path: "Axes/X/Ticks/BottomTicks/Major", value: "3" });
    expect(patches).toContainEqual({ path: "Axes/X/Ticks/BottomTicks/Minor", value: "3" });
    expect(patches).toContainEqual({ path: "Axes/X/Labels/BottomLabels/Font/Face", value: "1827217952" });
    expect(patches).toContainEqual({ path: "Axes/X/Labels/BottomLabels/Font/Bold", value: "0" });
    expect(patches).toContainEqual({ path: "Axes/X/Titles/BottomTitle/LinkToVars", value: "0" });
    expect(patches).toContainEqual({ path: "Axes/X/Titles/BottomTitle/Text", value: "2θ (degree)" });
    expect(
      buildSetAxisStyleScript({
        axis: "x",
        tickDirection: "none",
        preserveBorder: true
      })
    ).not.toContain("layer.x.ticks=0");
  });

  it("builds impASC file import scripts without invalid FNameToCol flag", () => {
    const built = buildImportFileScript({
      worksheetRange: "[Book1]Cards!",
      filePath: "D:\\XRD\\cards.csv",
      importMode: "replace",
      hasLongNames: true,
      renameBook: false,
      renameSheet: false,
      designations: ["X", "Y"],
      longNames: ["2theta", "PDF#05-0586"],
      units: ["deg", "a.u."]
    });
    expect(built.bookName).toBe("Book1");
    expect(built.script).toContain("win -a Book1;");
    expect(built.script).toContain('page.active$="Cards";');
    expect(built.script).toContain("impASC fname:=\"D:\\\\XRD\\\\cards.csv\"");
    expect(built.script).toContain("options.ImpMode:=0 options.Names.FNameToBk:=0");
    expect(built.script).not.toContain("FNameToCol");
    expect(built.script).toContain("wks.col1.type=4;");
    expect(built.script).toContain('col(2)[L]$="PDF#05-0586";');
  });

  it("builds safe label upsert commands dodging negative-Y CLI flag trap", () => {
    const script = buildUpsertLabelsScript(
      [
        {
          name: "Card1",
          text: "Ca₂SiO₄ PDF#05-0586",
          x: 52.5,
          y: -110,
          fontName: "Arial",
          fontSize: 22,
          color: "#F472B6",
          attach: "scale",
          show: true
        }
      ],
      "Graph-01A",
      1
    );
    expect(script).toContain('win -a "Graph-01A";');
    expect(script).toContain('label -a 0 0 -n Card1 "Ca\\-(2)SiO\\-(4) PDF#05-0586";');
    expect(script).toContain("Card1.y=-110;");
    expect(script).toContain("Card1.attach=2;");
    expect(script).toContain(`Card1.color=${hexColorToOriginInt("#F472B6")};`);
  });

  it("formats chemical sub/superscripts without altering sample IDs or PDF card numbers", () => {
    expect(formatOriginRichText("Cu2(OH)2CO3 PDF#41-1390", { autoChemicalSubscripts: true })).toBe(
      "Cu\\-(2)(OH)\\-(2)CO\\-(3) PDF#41-1390"
    );
    expect(formatOriginRichText("Fe3O4", { autoChemicalSubscripts: true })).toBe("Fe\\-(3)O\\-(4)");
    expect(formatOriginRichText("SO4^2- / cm^{-1}", { autoChemicalSubscripts: true })).toBe(
      "SO\\-(4)\\+(2-) / cm\\+(-1)"
    );
    expect(formatOriginRichText("Sample1 (x=0.5)", { autoChemicalSubscripts: true })).toBe(
      "Sample1 (x=0.5)"
    );
    expect(formatOriginRichText("ABCD1 (y=0.3)", { autoChemicalSubscripts: true })).toBe(
      "ABCD1 (y=0.3)"
    );
    expect(
      formatOriginRichText("Ca\\-(2)SiO\\-(4) PDF#05-0586", { autoChemicalSubscripts: true })
    ).toBe("Ca\\-(2)SiO\\-(4) PDF#05-0586");
  });
});
