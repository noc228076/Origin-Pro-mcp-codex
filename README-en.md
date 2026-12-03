# originpro-mcp

[中文](README.md) | English

An OriginPro MCP server for AI coding assistants (Antigravity, Codex, Claude Desktop, Cursor, etc.). It automates OriginLab OriginPro via its Windows COM Automation interface, enabling high-speed tabular data import, publication-grade scientific chart creation, multi-layer formatting, and lossless image/project export.

## 🌟 Key Features & Performance Highlights (v0.4.0)

- **One-Shot Stacked Spectroscopy / XRD Plotter (`origin_create_stacked_plot`)**: Ships with the `minimal_arial_36` preset (Arial 36 pt non-bold, line width 3, minor ticks hidden with preserved closed borders, normalized curve stacking, optional 0–2 bottom PDF card layers with crisp black dividers, collision-free valley label placement, and 2400 px PNG/PDF export).
- **Direct File Import & Safe Label Management**: `origin_import_file` loads CSV/TSV/TXT files straight into Origin worksheets via `impASC` without large JSON round-trips; `origin_manage_labels` provides `list`/`upsert`/`delete`/`clear_prefix` while dodging the `label -a -y` negative coordinate flag trap.
- **PID-Cached Origin C XML & Batch Patching**: `origin_format_layer_xml` caches compiled Origin C helpers per Origin host PID, supports `autoUngroup` for `<Groups>` layers and `batchTargets`; `origin_set_plot_style` and `origin_set_axis_style` expose XML-backed `DropLines`, `Offset/Y`, Arial/Times face IDs, non-bold ticks, and border preservation.
- **Hyphenated Window Quoting & COM Self-Recovery**: Quotes hyphenated/Unicode window names (`"Graph-01A"`) consistently across LabTalk/COM calls, probes COM health for transparent recovery, cleans up on `stdin` close/EOF, and prunes stale `readOnlyCopy` temp files.
- **Native COM SafeArray Fast-Path**: `origin_put_worksheet` and `origin_get_worksheet` transfer 2D SafeArrays (with `pwsh` Int64-to-double coercion, trailing-column padding, optional `truncateRows`, and column metadata).
- **Zombie-Free Process Tracking & Modal Guards**: Captures spawned `Origin*.exe` (`-Embedding`) host PIDs on connect, injects `@N=1; @V=1; doc -s;`, blocks bare modal-triggering `set <dataset>` calls, preserves `for(...){...}` loops when splitting LabTalk scripts, and supports contiguous multi-Y `plotxy` ranges (`1,2:5`).

## Prerequisites

- **OS**: Windows (Origin COM Automation is Windows-only).
- **OriginLab OriginPro**: Installed and activated (Origin 2021 or newer recommended).
- **Node.js**: Node.js 20 or higher.

## 📦 Installation & Deployment

### Option 1: Install Globally from GitHub (Recommended)

```powershell
npm install -g github:noc228076/Origin-Pro-mcp-codex
```

Verify that the command is available in any terminal:

```powershell
originpro-mcp
```

### Option 2: Build from Source

```powershell
git clone https://github.com/noc228076/Origin-Pro-mcp-codex.git
cd Origin-Pro-mcp-codex
npm install
npm run build
npm link
```

## ⚙️ Client Configuration

### 1. Antigravity / Gemini (`mcp_config.json`)

Add to `mcpServers` in `C:\Users\<YourUser>\.gemini\config\mcp_config.json`:

```json
{
  "mcpServers": {
    "originpro": {
      "command": "node",
      "args": [
        "C:\\path\\to\\Origin-Pro-mcp-codex\\dist\\index.js"
      ],
      "env": {
        "ORIGIN_MCP_WORKDIR": "C:\\path\\to\\your\\workspace"
      }
    }
  }
}
```

### 2. Codex (`codex.json` / MCP Settings)

```json
{
  "type": "stdio",
  "command": "node",
  "args": [
    "C:\\path\\to\\Origin-Pro-mcp-codex\\dist\\index.js"
  ],
  "env": {
    "ORIGIN_MCP_WORKDIR": "C:\\path\\to\\your\\workspace"
  }
}
```

### 3. Claude Desktop (`claude_desktop_config.json`)

Configure in `%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "originpro": {
      "command": "node",
      "args": [
        "C:\\path\\to\\Origin-Pro-mcp-codex\\dist\\index.js"
      ]
    }
  }
}
```

### 4. CCSwitch Configuration

```json
{
  "type": "stdio",
  "command": "node",
  "args": [
    "C:\\path\\to\\Origin-Pro-mcp-codex\\dist\\index.js"
  ],
  "env": {
    "ORIGIN_MCP_WORKDIR": "C:\\path\\to\\your\\workspace"
  }
}
```

## 🛠️ MCP Tools Overview (29 Tools)

### 1. Session & Lifecycle
| Tool | Description |
| :--- | :--- |
| `origin_status` | Check COM connection status, visibility mode, and tracked Origin host PID |
| `origin_connect` | Attach to an existing Origin instance or launch a new one |
| `origin_set_visible` | Set Origin window state (`show`, `hide`, `front`, `maximize`, `minimize`) |
| `origin_run` | Let Origin process queued automation tasks |
| `origin_exit` | Safely disconnect COM, close bridge, and clean up any lingering `Origin*.exe` process |

### 2. Project & Window Management
| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `origin_new_project` | None | Create a clean Origin project in active session |
| `origin_load_project` | `relativePath`, `readOnlyCopy` | Open an `.opju` file (`readOnlyCopy: true` creates an isolated temp copy, prunes old copies, and returns page summary) |
| `origin_save_project` | `relativePath`, `timeoutMs` | Save project to destination path (auto-creates directories) |
| `origin_list_pages` | None | List open workbooks (sheet/row/col counts), graphs (layer counts), matrices, and notes |

