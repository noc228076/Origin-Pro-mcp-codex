import { formatLabTalkWindowName, formatOriginRichText, labTalkColor } from "./labTalk.js";
import type { OriginService } from "./originService.js";
import {
  ExportFormat,
  GraphLabelSpec,
  NormalizationMode,
  RelativeWorkspacePath,
  StackedCardSpec,
  StackedCurveSpec,
  StackedPreset,
  WorksheetCell,
  WorksheetData,
  XmlNodePatch
} from "./types.js";

export const DEFAULT_STACKED_CURVE_COLORS = [
  "#FF8000",
  "#EE0000",
  "#0066CC",
  "#228B22",
  "#8B4513",
  "#7030A0",
  "#008B8B",
  "#333333"
] as const;

export const DEFAULT_STACKED_CARD_COLORS = ["#F472B6", "#38BDF8"] as const;

export interface CreateStackedPlotOptions {
  worksheetRange?: string;
  data?: WorksheetData;
  worksheetName?: string;
  xColumn: number;
  curves: StackedCurveSpec[];
  cards: StackedCardSpec[];
  graphName: string;
  xRange?: {
    from?: number;
    to?: number;
    majorInc?: number;
    minorTicks?: number;
  };
  xTitle: string;
  yTitle: string;
  preset: StackedPreset;
  normalize: NormalizationMode;
  lineWidth: number;
  fontSize: number;
  labelFontSize: number;
  autoSubscripts?: boolean;
  exportPath?: RelativeWorkspacePath;
  exportFormat: ExportFormat;
  widthPx: number;
}

export interface NumericSeries {
  xs: number[];
  ys: number[];
  rawMin: number;
  rawMax: number;
}

export interface StackedBandLayout {
  bandStep: number;
  yFrom: number;
  yTo: number;
  cardFracEach: number;
  layerLeftPct: number;
  layerTopPct: number;
  layerWidthPct: number;
  layerHeightPct: number;
  pageWidthIn: number;
  pageHeightIn: number;
  cardStrips: Array<{
    layerIndex: number;
    topPct: number;
    heightPct: number;
    hasTopDivider: boolean;
  }>;
}

function toFiniteNumber(cell: WorksheetCell | undefined): number | null {
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? cell : null;
  }
  if (typeof cell === "string") {
    const trimmed = cell.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Extracts paired finite numeric (x, y) points from a worksheet 2D array (1-based columns).
 */
export function extractNumericXY(
  rows: WorksheetCell[][],
  xColumn: number,
  yColumn: number,
  xFilter?: { from?: number; to?: number }
): NumericSeries {
  const xs: number[] = [];
  const ys: number[] = [];
  let rawMin = Number.POSITIVE_INFINITY;
  let rawMax = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const xVal = toFiniteNumber(row[xColumn - 1]);
    const yVal = toFiniteNumber(row[yColumn - 1]);
    if (xVal === null || yVal === null) {
      continue;
    }
    if (xFilter?.from !== undefined && xVal < xFilter.from) {
      continue;
    }
    if (xFilter?.to !== undefined && xVal > xFilter.to) {
      continue;
    }
    xs.push(xVal);
    ys.push(yVal);
    if (yVal < rawMin) rawMin = yVal;
    if (yVal > rawMax) rawMax = yVal;
  }

  if (xs.length === 0) {
    throw new Error(`No finite numeric points found for columns (${xColumn}, ${yColumn}).`);
  }

  return { xs, ys, rawMin, rawMax };
}

/**
 * Normalizes extracted series values using per-curve min-max, global min-max, or identity mode.
 */
export function normalizeSeriesList(
  seriesList: readonly NumericSeries[],
  mode: NormalizationMode
): number[][] {
  if (mode === "none") {
    return seriesList.map((s) => [...s.ys]);
  }

  if (mode === "per_curve") {
    return seriesList.map((s) => {
      const span = s.rawMax - s.rawMin;
      return span > 0 ? s.ys.map((y) => (y - s.rawMin) / span) : s.ys.map(() => 0);
    });
  }

  let globalMin = Number.POSITIVE_INFINITY;
  let globalMax = Number.NEGATIVE_INFINITY;
  for (const s of seriesList) {
    if (s.rawMin < globalMin) globalMin = s.rawMin;
    if (s.rawMax > globalMax) globalMax = s.rawMax;
  }
  const globalSpan = globalMax - globalMin;
  return seriesList.map((s) =>
    globalSpan > 0 ? s.ys.map((y) => (y - globalMin) / globalSpan) : s.ys.map(() => 0)
  );
}

