# originpro-mcp

[中文](README.md) | English

An OriginPro MCP server for AI coding assistants (Antigravity, Codex, Claude Desktop, Cursor, etc.). It automates OriginLab OriginPro via its Windows COM Automation interface, enabling high-speed tabular data import, publication-grade scientific chart creation, multi-layer formatting, and lossless image/project export.

## 🌟 Key Features & Performance Highlights

- **Native COM SafeArray Fast-Path**: `origin_put_worksheet` and `origin_get_worksheet` transfer 2D SafeArrays (with `pwsh` Int64-to-double coercion, trailing-column padding, optional `truncateRows`, and column metadata).
- **Zombie-Free Process Tracking**: Captures spawned `Origin*.exe` (`-Embedding`) host PIDs on connect and enforces clean tree termination across timeouts, `SIGINT`/`SIGTERM`, and `origin_exit`.
- **Safe Template Reuse & Layer XML Patching**: `origin_load_project` supports `readOnlyCopy` isolation for master `.opju` templates; `origin_inspect_graph`, `origin_list_pages`, and `origin_format_layer_xml` inspect layout/axes/objects and apply surgical Origin C `GetFormat/ApplyFormat` XML updates (DropLines colors, minor tick directions, waterfall offsets) without manual `.c` management.
- **Modal-Dialog Guard & Per-Statement LabTalk**: Automatically injects `@N=1; @V=1; doc -s;`, blocks bare modal-triggering `set <dataset>` calls, and supports `perStatement` failure reporting plus inline `returnVars`/`returnStrs` readback.
- **Verified Plotting & High-Res Export**: Fixes LabTalk `layer.plotN.*`, `layer.x/y/y2.*`, `xb/yl/yr`, and `expgraph -sw` pixel-width (`widthPx`) export while preserving relative axis-title anchors.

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

## 🛠️ MCP Tools Overview (26 Tools)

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
| `origin_load_project` | `relativePath`, `readOnlyCopy` | Open an `.opju` file (set `readOnlyCopy: true` to protect templates; returns open page summary) |
| `origin_save_project` | `relativePath`, `timeoutMs` | Save project to destination path (auto-creates directories) |
| `origin_list_pages` | None | List open workbooks (sheet/row/col counts), graphs (layer counts), matrices, and notes |

### 3. Worksheets & Data Transfer
| Tool | Key Parameters | Description |
| :--- | :--- | :--- |
| `origin_create_page` | `pageType`, `name`, `template` | Create window (`worksheet`, `graph`, `matrix`, `layout`, `notes`) |
| `origin_put_worksheet` | `worksheetRange`, `data`, `rowOffset`, `columnOffset`, `truncateRows`, `longNames`, `units`, `comments`, `designations` | Fast bulk write 2D array with integer precision retention, optional column truncation, and metadata |
| `origin_get_worksheet` | `worksheetRange`, `rowOffset`, `columnOffset`, `rowCount`, `columnCount` | Fast bounded read with consistent trailing empty cell padding |

### 4. Plotting, Graph Inspection & Layer XML Formatting
| Tool | Key Parameters | Description |
| :--- | :--- | :--- |
| `origin_inspect_graph` | `graphName` | Read page dimensions, layers, axis limits/ticks, plot styles, and labels/legends in one call |
| `origin_format_layer_xml` | `graphName`, `layerIndex`, `action`, `sectionFilter`, `keepSections`, `patches` | Inspect or surgically patch nested layer XML via Origin C `GetFormat/ApplyFormat` |
| `origin_plot_xy` | `worksheetRange`, `xColumn`, `yColumns`, `plotType` | Create standard XY plots (`line`, `scatter`, `line_symbol`, `column`) |
| `origin_create_combo_chart` | `xColumn`, `columnYColumn`, `lineYColumn`, `columnColor`, `lineColor` | Generate column + line double-Y combo chart |
| `origin_create_publication_figure` | `data`, `theme`, `titles`, `exportPath`, `exportFormat`, `widthPx` | End-to-end: data insertion, dual-Y plot, journal styling, and high-res export |
| `origin_set_plot_style` | `graphName`, `layerIndex`, `plotIndex`, `color`, `lineWidth`, `symbolSize`, `fillColor` | Set plot color, point line width (`pt`), and symbol size |
| `origin_set_axis_style` | `graphName`, `layerIndex`, `axis`, `title`, `from`, `to`, `majorTickIncrement`, `minorTicks`, `tickDirection`, `fontName`, `fontSize`, `labelFontSize`, `bold`, `showLabels`, `opposite`, `thickness` | Customize axis range, tick direction (`in/out/both/none`), frame/opposite lines, fonts, and titles |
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
