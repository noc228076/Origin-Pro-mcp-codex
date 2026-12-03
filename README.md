# originpro-mcp

中文 | [English](README-en.md)

适用于 AI 编程助手（Antigravity、Codex、Claude Desktop、Cursor 等）的 OriginPro MCP 服务。通过 Windows COM 自动化接口无缝驱动 OriginLab OriginPro，实现实验数据批量导入、顶刊发表级图表绘制、多图层样式精修与图片/工程导出。

## 🌟 核心特性与性能优势（v0.4.0）

- **一键堆叠光谱 / XRD 绘图器 (`origin_create_stacked_plot`)**：内置 `minimal_arial_36` 顶刊规范（Arial 36 pt 非加粗、线宽 3、去次刻度但保四边框、自动多曲线归一化叠放、支持 0–2 张 PDF 标准卡片垂线图层、防碰撞谷区智能标注与 2400 px 导出）。
- **直接文件导入与安全文本标签管理**：`origin_import_file` 通过 LabTalk `impASC` 直导 CSV/TSV/TXT 大文件（免去万级 JSON 往返）；`origin_manage_labels` 支持列表/更新/删除/按前缀清理，并规避负数 Y 坐标 `label -a -y` 参数误判陷阱。
- **Origin C XML 编译缓存与批量解组精修**：`origin_format_layer_xml` 按 Origin 进程 PID 缓存 Origin C XML 辅助函数编译，支持 `autoUngroup` 自动解组 `<Groups>` 及 `batchTargets` 多页/多图层批量补丁；`origin_set_plot_style` 与 `origin_set_axis_style` 原生支持 `DropLines`、`Offset/Y`、Arial 字体 ID、非加粗刻度数值与独立去次刻度。
- **连字符窗口与 COM 自愈防呆**：自动为含连字符/空格/中文的图名（如 `"Graph-01A"`）与工作簿加引号转义；增强 `Get-OriginApp` 断连自愈、`stdin` 意外断开自动清理及 `readOnlyCopy` 临时副本回收。
- **Native COM 矩阵高速通道**：`origin_put_worksheet` 与 `origin_get_worksheet` 底层采用二维 COM SafeArray 数组传输（修复多维数组拆包与 `pwsh` 整型转双精度问题，支持 `truncateRows`、空尾列填充与列头元数据）。
- **防僵尸进程安全回收**：启动 `Origin.ApplicationSI` 时自动快照并精确追踪宿主 `Origin64.exe` (`-Embedding`) PID，超时熔断、`SIGINT`/`SIGTERM`/`stdin` 断开与 `origin_exit` 均确保彻底回收。
- **非交互与模态弹窗拦截**：自动注入 `@N=1; @V=1; doc -s;`，拦截裸 `set <dataset>;` 弹窗挂死命令，支持 `for(...){...}` 循环块切分、`perStatement` 逐句诊断与内联变量回读。
- **全路径支持与高清导出**：支持 Windows 绝对路径（含跨盘符）与反斜杠安全转义；修复多 Y 列连续区间绘图（`1,2:5`）与 `expgraph -sw` 像素宽导出（`widthPx`）。

## 前置条件

- **操作系统**：Windows（Origin COM Automation 仅支持 Windows）。
- **OriginLab OriginPro**：已安装并正常激活（推荐 Origin 2021 及以上版本）。
- **Node.js**：Node.js 20 或更高版本。

## 📦 安装与部署

### 方式一：从 GitHub 直接安装（推荐）

```powershell
npm install -g github:noc228076/Origin-Pro-mcp-codex
```

安装后即可在任意终端直接使用全局命令：

```powershell
originpro-mcp
```

### 方式二：从本地源码编译

```powershell
git clone https://github.com/noc228076/Origin-Pro-mcp-codex.git
cd Origin-Pro-mcp-codex
npm install
npm run build
npm link
```

## ⚙️ 客户端接入配置

### 1. Antigravity / Gemini (`mcp_config.json`)

在 `C:\Users\<YourUser>\.gemini\config\mcp_config.json` 的 `mcpServers` 中添加：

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