/**
 * Estimates half-width of a rendered text label in X-axis data units so placement stays inside borders.
 */
export function estimateLabelHalfWidthDeg(
  text: string,
  fontSizePt: number,
  pageWidthIn: number,
  layerWidthPct: number,
  xSpan: number
): number {
  const effectiveChars = text.replace(/\\[-+a-zA-Z]+\(([^)]*)\)/g, "$1").length;
  const approxInches = Math.max(0.4, effectiveChars * 0.56 * (fontSizePt / 72));
  const boxWidthIn = Math.max(1, pageWidthIn * (layerWidthPct / 100));
  const marginData = 0.015 * xSpan;
  return Math.min(0.42 * xSpan, (approxInches / 2) * (xSpan / boxWidthIn) + marginData);
}

/**
 * Computes stacked Y bands, card strip coordinates (% of page), and Layer 1 negative-Y offset.
 */
export function computeStackedLayout(
  curveCount: number,
  cardCount: number,
  normalizedCurves: readonly number[][]
): StackedBandLayout {
  const pageWidthIn = 10.5;
  const pageHeightIn = 7.8;
  const layerLeftPct = 18;
  const layerTopPct = 4.5;
  const layerWidthPct = 74;
  const layerHeightPct = 77;

  let maxSpan = 1;
  for (const ys of normalizedCurves) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const y of ys) {
      if (y < min) min = y;
      if (y > max) max = y;
    }
    const span = max - min;
    if (Number.isFinite(span) && span > maxSpan) {
      maxSpan = span;
    }
  }

  const bandStep = maxSpan * 1.15;
  const curvesBandTop = (curveCount - 1) * bandStep + maxSpan * 1.25;
  const cardFracEach = cardCount === 0 ? 0 : cardCount === 1 ? 0.16 : 0.14;
  const totalCardFrac = cardCount * cardFracEach;
  const yFrom =
    totalCardFrac > 0 ? -(curvesBandTop * totalCardFrac) / (1 - totalCardFrac) : -0.05 * maxSpan;

  const cardStrips = Array.from({ length: cardCount }, (_, idx) => {
    const bottomOffsetFrac = (idx + 1) * cardFracEach;
    return {
      layerIndex: idx + 2,
      topPct: Number((layerTopPct + layerHeightPct * (1 - bottomOffsetFrac)).toFixed(4)),
      heightPct: Number((layerHeightPct * cardFracEach).toFixed(4)),
      hasTopDivider: idx > 0
    };
  });

  return {
    bandStep,
    yFrom,
    yTo: curvesBandTop,
    cardFracEach,
    layerLeftPct,
    layerTopPct,
    layerWidthPct,
    layerHeightPct,
    pageWidthIn,
    pageHeightIn,
    cardStrips
  };
}

/**
 * Picks a non-overlapping (x, y) center coordinate for a curve label inside its band and X frame.
 */
export function findClearCurveLabelXY(
  xs: readonly number[],
  yValues: readonly number[],
  yBaseline: number,
  bandStep: number,
  xFrom: number,
  xTo: number,
  halfWidthDeg: number
): { x: number; y: number } {
  const xSpan = xTo - xFrom;
  const edgePad = 0.03 * xSpan;
  const xMinSafe = xFrom + halfWidthDeg + edgePad;
  const xMaxSafe = xTo - halfWidthDeg - edgePad;
  const safeLow = Math.min(xMinSafe, (xFrom + xTo) / 2);
  const safeHigh = Math.max(xMaxSafe, (xFrom + xTo) / 2);
  const preferredX = xFrom + 0.72 * xSpan;

  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const y of yValues) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const amp = Math.max(1e-6, maxY - minY);

  const steps = 60;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestX = Math.max(safeLow, Math.min(safeHigh, preferredX));
  let bestLocalRelMax = 0;

  for (let i = 0; i <= steps; i++) {
    const xc = safeLow + ((safeHigh - safeLow) * i) / steps;
    const wLow = xc - halfWidthDeg - 0.015 * xSpan;
    const wHigh = xc + halfWidthDeg + 0.015 * xSpan;
    let localMax = minY;
    for (let j = 0; j < xs.length; j++) {
      if (xs[j] >= wLow && xs[j] <= wHigh && yValues[j] > localMax) {
        localMax = yValues[j];
      }
    }
    const relLocal = (localMax - minY) / amp;
    const distPenalty = Math.abs(xc - preferredX) / Math.max(1e-6, xSpan);
    const peakPenalty = relLocal > 0.22 ? relLocal * 10 : relLocal * 1.5;
    const score = peakPenalty + 0.35 * distPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestX = xc;
      bestLocalRelMax = relLocal;
    }
  }

  const labelY =
    bestLocalRelMax <= 0.18
      ? yBaseline + 0.42 * bandStep
      : yBaseline + Math.min(0.68 * bandStep, (bestLocalRelMax * amp) + 0.24 * bandStep);

  return {
    x: Number(bestX.toFixed(3)),
    y: Number(labelY.toFixed(4))
  };
}