### 3. Worksheets & Data Transfer
| Tool | Key Parameters | Description |
| :--- | :--- | :--- |
| `origin_create_page` | `pageType`, `name`, `template` | Create window (`worksheet`, `graph`, `matrix`, `layout`, `notes`) |
| `origin_put_worksheet` | `worksheetRange`, `data`, `rowOffset`, `columnOffset`, `truncateRows`, `longNames`, `units`, `comments`, `designations` | Fast bulk write 2D array with integer precision retention, optional column truncation, and metadata |
| `origin_get_worksheet` | `worksheetRange`, `rowOffset`, `columnOffset`, `rowCount`, `columnCount` | Fast bounded/paged read with consistent trailing empty cell padding |
| `origin_import_file` | `worksheetRange`, `filePath`, `importMode`, `hasLongNames`, `renameBook`, `renameSheet`, `designations`, `longNames`, `units` | Import local CSV/TSV/TXT files directly via `impASC` and return updated row/column counts |

### 4. Plotting, Label Management, Inspection & Layer XML Formatting
| Tool | Key Parameters | Description |
| :--- | :--- | :--- |
| `origin_inspect_graph` | `graphName` | Read page dimensions, layers, axis limits/ticks, plot styles (`offsetY`, `dropLines`), and object bounding boxes (`dx`, `dy`, `bounds`) |
| `origin_format_layer_xml` | `graphName`, `layerIndex`, `action`, `sectionFilter`, `keepSections`, `patches`, `autoUngroup`, `batchTargets` | Inspect or batch-patch nested layer XML via PID-cached Origin C `GetFormat/ApplyFormat` |
| `origin_plot_xy` | `worksheetRange`, `xColumn`, `yColumns`, `plotType` | Create XY plots (`line`, `scatter`, `line_symbol`, `column`) with contiguous `1,2:N` multi-Y support |
| `origin_create_stacked_plot` | `worksheetRange`/`data`, `curves`, `cards`, `preset`, `xRange`, `normalize`, `lineWidth`, `fontSize`, `exportPath`, `widthPx` | End-to-end publication stacked XRD/spectroscopy plot (`minimal_arial_36`, 0–2 PDF cards, collision-free labels) |
| `origin_create_combo_chart` | `xColumn`, `columnYColumn`, `lineYColumn`, `columnColor`, `lineColor` | Generate column + line double-Y combo chart |
| `origin_create_publication_figure` | `data`, `theme`, `titles`, `exportPath`, `exportFormat`, `widthPx` | End-to-end: data insertion, dual-Y plot, journal styling, and high-res export |
| `origin_set_plot_style` | `graphName`, `layerIndex`, `plotIndex`, `color`, `lineWidth`, `symbolSize`, `fillColor`, `offsetX`, `offsetY`, `connectLine`, `dropLineVertical`, `dropLineColor`, `dropLineWidth`, `autoUngroup` | Configure plot color, line width, symbols, waterfall X/Y offsets, and vertical `DropLines` |
| `origin_set_axis_style` | `graphName`, `layerIndex`, `axis`, `title`, `from`, `to`, `majorTickIncrement`, `minorTicks`, `tickDirection`, `minorTickDirection`, `preserveBorder`, `fontName`, `fontSize`, `labelFontSize`, `tickLabelFontName`, `tickLabelBold`, `titleLinkToVars`, `showLabels`, `opposite`, `thickness` | Customize axis limits, border-preserving tick suppression, Arial/Times fonts, non-bold ticks, and custom titles |
| `origin_manage_labels` | `graphName`, `layerIndex`, `action`, `labels`, `names`, `prefix` | List, safely create/update (`upsert`, safe at negative Y), delete, or clear custom layer labels |
| `origin_apply_graph_theme` | `graphName`, `theme` | Apply journal color schemes (`nature`, `science`, `cell`, `journal`) |
| `origin_export_graph` | `relativePath`, `format`, `graphName`, `widthPx`, `timeoutMs` | High-res export (`png`, `pdf`, `tif`, `jpg`, `eps`, `bmp`, `emf`; raster supports `widthPx`) |

### 5. Low-Level LabTalk Access
| Tool | Description |
| :--- | :--- |
| `origin_execute_labtalk` | Execute LabTalk scripts with `perStatement` diagnostics, inline `returnVars`/`returnStrs`, modal `set` guard, and custom `timeoutMs` |
| `origin_get_ltvar` / `origin_set_ltvar` | Read / write numeric LabTalk variables |
| `origin_get_ltstr` / `origin_set_ltstr` | Read / write string LabTalk variables |

## 🧭 Recommended Workflow

For scientific publication plots, prefer composite high-level tools over raw LabTalk:

```mermaid
graph LR
    A[origin_connect] --> B[origin_create_publication_figure]
    B --> C[origin_set_axis_style / origin_set_plot_style]
    C --> D[origin_export_graph]
    D --> E[origin_save_project]
```

## 🔧 Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ORIGIN_MCP_WORKDIR` | Current directory | Workspace root for relative paths |
| `ORIGIN_MCP_TIMEOUT_MS` | `30000` | COM request timeout guard in milliseconds |
| `ORIGIN_MCP_POWERSHELL_PATH` | Auto-detected | Custom path to PowerShell executable |
| `ORIGIN_MCP_ALLOW_ABSOLUTE_PATHS` | `true` | Whether to allow cross-drive Windows absolute paths |

## 📄 License

This project is licensed under the [MIT License](LICENSE). Contributions, issues, and feature requests are welcome!