> 若已执行 `npm install -g` 或 `npm link`，亦可直接使用 `"command": "originpro-mcp"`。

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

在 `%APPDATA%\Claude\claude_desktop_config.json` 中配置：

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

### 4. CCSwitch 配置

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

## 🛠️ MCP 工具清单 (29 个工具)

### 1. 连接与生命周期
| 工具名称 | 描述 |
| :--- | :--- |
| `origin_status` | 查看当前 OriginPro COM 连接状态、窗口模式与已追踪 Origin 进程 PID |
| `origin_connect` | 连接到现有的 Origin 实例或启动新实例（支持设置可见模式） |
| `origin_set_visible` | 设置 Origin 窗口显示状态（`show`, `hide`, `front`, `maximize`, `minimize`） |
| `origin_run` | 促使 Origin 处理挂起的自动化排队任务 |
| `origin_exit` | 安全断开 COM 连接、关闭后台桥接并确保清理残留 `Origin*.exe` 进程树 |

### 2. 工程与窗口管理
| 工具名称 | 参数 | 描述 |
| :--- | :--- | :--- |
| `origin_new_project` | 无 | 在当前会话中新建空白 Origin 工程 |
| `origin_load_project` | `relativePath`, `readOnlyCopy` | 打开已有 `.opju` 工程（`readOnlyCopy: true` 加载隔离副本，自动清理过期副本，并返回窗口页面清单） |
| `origin_save_project` | `relativePath`, `timeoutMs` | 保存当前工程至指定路径（自动递归创建父目录） |
| `origin_list_pages` | 无 | 列出当前工程所有已打开的工作簿（含行列统计）、图形（含图层数）、矩阵与笔记页 |

### 3. 工作表与数据操作
| 工具名称 | 关键参数 | 描述 |
| :--- | :--- | :--- |
| `origin_create_page` | `pageType`, `name`, `template` | 创建新窗口（工作表 `worksheet`、图形 `graph`、矩阵 `matrix` 等） |
| `origin_put_worksheet` | `worksheetRange`, `data`, `rowOffset`, `columnOffset`, `truncateRows`, `longNames`, `units`, `comments`, `designations` | 将二维数据批量高速写入工作表，支持整型高精度保留、尾部清零截断与列元数据 |
| `origin_get_worksheet` | `worksheetRange`, `rowOffset`, `columnOffset`, `rowCount`, `columnCount` | 高速读取工作表指定范围数据（空尾列自动对齐填充，支持大表分页/指定 `rowCount` 读取） |
| `origin_import_file` | `worksheetRange`, `filePath`, `importMode`, `hasLongNames`, `renameBook`, `renameSheet`, `designations`, `longNames`, `units` | 通过 `impASC` 直接将本地 CSV/TSV/TXT 数据文件导入工作表并返回实时行列数 |