/**
 * Picks a stick-clear X and elevated Y position inside a 0..125 card strip.
 */
export function findCardLabelXY(
  xs: readonly number[],
  ysNormalized100: readonly number[],
  xFrom: number,
  xTo: number,
  halfWidthDeg: number
): { x: number; y: number } {
  const xSpan = xTo - xFrom;
  const edgePad = 0.03 * xSpan;
  const safeLow = Math.min(xFrom + halfWidthDeg + edgePad, (xFrom + xTo) / 2);
  const safeHigh = Math.max(xTo - halfWidthDeg - edgePad, (xFrom + xTo) / 2);
  const preferredX = xFrom + 0.72 * xSpan;

  const steps = 60;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestX = Math.max(safeLow, Math.min(safeHigh, preferredX));
  let bestMaxStick = 0;

  for (let i = 0; i <= steps; i++) {
    const xc = safeLow + ((safeHigh - safeLow) * i) / steps;
    const wLow = xc - halfWidthDeg - 0.015 * xSpan;
    const wHigh = xc + halfWidthDeg + 0.015 * xSpan;
    let maxStick = 0;
    let countSticks = 0;
    for (let j = 0; j < xs.length; j++) {
      if (xs[j] >= wLow && xs[j] <= wHigh) {
        countSticks++;
        if (ysNormalized100[j] > maxStick) {
          maxStick = ysNormalized100[j];
        }
      }
    }
    const stickPenalty = maxStick > 35 ? 100 + maxStick : maxStick;
    const distPenalty = (Math.abs(xc - preferredX) / Math.max(1e-6, xSpan)) * 20;
    const score = stickPenalty + 0.5 * countSticks + distPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestX = xc;
      bestMaxStick = maxStick;
    }
  }

  const labelY = bestMaxStick <= 25 ? 78 : Math.min(100, bestMaxStick + 25);
  return {
    x: Number(bestX.toFixed(3)),
    y: Number(labelY.toFixed(2))
  };
}

function resolveNiceXAxis(
  xs: readonly number[],
  xRange?: CreateStackedPlotOptions["xRange"]
): { from: number; to: number; majorInc: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (const x of xs) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const from = xRange?.from ?? Math.floor(minX / 5) * 5;
  const to = xRange?.to ?? Math.ceil(maxX / 5) * 5;
  const span = Math.max(1e-6, to - from);
  const majorInc = xRange?.majorInc ?? (span >= 40 ? 10 : span >= 15 ? 5 : Number((span / 5).toPrecision(2)));
  return { from, to, majorInc };
}

function buildSanitizedBookBase(graphName: string): string {
  const cleaned = graphName.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+|_+$/g, "");
  return `${(cleaned || "StackedPlot").slice(0, 18)}_Data`;
}

function buildCardNormalizedXY(
  rows: WorksheetCell[][],
  xColumn: number,
  yColumn: number,
  xFrom: number,
  xTo: number
): { xs: number[]; ys: number[] } {
  const series = extractNumericXY(rows, xColumn, yColumn, { from: xFrom, to: xTo });
  const maxY = series.rawMax > 0 ? series.rawMax : 1;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < series.xs.length; i++) {
    const norm = (series.ys[i] / maxY) * 100;
    if (norm > 0.05) {
      xs.push(series.xs[i]);
      ys.push(Number(norm.toFixed(4)));
    }
  }
  if (xs.length === 0) {
    throw new Error(`Card columns (${xColumn}, ${yColumn}) have no positive diffraction lines within [${xFrom}, ${xTo}].`);
  }
  return { xs, ys };
}