### 4. 绘图、标注、结构检查与 XML 精修
| 工具名称 | 关键参数 | 描述 |
| :--- | :--- | :--- |
| `origin_inspect_graph` | `graphName` | 一键读取图形窗口尺寸、各图层范围/刻度、曲线列表（颜色/线宽/偏移/垂线）与文本标签/边界包围盒 (`dx`, `dy`, `bounds`) |
| `origin_format_layer_xml` | `graphName`, `layerIndex`, `action`, `sectionFilter`, `keepSections`, `patches`, `autoUngroup`, `batchTargets` | 基于 Origin C `GetFormat/ApplyFormat` 读取或批量精准补丁修改图层 XML（带 PID 级 OC 编译缓存与自动解组） |
| `origin_plot_xy` | `worksheetRange`, `xColumn`, `yColumns`, `plotType` | 基于数据列生成标准 XY 图表（自动转换多 Y 连续列 `1,2:5`） |
| `origin_create_stacked_plot` | `worksheetRange`/`data`, `curves`, `cards`, `preset`, `xRange`, `normalize`, `lineWidth`, `fontSize`, `exportPath`, `widthPx` | 一键绘制发表级堆叠光谱/XRD 图（`minimal_arial_36`、0–2 张底部分隔卡片图层与防碰撞自动标注） |
| `origin_create_combo_chart` | `xColumn`, `columnYColumn`, `lineYColumn`, `columnColor`, `lineColor` | 一键生成柱状图+折线图双 Y 轴组合图 |
| `origin_create_publication_figure` | `data`, `theme`, `titles`, `exportPath`, `exportFormat`, `widthPx` | 全自动端到端：从数据导入、双 Y 轴绘图、套用期刊主题到高清导出 |
| `origin_set_plot_style` | `graphName`, `layerIndex`, `plotIndex`, `color`, `lineWidth`, `symbolSize`, `fillColor`, `offsetX`, `offsetY`, `connectLine`, `dropLineVertical`, `dropLineColor`, `dropLineWidth`, `autoUngroup` | 微调曲线颜色/线宽/符号、垂直瀑布偏移与垂线 (`DropLines`) 样式 |
| `origin_set_axis_style` | `graphName`, `layerIndex`, `axis`, `title`, `from`, `to`, `majorTickIncrement`, `minorTicks`, `tickDirection`, `minorTickDirection`, `preserveBorder`, `fontName`, `fontSize`, `labelFontSize`, `tickLabelFontName`, `tickLabelBold`, `titleLinkToVars`, `showLabels`, `opposite`, `thickness` | 精确调节 X / Y / Y2 轴范围、无刻度边框保留、主/次刻度独立开关、Arial/Times 字体 ID、非加粗刻度数字与标题解绑 |
| `origin_manage_labels` | `graphName`, `layerIndex`, `action`, `labels`, `names`, `prefix` | 查询 (`list`)、安全创建/更新 (`upsert`，规避负坐标标志陷阱)、删除 (`delete`) 与前缀清理 (`clear_prefix`) 图层文本标注 |
| `origin_apply_graph_theme` | `graphName`, `theme` | 一键应用学术期刊配色方案（`nature`, `science`, `cell`, `journal`） |
| `origin_export_graph` | `relativePath`, `format`, `graphName`, `widthPx`, `timeoutMs` | 高清导出图表（支持 `png`, `pdf`, `tif`, `jpg`, `eps`, `bmp`, `emf`，栅格图支持 `widthPx`） |

### 5. 底层 LabTalk 交互
| 工具名称 | 描述 |
| :--- | :--- |
| `origin_execute_labtalk` | 执行 LabTalk 脚本；支持 `perStatement` 逐句定位失败命令、`returnVars`/`returnStrs` 内联回读、裸 `set` 弹窗安全拦截与 `timeoutMs` |
| `origin_get_ltvar` / `origin_set_ltvar` | 读取 / 设置 Origin 数值型变量 |
| `origin_get_ltstr` / `origin_set_ltstr` | 读取 / 设置 Origin 字符串变量 |

## 🧭 推荐调用工作流

对于科研绘图任务，推荐优先使用封装好的高级工具组合，无需手写繁琐的底层 LabTalk：

```mermaid
graph LR
    A[origin_connect] --> B[origin_create_publication_figure]
    B --> C[origin_set_axis_style / origin_set_plot_style]
    C --> D[origin_export_graph]
    D --> E[origin_save_project]
```

## 🔧 环境变量说明

| 环境变量 | 默认值 | 作用说明 |
| :--- | :--- | :--- |
| `ORIGIN_MCP_WORKDIR` | 当前目录 | 相对路径解析的工作根目录 |
| `ORIGIN_MCP_TIMEOUT_MS` | `30000` | 单次 COM 调用的安全超时（毫秒） |
| `ORIGIN_MCP_POWERSHELL_PATH` | 自动探测 | 自定义 PowerShell 可执行程序绝对路径 |
| `ORIGIN_MCP_ALLOW_ABSOLUTE_PATHS` | `true` | 是否允许直接传递跨盘符的绝对路径 |

## 📄 开源许可

本项目基于 [MIT 许可证](LICENSE) 开源。欢迎提交 Issue 与 PR 共同完善！