async function readAllWorksheetRows(
  service: OriginService,
  worksheetRange: string
): Promise<WorksheetCell[][]> {
  const allRows: WorksheetCell[][] = [];
  let rowOffset = 0;
  const pageSize = 20000;
  while (true) {
    const res = await service.getWorksheet(worksheetRange, rowOffset, 0, pageSize);
    const batch = (res.data as WorksheetCell[][]) ?? [];
    allRows.push(...batch);
    if (!res.truncated || batch.length === 0) {
      break;
    }
    rowOffset += batch.length;
  }
  return allRows;
}

/**
 * Orchestrates stacked curve normalization, optional 0-2 PDF card layers, minimal Arial styling,
 * collision-free curve/card label placement, and optional image/PDF export.
 */
export async function executeCreateStackedPlot(
  service: OriginService,
  options: CreateStackedPlotOptions
) {
  if (!options.worksheetRange && !options.data) {
    throw new Error("Either worksheetRange or data must be provided.");
  }

  let sourceRows: WorksheetCell[][];
  let sourceRange = options.worksheetRange;
  if (options.data) {
    const firstRow = options.data[0] ?? [];
    const firstRowHasNumericX = toFiniteNumber(firstRow[options.xColumn - 1]) !== null;
    sourceRows = firstRowHasNumericX ? options.data : options.data.slice(1);
    const rawBook = await service.createPage("worksheet", options.worksheetName ?? "StackedRaw", "Origin");
    const rawBookName = String(rawBook.result);
    sourceRange = `[${rawBookName}]1!`;
    await service.putWorksheet(sourceRange, sourceRows, 0, 0, {
      truncateRows: true,
      longNames: firstRowHasNumericX ? undefined : firstRow.map((cell) => String(cell ?? ""))
    });
  } else {
    sourceRows = await readAllWorksheetRows(service, options.worksheetRange!);
  }

  const rawSeriesList = options.curves.map((c) =>
    extractNumericXY(sourceRows, options.xColumn, c.yColumn, {
      from: options.xRange?.from,
      to: options.xRange?.to
    })
  );
  const normalizedList = normalizeSeriesList(rawSeriesList, options.normalize);
  const xAxisRange = resolveNiceXAxis(rawSeriesList[0].xs, options.xRange);
  const layout = computeStackedLayout(options.curves.length, options.cards.length, normalizedList);

  const dataBookRes = await service.createPage(
    "worksheet",
    buildSanitizedBookBase(options.graphName),
    "Origin"
  );
  const dataBookName = String(dataBookRes.result);
  const curvesRange = `[${dataBookName}]1!`;

  const maxCurveLen = Math.max(...rawSeriesList.map((s) => s.xs.length));
  const curveMatrix: WorksheetData = [];
  for (let r = 0; r < maxCurveLen; r++) {
    const row: WorksheetCell[] = [];
    const baseSeries = rawSeriesList[0];
    row.push(r < baseSeries.xs.length ? baseSeries.xs[r] : null);
    for (let c = 0; c < options.curves.length; c++) {
      const s = rawSeriesList[c];
      const yNorm = normalizedList[c];
      if (r < s.xs.length) {
        row.push(Number((yNorm[r] + c * layout.bandStep).toFixed(6)));
      } else {
        row.push(null);
      }
    }
    curveMatrix.push(row);
  }

  await service.putWorksheet(curvesRange, curveMatrix, 0, 0, {
    truncateRows: true,
    longNames: [options.xTitle, ...options.curves.map((c) => c.label)],
    designations: ["X", ...options.curves.map(() => "Y" as const)]
  });

  // Read and store normalized card tables if cards are requested
  const cardDataList: Array<{ xs: number[]; ys: number[]; spec: StackedCardSpec; color: string }> = [];
  if (options.cards.length > 0) {
    const sheetCache = new Map<string, WorksheetCell[][]>();
    if (sourceRange) {
      sheetCache.set(sourceRange, sourceRows);
    }

    for (let idx = 0; idx < options.cards.length; idx++) {
      const card = options.cards[idx];
      const cardRange = card.worksheetRange ?? sourceRange!;
      let cardRows = sheetCache.get(cardRange);
      if (!cardRows) {
        cardRows = await readAllWorksheetRows(service, cardRange);
        sheetCache.set(cardRange, cardRows);
      }
      const normCard = buildCardNormalizedXY(
        cardRows,
        card.xColumn,
        card.yColumn,
        xAxisRange.from,
        xAxisRange.to
      );
      cardDataList.push({
        ...normCard,
        spec: card,
        color: card.color ?? DEFAULT_STACKED_CARD_COLORS[idx % DEFAULT_STACKED_CARD_COLORS.length]
      });
    }

    await service.executeLabTalk(
      `win -a ${formatLabTalkWindowName(dataBookName)}; newsheet name:="Cards";`
    );
    const maxCardRows = Math.max(...cardDataList.map((cd) => cd.xs.length));
    const cardMatrix: WorksheetData = Array.from({ length: maxCardRows }, (_, r) => {
      const row: WorksheetCell[] = [];
      for (const cd of cardDataList) {
        row.push(r < cd.xs.length ? cd.xs[r] : null, r < cd.ys.length ? cd.ys[r] : null);
      }
      return row;
    });
    const cardLongNames = cardDataList.flatMap((cd) => ["2theta", cd.spec.label]);
    const cardDesignations = cardDataList.flatMap(() => ["X" as const, "Y" as const]);
    await service.putWorksheet(`[${dataBookName}]Cards!`, cardMatrix, 0, 0, {
      truncateRows: true,
      longNames: cardLongNames,
      designations: cardDesignations
    });
  }

  const yIndices = options.curves.map((_, idx) => idx + 2);
  await service.plotXY(curvesRange, 1, yIndices, "line", options.graphName);
  const gWindowId = formatLabTalkWindowName(options.graphName);

  await service.executeLabTalk(
    `win -a ${gWindowId}; page.active=1; layer -gu; doc -uw; legend -r; label -r Legend;`,
    { perStatement: true }
  );
  const inspected = await service.inspectGraph(options.graphName);
  const rawPageWidth = Number(inspected.pageWidth ?? layout.pageWidthIn);
  const effectivePageWidthIn =
    Number.isFinite(rawPageWidth) && rawPageWidth > 0
      ? rawPageWidth > 1000
        ? rawPageWidth / 720
        : rawPageWidth > 16
          ? rawPageWidth / 2.54
          : rawPageWidth
      : layout.pageWidthIn;

  for (let i = 0; i < options.curves.length; i++) {
    await service.setPlotStyle({
      graphName: options.graphName,
      layerIndex: 1,
      plotIndex: i + 1,
      color: options.curves[i].color ?? DEFAULT_STACKED_CURVE_COLORS[i % DEFAULT_STACKED_CURVE_COLORS.length],
      lineWidth: options.lineWidth
    });
  }

  const isMinimal = options.preset === "minimal_arial_36";
  const fontFace = "Arial";
  const minorCount = options.xRange?.minorTicks ?? (isMinimal ? 0 : 1);

  await service.setAxisStyle({
    graphName: options.graphName,
    layerIndex: 1,
    axis: "x",
    title: options.xTitle,
    from: xAxisRange.from,
    to: xAxisRange.to,
    majorTickIncrement: xAxisRange.majorInc,
    minorTicks: minorCount,
    fontName: fontFace,
    fontSize: options.fontSize,
    labelFontSize: options.fontSize,
    tickLabelFontName: fontFace,
    tickLabelBold: false,
    titleLinkToVars: false,
    tickDirection: isMinimal ? "none" : "in",
    minorTickDirection: isMinimal ? "none" : "out",
    preserveBorder: true,
    thickness: options.lineWidth
  });

  await service.setAxisStyle({
    graphName: options.graphName,
    layerIndex: 1,
    axis: "y",
    title: options.yTitle,
    from: layout.yFrom,
    to: layout.yTo,
    showLabels: false,
    fontName: fontFace,
    fontSize: options.fontSize,
    titleLinkToVars: false,
    tickDirection: "none",
    minorTickDirection: "none",
    preserveBorder: true,
    thickness: options.lineWidth
  });

  const framePatches: XmlNodePatch[] = [
    { path: "Dimension/Units", value: "0" },
    { path: "Dimension/Left", value: String(layout.layerLeftPct) },
    { path: "Dimension/Top", value: String(layout.layerTopPct) },
    { path: "Dimension/Width", value: String(layout.layerWidthPct) },
    { path: "Dimension/Height", value: String(layout.layerHeightPct) },
    { path: "Axes/X/Ticks/TopTicks/Show", value: "1" },
    { path: "Axes/X/Ticks/TopTicks/LineShow", value: "1" },
    { path: "Axes/X/Ticks/TopTicks/Major", value: "3" },
    { path: "Axes/X/Ticks/TopTicks/Minor", value: "3" },
    { path: "Axes/X/Ticks/TopTicks/Width", value: String(options.lineWidth) },
    { path: "Axes/Y/Ticks/RightTicks/Show", value: "1" },
    { path: "Axes/Y/Ticks/RightTicks/LineShow", value: "1" },
    { path: "Axes/Y/Ticks/RightTicks/Major", value: "3" },
    { path: "Axes/Y/Ticks/RightTicks/Minor", value: "3" },
    { path: "Axes/Y/Ticks/RightTicks/Width", value: String(options.lineWidth) },
    { path: "Axes/Y/Labels/LeftLabels/Show", value: "0" }
  ];
  await service.formatLayerXml({
    graphName: options.graphName,
    layerIndex: 1,
    action: "patch",
    patches: framePatches
  });

  const placedLabels: GraphLabelSpec[] = [];
  const xSpan = xAxisRange.to - xAxisRange.from;
  const useAutoSub = options.autoSubscripts !== false;

  for (let i = 0; i < options.curves.length; i++) {
    const labelText = formatOriginRichText(options.curves[i].label, {
      autoChemicalSubscripts: useAutoSub
    });
    const halfW = estimateLabelHalfWidthDeg(
      labelText,
      options.labelFontSize,
      effectivePageWidthIn,
      layout.layerWidthPct,
      xSpan
    );
    const pos = findClearCurveLabelXY(
      rawSeriesList[i].xs,
      normalizedList[i],
      i * layout.bandStep,
      layout.bandStep,
      xAxisRange.from,
      xAxisRange.to,
      halfW
    );
    placedLabels.push({
      name: `L1_Curve_${i + 1}`,
      text: labelText,
      x: pos.x,
      y: pos.y,
      fontName: fontFace,
      fontSize: options.labelFontSize,
      color: "#000000",
      attach: "scale",
      show: true
    });
  }

  await service.manageLabels({
    graphName: options.graphName,
    layerIndex: 1,
    action: "upsert",
    labels: placedLabels
  });

  const cardPlacedLabels: Array<{ layerIndex: number; label: GraphLabelSpec }> = [];
  for (let c = 0; c < cardDataList.length; c++) {
    const strip = layout.cardStrips[c];
    const cd = cardDataList[c];
    const colX = c * 2 + 1;
    const colY = c * 2 + 2;
    await service.executeLabTalk(
      [
        `win -a ${gWindowId};`,
        "page.active=1;",
        "layer -n;",
        `plotxy [${dataBookName}]Cards!(${colX},${colY}) plot:=200 ogl:=${strip.layerIndex};`,
        `page.active=${strip.layerIndex};`,
        "layer.x.link=1;",
        "doc -uw;",
        "legend -r;",
        "label -r Legend;",
        `layer.plot1.color=${labTalkColor(cd.color)};`
      ].join(""),
      { perStatement: true }
    );

    await service.setPlotStyle({
      graphName: options.graphName,
      layerIndex: strip.layerIndex,
      plotIndex: 1,
      color: cd.color,
      connectLine: false,
      dropLineVertical: true,
      dropLineColor: cd.color,
      dropLineWidth: options.lineWidth,
      autoUngroup: true
    });

    await service.executeLabTalk(
      [
        `win -a ${gWindowId};`,
        `page.active=${strip.layerIndex};`,
        "layer.x.showLabels=0;",
        "layer.y.showLabels=0;",
        "layer.x.ticks=0;",
        "layer.y.ticks=0;",
        "layer.y2.ticks=0;",
        "layer.x2.ticks=0;"
      ].join(""),
      { perStatement: true }
    );

    const cardLayerPatches: XmlNodePatch[] = [
      { path: "Dimension/Units", value: "0" },
      { path: "Dimension/Left", value: String(layout.layerLeftPct) },
      { path: "Dimension/Top", value: String(strip.topPct) },
      { path: "Dimension/Width", value: String(layout.layerWidthPct) },
      { path: "Dimension/Height", value: String(strip.heightPct) },
      { path: "Axes/X/Scale/From", value: String(xAxisRange.from) },
      { path: "Axes/X/Scale/To", value: String(xAxisRange.to) },
      { path: "Axes/Y/Scale/From", value: "0" },
      { path: "Axes/Y/Scale/To", value: "125" },
      { path: "Axes/X/Labels/BottomLabels/Show", value: "0" },
      { path: "Axes/X/Titles/BottomTitle/Show", value: "0" },
      { path: "Axes/Y/Labels/LeftLabels/Show", value: "0" },
      { path: "Axes/Y/Titles/LeftTitle/Show", value: "0" },
      { path: "Axes/X/Ticks/TopTicks/Show", value: "0" },
      { path: "Axes/Y/Ticks/LeftTicks/Show", value: "0" },
      { path: "Axes/Y/Ticks/RightTicks/Show", value: "0" },
      { path: "Axes/X/Ticks/BottomTicks/Major", value: "3" },
      { path: "Axes/X/Ticks/BottomTicks/Minor", value: "3" }
    ];
    if (strip.hasTopDivider) {
      cardLayerPatches.push(
        { path: "Axes/X/Ticks/BottomTicks/Show", value: "1" },
        { path: "Axes/X/Ticks/BottomTicks/LineShow", value: "1" },
        { path: "Axes/X/Ticks/BottomTicks/Width", value: String(options.lineWidth) }
      );
    } else {
      cardLayerPatches.push({ path: "Axes/X/Ticks/BottomTicks/Show", value: "0" });
    }

    await service.formatLayerXml({
      graphName: options.graphName,
      layerIndex: strip.layerIndex,
      action: "patch",
      patches: cardLayerPatches
    });

    await service.executeLabTalk(
      `win -a ${gWindowId}; page.active=${strip.layerIndex}; legend -r; label -r Legend;`,
      { perStatement: true }
    );

    const cardLabelText = formatOriginRichText(cd.spec.label, {
      autoChemicalSubscripts: useAutoSub
    });
    const cardHalfW = estimateLabelHalfWidthDeg(
      cardLabelText,
      options.labelFontSize,
      effectivePageWidthIn,
      layout.layerWidthPct,
      xSpan
    );
    const cardPos = findCardLabelXY(cd.xs, cd.ys, xAxisRange.from, xAxisRange.to, cardHalfW);
    const cardLabel: GraphLabelSpec = {
      name: `L${strip.layerIndex}_Card_${c + 1}`,
      text: cardLabelText,
      x: cardPos.x,
      y: cardPos.y,
      fontName: fontFace,
      fontSize: options.labelFontSize,
      color: cd.color,
      attach: "scale",
      show: true
    };
    await service.manageLabels({
      graphName: options.graphName,
      layerIndex: strip.layerIndex,
      action: "upsert",
      labels: [cardLabel]
    });
    cardPlacedLabels.push({ layerIndex: strip.layerIndex, label: cardLabel });
  }

  const legendSweep: string[] = [`win -a ${gWindowId};`];
  for (let li = 1; li <= 1 + cardDataList.length; li++) {
    legendSweep.push(`page.active=${li};`, "legend -r;", "label -r Legend;");
    if (li >= 2) {
      legendSweep.push("layer.x.showLabels=0;", "layer.y.showLabels=0;");
    }
  }
  legendSweep.push("page.active=1;", "doc -uw;");
  await service.executeLabTalk(legendSweep.join(" "), { perStatement: true });

  const exportResult = options.exportPath
    ? await service.exportGraph(
        options.exportPath,
        options.exportFormat,
        options.graphName,
        options.widthPx
      )
    : undefined;

  return {
    ok: !exportResult || Boolean(exportResult.ok),
    graphName: options.graphName,
    dataWorkbook: dataBookName,
    xRange: xAxisRange,
    yRange: { from: layout.yFrom, to: layout.yTo },
    layerCount: 1 + cardDataList.length,
    placedCurveLabels: placedLabels,
    placedCardLabels: cardPlacedLabels,
    export: exportResult
  };
}
