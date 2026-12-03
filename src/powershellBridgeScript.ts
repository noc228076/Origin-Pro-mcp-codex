export const originPowerShellBridgeScript = String.raw`
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$script:origin = $null
$script:originPid = 0
$script:xmlHelperCompiledPid = 0
$script:xmlHelperFilePath = $null

function Get-OriginProcessSnapshot {
  try {
    return @(Get-CimInstance Win32_Process -Filter "Name LIKE 'Origin%.exe'" -ErrorAction SilentlyContinue |
      Select-Object ProcessId, Name, CommandLine)
  } catch {
    try {
      return @(Get-Process -ErrorAction SilentlyContinue |
        Where-Object { $_.ProcessName -match '^Origin' } |
        ForEach-Object { [pscustomobject]@{ ProcessId = $_.Id; Name = ($_.ProcessName + '.exe'); CommandLine = '' } })
    } catch {
      return @()
    }
  }
}

function Resolve-SpawnedOriginPid {
  param(
    [AllowNull()] $BeforeProcesses,
    [AllowNull()] $Origin
  )

  $beforeIds = @{}
  foreach ($proc in @($BeforeProcesses)) {
    if ($null -ne $proc -and $proc.ProcessId) {
      $beforeIds[[int]$proc.ProcessId] = $true
    }
  }

  $afterProcs = Get-OriginProcessSnapshot
  $newProcs = @($afterProcs | Where-Object { -not $beforeIds.ContainsKey([int]$_.ProcessId) })
  $embeddingNew = @($newProcs | Where-Object { ([string]$_.CommandLine) -match '-Embedding' })
  if ($embeddingNew.Count -eq 1) {
    return [int]$embeddingNew[0].ProcessId
  }
  if ($newProcs.Count -eq 1) {
    return [int]$newProcs[0].ProcessId
  }

  if ($null -ne $Origin) {
    try {
      $pidVal = Get-ComIndexedProperty -Target $Origin -Name "LTVar" -Arguments @("@PID")
      if ($null -ne $pidVal -and [int]$pidVal -gt 0) {
        return [int]$pidVal
      }
    } catch {}
  }

  $embeddingAny = @($afterProcs | Where-Object { ([string]$_.CommandLine) -match '-Embedding' })
  if ($embeddingAny.Count -eq 1) {
    return [int]$embeddingAny[0].ProcessId
  }

  return 0
}

function Cleanup-Origin {
  $targetPid = $script:originPid
  if ($null -ne $script:origin) {
    try {
      $null = $script:origin.Execute("@N=1; @V=1; doc -s;")
    } catch {}
    try {
      $script:origin.Exit()
    } catch {}
    try {
      [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($script:origin)
    } catch {}
    $script:origin = $null
  }

  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()

  if ($targetPid -gt 0) {
    try {
      $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
      if ($null -ne $proc -and -not $proc.HasExited -and $proc.ProcessName -match '^Origin') {
        $waitLimit = 20
        while ($waitLimit -gt 0 -and -not $proc.HasExited) {
          Start-Sleep -Milliseconds 100
          $waitLimit--
        }
        if (-not $proc.HasExited) {
          Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
        }
      }
    } catch {}
  }
  $script:originPid = 0
  $script:xmlHelperCompiledPid = 0
  if ($script:xmlHelperFilePath) {
    try {
      Remove-Item -LiteralPath $script:xmlHelperFilePath -Force -ErrorAction SilentlyContinue
    } catch {}
    $script:xmlHelperFilePath = $null
  }
}

function ConvertTo-BridgeJson {
  param([Parameter(Mandatory = $true)] $Value)
  return ($Value | ConvertTo-Json -Depth 100 -Compress)
}

function Write-BridgeResponse {
  param(
    [Parameter(Mandatory = $true)] [long] $Id,
    $Result,
    [string] $ErrorMessage
  )

  if ($ErrorMessage) {
    $payload = @{ id = $Id; ok = $false; error = $ErrorMessage }
  } else {
    $payload = @{ id = $Id; ok = $true; result = $Result }
  }

  [Console]::Out.WriteLine((ConvertTo-BridgeJson $payload))
  [Console]::Out.Flush()
}

function Get-OriginApp {
  if ($null -ne $script:origin) {
    $alive = $false
    try {
      $null = $script:origin.Visible
      $alive = $true
    } catch {
      $alive = $false
    }
    if (-not $alive) {
      Cleanup-Origin
    }
  }
  if ($null -eq $script:origin) {
    $beforeProcs = Get-OriginProcessSnapshot
    $script:origin = New-Object -ComObject Origin.ApplicationSI
    $script:xmlHelperCompiledPid = 0
    try {
      $null = $script:origin.Execute("@N=1; @V=1; doc -s;")
    } catch {}
    $script:originPid = Resolve-SpawnedOriginPid -BeforeProcesses $beforeProcs -Origin $script:origin
  }
  return $script:origin
}

function Get-ComIndexedProperty {
  param(
    [Parameter(Mandatory = $true)] $Target,
    [Parameter(Mandatory = $true)] [string] $Name,
    [Parameter(Mandatory = $true)] [object[]] $Arguments
  )

  return $Target.GetType().InvokeMember(
    $Name,
    [System.Reflection.BindingFlags]::GetProperty,
    $null,
    $Target,
    $Arguments
  )
}

function Set-ComIndexedProperty {
  param(
    [Parameter(Mandatory = $true)] $Target,
    [Parameter(Mandatory = $true)] [string] $Name,
    [Parameter(Mandatory = $true)] [object[]] $Arguments
  )

  return $Target.GetType().InvokeMember(
    $Name,
    [System.Reflection.BindingFlags]::SetProperty,
    $null,
    $Target,
    $Arguments
  )
}

function Get-SafeLtStr {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [Parameter(Mandatory = $true)] [string] $Name
  )

  try {
    $val = Get-ComIndexedProperty -Target $Origin -Name "LTStr" -Arguments @($Name)
    if ($null -eq $val) { return "" }
    return [string]$val
  } catch {
    return ""
  }
}

function Get-SafeLtVar {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [Parameter(Mandatory = $true)] [string] $Name
  )

  try {
    $val = Get-ComIndexedProperty -Target $Origin -Name "LTVar" -Arguments @($Name)
    if ($null -eq $val) { return $null }
    if ($val -is [double]) {
      if ([double]::IsNaN($val) -or [double]::IsInfinity($val) -or $val -eq -1.23456789E-300) {
        return $null
      }
    }
    return $val
  } catch {
    return $null
  }
}

function Read-OriginVariableBundle {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [AllowNull()] $ReturnVars,
    [AllowNull()] $ReturnStrs
  )

  $vars = @{}
  foreach ($varName in @($ReturnVars)) {
    if ($varName -and ([string]$varName).Trim().Length -gt 0) {
      $key = ([string]$varName).Trim()
      $vars[$key] = Get-SafeLtVar -Origin $Origin -Name $key
    }
  }

  $strs = @{}
  foreach ($strName in @($ReturnStrs)) {
    if ($strName -and ([string]$strName).Trim().Length -gt 0) {
      $key = ([string]$strName).Trim()
      $strs[$key] = Get-SafeLtStr -Origin $Origin -Name $key
    }
  }

  return @{ vars = $vars; strs = $strs }
}

function ConvertTo-OriginComCell {
  param([AllowNull()] $Value)

  if ($null -eq $Value) {
    return ""
  }
  if ($Value -is [bool]) {
    return $(if ($Value) { [double]1.0 } else { [double]0.0 })
  }
  # pwsh parses JSON integers as [long]/[int], which Origin COM PutWorksheet rejects as VT_I8 missing.
  if (
    $Value -is [byte] -or $Value -is [sbyte] -or
    $Value -is [int16] -or $Value -is [uint16] -or
    $Value -is [int] -or $Value -is [uint32] -or
    $Value -is [long] -or $Value -is [uint64] -or
    $Value -is [single] -or $Value -is [decimal] -or
    $Value -is [double]
  ) {
    $dbl = [double]$Value
    if ([double]::IsNaN($dbl) -or [double]::IsInfinity($dbl)) {
      return ""
    }
    return $dbl
  }
  return [string]$Value
}

function ConvertFrom-WorksheetJson {
  param([AllowNull()] $Rows)

  if ($null -eq $Rows) {
    return @()
  }

  $Rows = @($Rows)
  $rowCount = $Rows.Count
  if ($rowCount -eq 0) {
    return @()
  }

  $firstRow = @($Rows[0])
  $columnCount = $firstRow.Count
  $matrix = New-Object "object[,]" $rowCount, $columnCount

  for ($row = 0; $row -lt $rowCount; $row++) {
    $currentRow = @($Rows[$row])
    for ($column = 0; $column -lt $columnCount; $column++) {
      $matrix[$row, $column] = ConvertTo-OriginComCell $currentRow[$column]
    }
  }

  return ,$matrix
}

function ConvertTo-LabTalkStringLiteral {
  param([AllowNull()] $Value)

  if ($null -eq $Value) {
    return '""'
  }

  $text = [string]$Value
  $text = $text.Replace('\', '\\').Replace('"', '\"')
  return '"' + $text + '"'
}

function Format-LabTalkWindowName {
  param([AllowNull()] [string] $Value)
  if (-not $Value) { return "" }
  $trimmed = $Value.Trim()
  if ($trimmed -match '^[A-Za-z0-9_]+$') {
    return $trimmed
  }
  return (ConvertTo-LabTalkStringLiteral $trimmed)
}

function ConvertTo-LabTalkNumberLiteral {
  param([Parameter(Mandatory = $true)] $Value)

  return [System.Convert]::ToString($Value, [System.Globalization.CultureInfo]::InvariantCulture)
}

function Get-WorksheetTargetScript {
  param([Parameter(Mandatory = $true)] [string] $WorksheetRange)

  $range = $WorksheetRange.Trim()
  if ($range -match '^\[([^\]]+)\]([^!]*)!?') {
    $book = $Matches[1]
    $sheet = $Matches[2]
    $script = "win -a " + (Format-LabTalkWindowName $book) + ";"
    if ($sheet -and $sheet.Length -gt 0) {
      if ($sheet -match '^\d+$') {
        $script += "page.active=" + $sheet + ";"
      } else {
        $script += "page.active$=" + (ConvertTo-LabTalkStringLiteral $sheet) + ";"
      }
    }
    return $script
  }

  return ""
}

function Set-WorksheetColumnMetadata {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [Parameter(Mandatory = $true)] [string] $WorksheetRange,
    [Parameter(Mandatory = $true)] [int] $ColumnOffset,
    [AllowNull()] $LongNames,
    [AllowNull()] $Units,
    [AllowNull()] $Comments,
    [AllowNull()] $Designations
  )

  $desigMap = @{ "Y" = 1; "L" = 2; "E" = 3; "X" = 4; "M" = 5; "Z" = 6 }
  $script = "@N=1; @V=1; " + (Get-WorksheetTargetScript $WorksheetRange)
  $hasCmd = $false

  $lnArr = @($LongNames)
  for ($i = 0; $i -lt $lnArr.Count; $i++) {
    if ($null -ne $lnArr[$i]) {
      $c1 = $ColumnOffset + $i + 1
      $script += "col($c1)[L]$=" + (ConvertTo-LabTalkStringLiteral $lnArr[$i]) + ";"
      $hasCmd = $true
    }
  }

  $unArr = @($Units)
  for ($i = 0; $i -lt $unArr.Count; $i++) {
    if ($null -ne $unArr[$i]) {
      $c1 = $ColumnOffset + $i + 1
      $script += "col($c1)[U]$=" + (ConvertTo-LabTalkStringLiteral $unArr[$i]) + ";"
      $hasCmd = $true
    }
  }

  $cmArr = @($Comments)
  for ($i = 0; $i -lt $cmArr.Count; $i++) {
    if ($null -ne $cmArr[$i]) {
      $c1 = $ColumnOffset + $i + 1
      $script += "col($c1)[C]$=" + (ConvertTo-LabTalkStringLiteral $cmArr[$i]) + ";"
      $hasCmd = $true
    }
  }

  $dgArr = @($Designations)
  for ($i = 0; $i -lt $dgArr.Count; $i++) {
    if ($null -ne $dgArr[$i]) {
      $codeKey = ([string]$dgArr[$i]).Trim().ToUpperInvariant()
      if ($desigMap.ContainsKey($codeKey)) {
        $c1 = $ColumnOffset + $i + 1
        $script += "wks.col$c1.type=" + $desigMap[$codeKey] + ";"
        $hasCmd = $true
      }
    }
  }

  if ($hasCmd) {
    $null = $Origin.Execute($script)
  }
}

function Set-OriginWorksheetCells {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [Parameter(Mandatory = $true)] [string] $WorksheetRange,
    [AllowNull()] $Rows,
    [Parameter(Mandatory = $true)] [int] $RowOffset,
    [Parameter(Mandatory = $true)] [int] $ColumnOffset,
    [bool] $TruncateRows = $false,
    [AllowNull()] $LongNames = $null,
    [AllowNull()] $Units = $null,
    [AllowNull()] $Comments = $null,
    [AllowNull()] $Designations = $null
  )

  $targetPrefix = "@N=1; @V=1; " + (Get-WorksheetTargetScript $WorksheetRange)

  if ($null -eq $Rows -or $Rows.Count -eq 0) {
    if ($TruncateRows) {
      $null = $Origin.Execute($targetPrefix + "wks.nRows=" + $RowOffset + ";")
    }
    Set-WorksheetColumnMetadata -Origin $Origin -WorksheetRange $WorksheetRange -ColumnOffset $ColumnOffset -LongNames $LongNames -Units $Units -Comments $Comments -Designations $Designations
    return $true
  }

  $rowCount = $Rows.Count
  $columnCount = (@($Rows[0])).Count
  $writtenOk = $false

  $null = $Origin.Execute(
    $targetPrefix +
    "wks.nCols=max(wks.nCols," + ($ColumnOffset + $columnCount) + ");" +
    "wks.nRows=max(wks.nRows," + ($RowOffset + $rowCount) + ");"
  )

  try {
    $matrix = ConvertFrom-WorksheetJson $Rows
    $success = $Origin.PutWorksheet($WorksheetRange, $matrix, $RowOffset, $ColumnOffset)
    if ($success) {
      $writtenOk = $true
    }
  } catch {}

  if (-not $writtenOk) {
    $script = $targetPrefix
    for ($row = 0; $row -lt $rowCount; $row++) {
      for ($column = 0; $column -lt $columnCount; $column++) {
        $targetRow = $RowOffset + $row + 1
        $targetColumn = $ColumnOffset + $column + 1
        $value = $Rows[$row][$column]

        if ($null -eq $value -or $value -is [string]) {
          $script += "wcol(" + $targetColumn + ")[" + $targetRow + "]$=" + (ConvertTo-LabTalkStringLiteral $value) + ";"
        } elseif ($value -is [bool]) {
          $script += "wcol(" + $targetColumn + ")[" + $targetRow + "]=" + $(if ($value) { "1" } else { "0" }) + ";"
        } else {
          $script += "wcol(" + $targetColumn + ")[" + $targetRow + "]=" + (ConvertTo-LabTalkNumberLiteral $value) + ";"
        }
      }
    }
    $writtenOk = [bool]($Origin.Execute($script))
  }

  if ($writtenOk -and $TruncateRows) {
    $newLen = $RowOffset + $rowCount
    $truncScript = $targetPrefix
    for ($c = 0; $c -lt $columnCount; $c++) {
      $col1 = $ColumnOffset + $c + 1
      $truncScript += "wks.col$col1.nRows=$newLen;"
    }
    $null = $Origin.Execute($truncScript)
  }

  Set-WorksheetColumnMetadata -Origin $Origin -WorksheetRange $WorksheetRange -ColumnOffset $ColumnOffset -LongNames $LongNames -Units $Units -Comments $Comments -Designations $Designations

  return $writtenOk
}

function Read-OriginWorksheetCells {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [Parameter(Mandatory = $true)] [string] $WorksheetRange,
    [Parameter(Mandatory = $true)] [int] $RowOffset,
    [Parameter(Mandatory = $true)] [int] $ColumnOffset,
    [AllowNull()] $RowCount,
    [AllowNull()] $ColumnCount
  )

  $targetScript = Get-WorksheetTargetScript $WorksheetRange
  if ($targetScript.Length -gt 0) {
    $null = $Origin.Execute("@N=1; @V=1; " + $targetScript)
  }

  $actualRows = [int](Get-ComIndexedProperty -Target $Origin -Name "LTVar" -Arguments @("wks.nRows"))
  $actualColumns = [int](Get-ComIndexedProperty -Target $Origin -Name "LTVar" -Arguments @("wks.nCols"))

  $maxAllowedRows = if ($null -ne $RowCount) { 50000 } else { 1000 }
  $requestedRows = if ($null -ne $RowCount) { [int]$RowCount } else { [Math]::Max(0, $actualRows - $RowOffset) }
  $requestedColumns = if ($null -ne $ColumnCount) { [int]$ColumnCount } else { [Math]::Max(0, $actualColumns - $ColumnOffset) }
  $readRows = [Math]::Min($requestedRows, [Math]::Min($maxAllowedRows, [Math]::Max(0, $actualRows - $RowOffset)))
  $readColumns = [Math]::Min($requestedColumns, [Math]::Min(100, [Math]::Max(0, $actualColumns - $ColumnOffset)))

  if ($readRows -le 0 -or $readColumns -le 0) {
    return @{
      data = @()
      rowCount = 0
      columnCount = 0
      actualRowCount = $actualRows
      actualColumnCount = $actualColumns
      truncated = $false
    }
  }

  # Fast path: Native COM GetWorksheet, padded symmetrically when Origin trims trailing blank cells
  try {
    $raw = $Origin.GetWorksheet($WorksheetRange)
    if ($null -ne $raw -and $raw.Rank -eq 2) {
      $l0 = $raw.GetLowerBound(0)
      $u0 = $raw.GetUpperBound(0)
      $l1 = $raw.GetLowerBound(1)
      $u1 = $raw.GetUpperBound(1)
      $totalRows = $u0 - $l0 + 1
      $totalCols = $u1 - $l1 + 1

      $rows = @()
      for ($rOff = 0; $rOff -lt $readRows; $rOff++) {
        $rIdx = $l0 + $RowOffset + $rOff
        $items = @()
        for ($cOff = 0; $cOff -lt $readColumns; $cOff++) {
          $cIdx = $l1 + $ColumnOffset + $cOff
          if ($rIdx -le $u0 -and $cIdx -le $u1) {
            $val = $raw.GetValue($rIdx, $cIdx)
            if ($null -eq $val -or $val -eq -1.23456789E-300) {
              $items += $null
            } elseif ($val -is [double] -and [double]::IsNaN($val)) {
              $items += $null
            } else {
              $items += $val
            }
          } else {
            $items += $null
          }
        }
        $rows += ,$items
      }

      return @{
        data = $rows
        rowCount = $rows.Count
        columnCount = $readColumns
        actualRowCount = [Math]::Max($actualRows, $totalRows)
        actualColumnCount = [Math]::Max($actualColumns, $totalCols)
        truncated = (([Math]::Max(0, $actualRows - $RowOffset) -gt $readRows) -or ([Math]::Max(0, $actualColumns - $ColumnOffset) -gt $readColumns))
      }
    }
  } catch {}

  # Fallback: cell-by-cell loop
  $rows = @()
  for ($row = 0; $row -lt $readRows; $row++) {
    $items = @()
    $targetRow = $RowOffset + $row + 1
    for ($column = 0; $column -lt $readColumns; $column++) {
      $targetColumn = $ColumnOffset + $column + 1
      $textName = "__mcp_cell_text"
      $numberName = "__mcp_cell_number"
      $null = $Origin.Execute($textName + "$=wcol(" + $targetColumn + ")[" + $targetRow + "]$;")
      $textValue = Get-SafeLtStr -Origin $Origin -Name $textName

      if ($textValue -and $textValue.Length -gt 0) {
        $parsedNumber = 0.0
        if ([double]::TryParse($textValue, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$parsedNumber)) {
          $items += $parsedNumber
        } else {
          $items += $textValue
        }
      } else {
        $null = $Origin.Execute($numberName + "=wcol(" + $targetColumn + ")[" + $targetRow + "];")
        $numberValue = Get-ComIndexedProperty -Target $Origin -Name "LTVar" -Arguments @($numberName)
        if ($numberValue -eq -1.23456789E-300) {
          $items += $null
        } else {
          $items += $numberValue
        }
      }
    }
    $rows += ,$items
  }

  return @{
    data = $rows
    rowCount = $readRows
    columnCount = $readColumns
    actualRowCount = $actualRows
    actualColumnCount = $actualColumns
    truncated = (([Math]::Max(0, $actualRows - $RowOffset) -gt $readRows) -or ([Math]::Max(0, $actualColumns - $ColumnOffset) -gt $readColumns))
  }
}

function Get-OriginPagesSummary {
  param([Parameter(Mandatory = $true)] $Origin)

  $null = $Origin.Execute(
    '@N=1; @V=1; string __mcp_pgs$=""; ' +
    'doc -e W { string __pn$="%H"; __mcp_pgs$="%(__mcp_pgs$)W:%(__pn$)|"; }; ' +
    'doc -e G { string __pn$="%H"; __mcp_pgs$="%(__mcp_pgs$)G:%(__pn$)|"; }; ' +
    'doc -e M { string __pn$="%H"; __mcp_pgs$="%(__mcp_pgs$)M:%(__pn$)|"; }; ' +
    'doc -e N { string __pn$="%H"; __mcp_pgs$="%(__mcp_pgs$)N:%(__pn$)|"; };'
  )
  $rawList = Get-SafeLtStr -Origin $Origin -Name "__mcp_pgs"

  $tokens = @($rawList -split '\|')
  try {
    $searchText = [string]$Origin.ProjectSearch('', 0)
    foreach ($line in ($searchText -split "\r?\n")) {
      if ($line -match 'GraphPage:\s*\[([^\]]+)\]') {
        $tokens += ('G:' + $Matches[1].Trim())
      } elseif ($line -match 'Column:\s*\[([^\]]+)\]') {
        $tokens += ('W:' + $Matches[1].Trim())
      } elseif ($line -match 'Matrix(?:Page)?:\s*\[([^\]]+)\]') {
        $tokens += ('M:' + $Matches[1].Trim())
      } elseif ($line -match 'Note(?:Page|s)?:\s*\[([^\]]+)\]') {
        $tokens += ('N:' + $Matches[1].Trim())
      }
    }
  } catch {}

  $seen = @{}
  $workbooks = @()
  $graphs = @()
  $matrices = @()
  $notes = @()

  foreach ($token in $tokens) {
    if (-not $token -or $token.IndexOf(':') -lt 1) { continue }
    $kind = $token.Substring(0, 1)
    $name = $token.Substring(2).Trim()
    if (-not $name -or $seen.ContainsKey($token)) { continue }
    $seen[$token] = $true

    if ($kind -eq 'W') {
      $safeId = Format-LabTalkWindowName $name
      $null = $Origin.Execute("win -a $safeId; __mcp_sc=page.nlayers; __mcp_sr=wks.nRows; __mcp_sco=wks.nCols;")
      $workbooks += @{
        name = $name
        sheetCount = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_sc")
        activeSheetRows = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_sr")
        activeSheetCols = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_sco")
      }
    } elseif ($kind -eq 'G') {
      $safeId = Format-LabTalkWindowName $name
      $null = $Origin.Execute("win -a $safeId; __mcp_lc=page.nlayers;")
      $graphs += @{
        name = $name
        layerCount = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_lc")
      }
    } elseif ($kind -eq 'M') {
      $matrices += @{ name = $name }
    } elseif ($kind -eq 'N') {
      $notes += @{ name = $name }
    }
  }

  return @{
    workbooks = $workbooks
    graphs = $graphs
    matrices = $matrices
    notes = $notes
  }
}

function Inspect-OriginGraph {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [AllowNull()] [string] $GraphName
  )

  if ($GraphName) {
    $gId = Format-LabTalkWindowName $GraphName
    $okWin = $Origin.Execute("@N=1; @V=1; win -a $gId;")
    if (-not $okWin) {
      throw "Graph window not found: $GraphName"
    }
  }

  $null = $Origin.Execute('@N=1; @V=1; string __mcp_gn$="%H"; __mcp_pt=exist(%H); __mcp_pw=page.width; __mcp_ph=page.height; __mcp_nl=page.nlayers; __mcp_al=page.active;')
  $resolvedName = Get-SafeLtStr -Origin $Origin -Name "__mcp_gn"
  $pageType = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_pt")
  $probeGl = if ($resolvedName) { $Origin.FindGraphLayer("[$resolvedName]1!") } else { $null }
  if ($null -eq $probeGl -and $pageType -ne 3) {
    throw "Active window '$resolvedName' is not a Graph window (exist=$pageType)."
  }

  $layerCount = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_nl")
  $activeLayer = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_al")
  $layers = @()

  for ($li = 1; $li -le $layerCount; $li++) {
    $null = $Origin.Execute("@N=1; @V=1; page.active=$li; __mcp_ll=layer.left; __mcp_lt=layer.top; __mcp_lw=layer.width; __mcp_lh=layer.height;")
    $gl = $Origin.FindGraphLayer("[$resolvedName]$li!")

    $axesInfo = @{}
    foreach ($ax in @('x', 'y', 'y2')) {
      $fVal = $gl.GetNumProp("$ax.from")
      $tVal = $gl.GetNumProp("$ax.to")
      $iVal = $gl.GetNumProp("$ax.inc")
      $mVal = $gl.GetNumProp("$ax.minorTicks")
      $sVal = $gl.GetNumProp("$ax.scale")
      $axesInfo[$ax] = @{
        from = $(if ($fVal -eq -1.23456789E-300) { $null } else { $fVal })
        to = $(if ($tVal -eq -1.23456789E-300) { $null } else { $tVal })
        inc = $(if ($iVal -eq -1.23456789E-300) { $null } else { $iVal })
        minorTicks = $(if ($mVal -eq -1.23456789E-300) { $null } else { $mVal })
        scale = $(if ($sVal -eq -1.23456789E-300) { $null } else { $sVal })
      }
    }

    $plots = @()
    $pIdx = 1
    foreach ($dp in $gl.DataPlots) {
      $dsName = ""
      try { $dsName = [string]$dp.GetDatasetName() } catch {}
      $pColor = $gl.GetNumProp("plot$pIdx.color")
      $pWidth = $gl.GetNumProp("plot$pIdx.line.width")
      $pSym = $gl.GetNumProp("plot$pIdx.symbol.size")
      $pFill = $gl.GetNumProp("plot$pIdx.fill.color")
      $pOffY = -1.23456789E-300
      $pDropV = -1.23456789E-300
      try { $pOffY = $gl.GetNumProp("plot$pIdx.offset.y") } catch {}
      if ($pOffY -eq -1.23456789E-300) {
        try { $pOffY = $gl.GetNumProp("plot$pIdx.yoffset") } catch {}
      }
      try { $pDropV = $gl.GetNumProp("plot$pIdx.dropline.vertical") } catch {}
      $plots += @{
        index = $pIdx
        name = [string]$dp.Name
        dataset = $dsName
        color = $(if ($pColor -eq -1.23456789E-300) { $null } else { $pColor })
        lineWidth = $(if ($pWidth -eq -1.23456789E-300) { $null } else { $pWidth })
        symbolSize = $(if ($pSym -eq -1.23456789E-300) { $null } else { $pSym })
        fillColor = $(if ($pFill -eq -1.23456789E-300) { $null } else { $pFill })
        offsetY = $(if ($pOffY -eq -1.23456789E-300) { $null } else { $pOffY })
        dropLines = $(if ($pDropV -eq -1.23456789E-300) { $null } else { $pDropV })
      }
      $pIdx++
    }

    $objects = @()
    foreach ($gobj in $gl.GraphObjects) {
      $objName = [string]$gobj.Name
      if ($objName.StartsWith("__")) { continue }
      $txt = ""
      try { $txt = [string]$gobj.GetStrProp("text") } catch {}
      $showVal = $gobj.GetNumProp("show")
      $fsizeVal = $gobj.GetNumProp("fsize")
      $attachVal = $gobj.GetNumProp("attach")
      $xVal = $gobj.GetNumProp("x")
      $yVal = $gobj.GetNumProp("y")
      $dxVal = -1.23456789E-300
      $dyVal = -1.23456789E-300
      try { $dxVal = $gobj.GetNumProp("dx") } catch {}
      try { $dyVal = $gobj.GetNumProp("dy") } catch {}
      $xClean = $(if ($xVal -eq -1.23456789E-300) { $null } else { $xVal })
      $yClean = $(if ($yVal -eq -1.23456789E-300) { $null } else { $yVal })
      $dxClean = $(if ($dxVal -eq -1.23456789E-300) { $null } else { $dxVal })
      $dyClean = $(if ($dyVal -eq -1.23456789E-300) { $null } else { $dyVal })
      $boundsObj = if ($null -ne $xClean -and $null -ne $yClean -and $null -ne $dxClean -and $null -ne $dyClean) {
        @{
          centerX = $xClean
          centerY = $yClean
          dx = $dxClean
          dy = $dyClean
        }
      } else {
        $null
      }
      $objects += @{
        name = $objName
        text = $txt
        show = $(if ($showVal -eq -1.23456789E-300) { $null } else { $showVal })
        fsize = $(if ($fsizeVal -eq -1.23456789E-300) { $null } else { $fsizeVal })
        attach = $(if ($attachVal -eq -1.23456789E-300) { $null } else { $attachVal })
        x = $xClean
        y = $yClean
        dx = $dxClean
        dy = $dyClean
        bounds = $boundsObj
      }
    }

    $layers += @{
      layerIndex = $li
      left = Get-SafeLtVar -Origin $Origin -Name "__mcp_ll"
      top = Get-SafeLtVar -Origin $Origin -Name "__mcp_lt"
      width = Get-SafeLtVar -Origin $Origin -Name "__mcp_lw"
      height = Get-SafeLtVar -Origin $Origin -Name "__mcp_lh"
      axes = $axesInfo
      plots = $plots
      objects = $objects
    }
  }

  $null = $Origin.Execute("@N=1; @V=1; page.active=$activeLayer;")

  return @{
    graphName = $resolvedName
    pageWidth = Get-SafeLtVar -Origin $Origin -Name "__mcp_pw"
    pageHeight = Get-SafeLtVar -Origin $Origin -Name "__mcp_ph"
    layerCount = $layerCount
    activeLayer = $activeLayer
    layers = $layers
  }
}

function Invoke-LayerXmlFormat {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [AllowNull()] [string] $GraphName,
    [Parameter(Mandatory = $true)] [int] $LayerIndex,
    [Parameter(Mandatory = $true)] [string] $Action,
    [AllowNull()] $SectionFilter,
    [AllowNull()] $KeepSections,
    [AllowNull()] $Patches,
    [bool] $AutoUngroup = $false
  )

  if ($GraphName) {
    $gId = Format-LabTalkWindowName $GraphName
    if (-not $Origin.Execute("@N=1; @V=1; win -a $gId;")) {
      throw "Graph window not found: $GraphName"
    }
  }

  $null = $Origin.Execute('@N=1; @V=1; string __mcp_xg$="%H"; __mcp_xpt=exist(%H);')
  $resolvedGraph = Get-SafeLtStr -Origin $Origin -Name "__mcp_xg"
  $pageType = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_xpt")
  $probeGl = if ($resolvedGraph) { $Origin.FindGraphLayer("[$resolvedGraph]1!") } else { $null }
  if (-not $resolvedGraph -or ($null -eq $probeGl -and $pageType -ne 3)) {
    throw "Active window '$resolvedGraph' is not a Graph window (exist=$pageType)."
  }

  $layer0Based = $LayerIndex - 1
  if ($layer0Based -lt 0) {
    throw "layerIndex must be >= 1."
  }

  $ufPath = $Origin.Path(2)
  $ocDir = Join-Path $ufPath "OriginC"
  if (-not (Test-Path $ocDir)) {
    New-Item -ItemType Directory -Path $ocDir -Force | Out-Null
  }

  $token = "$PID-$([DateTime]::UtcNow.Ticks)"
  $ocFileName = "__mcp_layer_xml_helper.c"
  $ocFullPath = Join-Path $ocDir $ocFileName
  $tmpDir = [System.IO.Path]::GetTempPath().TrimEnd('\')
  $dumpXmlPath = (Join-Path $tmpDir "__mcp_dump_$token.xml").Replace('\', '/')
  $modXmlPath = (Join-Path $tmpDir "__mcp_mod_$token.xml").Replace('\', '/')
  $gNameLit = ConvertTo-LabTalkStringLiteral $resolvedGraph
  $dumpPathLit = ConvertTo-LabTalkStringLiteral $dumpXmlPath
  $modPathLit = ConvertTo-LabTalkStringLiteral $modXmlPath

  $ocSource = @"
#include <Origin.h>
int __mcp_dump_layer_xml(int layer0Based) {
    char gpBuf[256];
    char pathBuf[1024];
    LT_get_str("__mcp_xml_gp", gpBuf, 256);
    LT_get_str("__mcp_xml_path", pathBuf, 1024);
    GraphPage gp(gpBuf);
    if (!gp) return -1;
    if (layer0Based < 0 || layer0Based >= gp.Layers.Count()) return -2;
    GraphLayer gl = gp.Layers(layer0Based);
    Tree tr;
    tr = gl.GetFormat(FPB_ALL, FOB_ALL, TRUE, TRUE);
    return tr.Save(pathBuf, TRUE) ? 1 : -3;
}
int __mcp_apply_layer_xml(int layer0Based) {
    char gpBuf[256];
    char pathBuf[1024];
    LT_get_str("__mcp_xml_gp", gpBuf, 256);
    LT_get_str("__mcp_xml_path", pathBuf, 1024);
    GraphPage gp(gpBuf);
    if (!gp) return -1;
    if (layer0Based < 0 || layer0Based >= gp.Layers.Count()) return -2;
    GraphLayer gl = gp.Layers(layer0Based);
    Tree tr;
    if (!tr.Load(pathBuf)) return -4;
    int u = gl.UpdateThemeIDs(tr.Root);
    bool b = gl.ApplyFormat(tr, TRUE, TRUE, TRUE);
    return b ? (100 + u) : -5;
}
"@

  try {
    $ocLit = ConvertTo-LabTalkStringLiteral $ocFileName
    if (-not (Test-Path $ocFullPath) -or $script:xmlHelperCompiledPid -ne $script:originPid) {
      [System.IO.File]::WriteAllText($ocFullPath, $ocSource, [System.Text.Encoding]::UTF8)
      $null = $Origin.Execute("@N=1; @V=1; __mcp_loc = run.LoadOC($ocLit, 16);")
      $locRc = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_loc")
      if ($locRc -ne 0) {
        throw "Failed to compile temporary Origin C XML helper (run.LoadOC returned $locRc)."
      }
      $script:xmlHelperCompiledPid = $script:originPid
      $script:xmlHelperFilePath = $ocFullPath
    }

    $null = $Origin.Execute("@N=1; @V=1; string __mcp_xml_gp$=$gNameLit; string __mcp_xml_path$=$dumpPathLit; __mcp_drc = __mcp_dump_layer_xml($layer0Based);")
    $dumpRc = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_drc")
    if ($dumpRc -ne 1 -or -not (Test-Path $dumpXmlPath)) {
      [System.IO.File]::WriteAllText($ocFullPath, $ocSource, [System.Text.Encoding]::UTF8)
      $null = $Origin.Execute("@N=1; @V=1; __mcp_loc = run.LoadOC($ocLit, 16);")
      $null = $Origin.Execute("@N=1; @V=1; string __mcp_xml_gp$=$gNameLit; string __mcp_xml_path$=$dumpPathLit; __mcp_drc = __mcp_dump_layer_xml($layer0Based);")
      $dumpRc = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_drc")
      if ($dumpRc -ne 1 -or -not (Test-Path $dumpXmlPath)) {
        throw "Failed to dump layer XML via Origin C (code=$dumpRc)."
      }
      $script:xmlHelperCompiledPid = $script:originPid
      $script:xmlHelperFilePath = $ocFullPath
    }

    $xmlDoc = New-Object System.Xml.XmlDocument
    $xmlDoc.PreserveWhitespace = $false
    $xmlDoc.Load($dumpXmlPath)
    $rootNode = if ($xmlDoc.DocumentElement.LocalName -eq "Root") {
      $xmlDoc.DocumentElement
    } else {
      $xmlDoc.DocumentElement.SelectSingleNode("*[local-name()='Root']")
    }
    if ($null -eq $rootNode) {
      throw "Invalid Origin layer format XML: missing <Root> node."
    }

    $availableSections = @()
    foreach ($ch in @($rootNode.ChildNodes)) {
      if ($ch.NodeType -eq [System.Xml.XmlNodeType]::Element) {
        $availableSections += $ch.LocalName
      }
    }

    if ($Action -eq "get") {
      $filterSet = @{}
      foreach ($s in @($SectionFilter)) {
        if ($s) { $filterSet[[string]$s] = $true }
      }
      if ($filterSet.Count -gt 0) {
        foreach ($ch in @($rootNode.ChildNodes)) {
          if ($ch.NodeType -eq [System.Xml.XmlNodeType]::Element -and -not $filterSet.ContainsKey($ch.LocalName)) {
            [void]$rootNode.RemoveChild($ch)
          }
        }
      }
      return @{
        ok = $true
        action = "get"
        graphName = $resolvedGraph
        layerIndex = $LayerIndex
        sections = $availableSections
        xml = $xmlDoc.OuterXml
      }
    }

    $patchList = @($Patches)
    $didUngroup = $false
    $needsCurves = $false
    foreach ($p in $patchList) {
      $pSegs = (([string]$p.path).Trim('/') -split '/')
      if ($pSegs.Count -gt 0 -and $pSegs[0] -eq "Curves") {
        $needsCurves = $true
        break
      }
    }
    if ($needsCurves -and $null -eq $rootNode.SelectSingleNode("*[local-name()='Curves']") -and $null -ne $rootNode.SelectSingleNode("*[local-name()='Groups']")) {
      if ($AutoUngroup) {
        $null = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex; layer -gu; doc -uw;")
        $null = $Origin.Execute("@N=1; @V=1; string __mcp_xml_gp$=$gNameLit; string __mcp_xml_path$=$dumpPathLit; __mcp_drc = __mcp_dump_layer_xml($layer0Based);")
        $reDumpRc = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_drc")
        if ($reDumpRc -ne 1 -or -not (Test-Path $dumpXmlPath)) {
          throw "Failed to re-dump layer XML after autoUngroup (code=$reDumpRc)."
        }
        $xmlDoc.Load($dumpXmlPath)
        $rootNode = if ($xmlDoc.DocumentElement.LocalName -eq "Root") {
          $xmlDoc.DocumentElement
        } else {
          $xmlDoc.DocumentElement.SelectSingleNode("*[local-name()='Root']")
        }
        $didUngroup = $true
      } else {
        throw "XML path segment 'Curves' not found because layer $LayerIndex plots are grouped under <Groups>. Run 'layer -gu;' or pass autoUngroup=true."
      }
    }

    # Patch mode: determine which top-level sections under <Root> to preserve so untouched anchors survive
    $keepSet = @{}
    foreach ($ks in @($KeepSections)) {
      if ($ks) { $keepSet[[string]$ks] = $true }
    }
    if ($keepSet.Count -eq 0) {
      foreach ($p in $patchList) {
        $segs = (([string]$p.path).Trim('/') -split '/')
        if ($segs.Count -gt 0 -and $segs[0]) {
          $keepSet[$segs[0]] = $true
        }
      }
    }

    if ($keepSet.Count -gt 0) {
      foreach ($ch in @($rootNode.ChildNodes)) {
        if ($ch.NodeType -eq [System.Xml.XmlNodeType]::Element -and -not $keepSet.ContainsKey($ch.LocalName)) {
          [void]$rootNode.RemoveChild($ch)
        }
      }
    }

    $appliedPatches = @()
    foreach ($p in $patchList) {
      $rawPath = ([string]$p.path).Trim('/')
      $segs = @($rawPath -split '/' | Where-Object { $_ -and $_.Length -gt 0 })
      if ($segs.Count -eq 0) {
        throw "Empty XML patch path."
      }
      $curr = $rootNode
      foreach ($seg in $segs) {
        if ($seg -notmatch '^[A-Za-z0-9_.-]+$') {
          throw "Invalid XML segment '$seg' in patch path '$rawPath'."
        }
        $next = $curr.SelectSingleNode("*[local-name()='$seg']")
        if ($null -eq $next) {
          if ($seg -eq "Curves" -and $null -ne $rootNode.SelectSingleNode("*[local-name()='Groups']")) {
            throw "XML path segment 'Curves' not found while resolving '$rawPath' because layer $LayerIndex plots are grouped under <Groups>. Run 'layer -gu;' or pass autoUngroup=true."
          }
          throw "XML path segment '$seg' not found while resolving '$rawPath'."
        }
        $curr = $next
      }
      $curr.InnerText = [string]$p.value
      $appliedPatches += @{ path = $rawPath; value = [string]$p.value }
    }

    $writerSettings = New-Object System.Xml.XmlWriterSettings
    $writerSettings.OmitXmlDeclaration = $true
    $writerSettings.Indent = $true
    $writer = [System.Xml.XmlWriter]::Create($modXmlPath, $writerSettings)
    try {
      $xmlDoc.Save($writer)
    } finally {
      $writer.Close()
    }

    $null = $Origin.Execute("@N=1; @V=1; string __mcp_xml_gp$=$gNameLit; string __mcp_xml_path$=$modPathLit; __mcp_arc = __mcp_apply_layer_xml($layer0Based); doc -uw;")
    $applyRc = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_arc")
    if ($applyRc -lt 100) {
      throw "Origin ApplyFormat failed (code=$applyRc)."
    }

    return @{
      ok = $true
      action = "patch"
      graphName = $resolvedGraph
      layerIndex = $LayerIndex
      autoUngrouped = $didUngroup
      keptSections = @($keepSet.Keys)
      appliedPatches = $appliedPatches
      applyCode = $applyRc
    }
  } finally {
    Remove-Item -LiteralPath $dumpXmlPath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $modXmlPath -Force -ErrorAction SilentlyContinue
  }
}

function Manage-OriginLabels {
  param(
    [Parameter(Mandatory = $true)] $Origin,
    [AllowNull()] [string] $GraphName,
    [int] $LayerIndex = 1,
    [Parameter(Mandatory = $true)] [string] $Action,
    [AllowNull()] $Names,
    [AllowNull()] [string] $Prefix
  )

  if ($GraphName) {
    $gId = Format-LabTalkWindowName $GraphName
    if (-not $Origin.Execute("@N=1; @V=1; win -a $gId;")) {
      throw "Graph window not found: $GraphName"
    }
  }

  $null = $Origin.Execute('@N=1; @V=1; string __mcp_lgn$="%H"; __mcp_lpt=exist(%H);')
  $resolvedGraph = Get-SafeLtStr -Origin $Origin -Name "__mcp_lgn"
  $pageType = [int](Get-SafeLtVar -Origin $Origin -Name "__mcp_lpt")
  $gl = if ($resolvedGraph) { $Origin.FindGraphLayer("[$resolvedGraph]$LayerIndex!") } else { $null }
  if ($null -eq $gl -and $pageType -ne 3) {
    throw "Active window '$resolvedGraph' is not a Graph window (exist=$pageType)."
  }
  if ($null -eq $gl) {
    throw "Graph layer $LayerIndex not found on '$resolvedGraph'."
  }

  $null = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex;")
  $builtInSet = @{ YL = $true; YR = $true; XB = $true; XT = $true; "3D" = $true; LEGEND = $true }
  $deleted = @()

  if ($Action -eq "delete") {
    $delSet = @{}
    foreach ($n in @($Names)) {
      if ($n) { $delSet[[string]$n] = $true }
    }
    foreach ($objName in @($delSet.Keys)) {
      if ($objName -match '^[A-Za-z0-9_]+$') {
        $okDel = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex; label -r $objName;")
      } else {
        $quotedName = ConvertTo-LabTalkStringLiteral $objName
        $okDel = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex; label -r $quotedName;")
      }
      if ($okDel) { $deleted += $objName }
    }
    $null = $Origin.Execute("@N=1; @V=1; doc -uw;")
  } elseif ($Action -eq "clear_prefix") {
    if (-not $Prefix) {
      throw "prefix is required for clear_prefix."
    }
    $toDelete = @()
    foreach ($gobj in $gl.GraphObjects) {
      $objName = [string]$gobj.Name
      if ($objName.StartsWith("_") -or $builtInSet.ContainsKey($objName.ToUpperInvariant())) {
        continue
      }
      if ($objName.StartsWith($Prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        $toDelete += $objName
      }
    }
    foreach ($objName in $toDelete) {
      if ($objName -match '^[A-Za-z0-9_]+$') {
        $okDel = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex; label -r $objName;")
      } else {
        $quotedName = ConvertTo-LabTalkStringLiteral $objName
        $okDel = $Origin.Execute("@N=1; @V=1; page.active=$LayerIndex; label -r $quotedName;")
      }
      if ($okDel) { $deleted += $objName }
    }
    $null = $Origin.Execute("@N=1; @V=1; doc -uw;")
  }

  $gl = $Origin.FindGraphLayer("[$resolvedGraph]$LayerIndex!")
  $labels = @()
  foreach ($gobj in $gl.GraphObjects) {
    $objName = [string]$gobj.Name
    if ($objName.StartsWith("_") -or $builtInSet.ContainsKey($objName.ToUpperInvariant())) {
      continue
    }
    $txt = ""
    try { $txt = [string]$gobj.GetStrProp("text") } catch {}
    $xVal = $gobj.GetNumProp("x")
    $yVal = $gobj.GetNumProp("y")
    $dxVal = -1.23456789E-300
    $dyVal = -1.23456789E-300
    try { $dxVal = $gobj.GetNumProp("dx") } catch {}
    try { $dyVal = $gobj.GetNumProp("dy") } catch {}
    $fsizeVal = $gobj.GetNumProp("fsize")
    $attachVal = $gobj.GetNumProp("attach")
    $showVal = $gobj.GetNumProp("show")
    $labels += @{
      name = $objName
      text = $txt
      x = $(if ($xVal -eq -1.23456789E-300) { $null } else { $xVal })
      y = $(if ($yVal -eq -1.23456789E-300) { $null } else { $yVal })
      dx = $(if ($dxVal -eq -1.23456789E-300) { $null } else { $dxVal })
      dy = $(if ($dyVal -eq -1.23456789E-300) { $null } else { $dyVal })
      fsize = $(if ($fsizeVal -eq -1.23456789E-300) { $null } else { $fsizeVal })
      attach = $(if ($attachVal -eq -1.23456789E-300) { $null } else { $attachVal })
      show = $(if ($showVal -eq -1.23456789E-300) { $null } else { $showVal })
    }
  }

  return @{
    ok = $true
    action = $Action
    graphName = $resolvedGraph
    layerIndex = $LayerIndex
    deleted = $deleted
    labels = $labels
  }
}

function Invoke-OriginMethod {
  param(
    [Parameter(Mandatory = $true)] [string] $Method,
    [AllowNull()] $Params
  )

  switch ($Method) {
    "status" {
      $visibleMode = $null
      if ($null -ne $script:origin) {
        try {
          $visibleMode = $script:origin.Visible
        } catch {
          $visibleMode = $null
        }
      }

      return @{
        connected = ($null -ne $script:origin)
        visibleMode = $visibleMode
        originPid = $script:originPid
      }
    }

    "connect" {
      $origin = Get-OriginApp
      return @{
        connected = ($null -ne $origin)
        visibleMode = $origin.Visible
        originPid = $script:originPid
      }
    }

    "setVisible" {
      $origin = Get-OriginApp
      $origin.Visible = [int]$Params.visibleMode
      return @{ visibleMode = [int]$Params.visibleMode }
    }

    "newProject" {
      $origin = Get-OriginApp
      $null = $origin.Execute("@N=1; @V=1; doc -s;")
      $null = $origin.NewProject()
      $null = $origin.Execute("@N=1; @V=1; doc -s;")
      return @{ ok = $true }
    }

    "loadProject" {
      $origin = Get-OriginApp
      $null = $origin.Execute("@N=1; @V=1; doc -s;")
      $result = $origin.Load([string]$Params.absolutePath)
      $null = $origin.Execute("@N=1; @V=1; doc -s;")
      $pages = Get-OriginPagesSummary -Origin $origin
      return @{
        ok = [bool]$result
        relativePath = $Params.relativePath
        readOnlyCopy = [bool]$Params.readOnlyCopy
        pages = $pages
      }
    }

    "saveProject" {
      $origin = Get-OriginApp
      $null = $origin.Execute("@N=1; @V=1; doc -s;")
      $result = $origin.Save([string]$Params.absolutePath)
      return @{ ok = [bool]$result; relativePath = $Params.relativePath }
    }

    "execute" {
      $origin = Get-OriginApp
      $cmd = "@N=1; @V=1; " + [string]$Params.script
      if ($Params.context) {
        $result = $origin.Execute($cmd, [string]$Params.context)
      } else {
        $result = $origin.Execute($cmd)
      }
      $bundle = Read-OriginVariableBundle -Origin $origin -ReturnVars $Params.returnVars -ReturnStrs $Params.returnStrs
      return @{
        result = [bool]$result
        vars = $bundle.vars
        strs = $bundle.strs
      }
    }

    "executeBatch" {
      $origin = Get-OriginApp
      $statements = @($Params.statements)
      $stopOnError = if ($null -ne $Params.stopOnError) { [bool]$Params.stopOnError } else { $true }
      $results = @()
      $allOk = $true
      $failedIndex = $null
      $failedStatement = $null

      for ($i = 0; $i -lt $statements.Count; $i++) {
        $stmt = [string]$statements[$i]
        $cmd = "@N=1; @V=1; " + $stmt + ";"
        $stmtOk = [bool]($origin.Execute($cmd))
        $results += @{ index = $i; statement = $stmt; ok = $stmtOk; result = $stmtOk }
        if (-not $stmtOk) {
          $allOk = $false
          if ($null -eq $failedIndex) {
            $failedIndex = $i
            $failedStatement = $stmt
          }
          if ($stopOnError) {
            break
          }
        }
      }

      $bundle = Read-OriginVariableBundle -Origin $origin -ReturnVars $Params.returnVars -ReturnStrs $Params.returnStrs
      return @{
        ok = $allOk
        results = $results
        failedIndex = $failedIndex
        failedStatement = $failedStatement
        vars = $bundle.vars
        strs = $bundle.strs
      }
    }

    "run" {
      $origin = Get-OriginApp
      $result = $origin.Run()
      return @{ result = $result }
    }

    "exit" {
      Cleanup-Origin
      return @{ connected = $false; originPid = 0 }
    }

    "createPage" {
      $origin = Get-OriginApp
      $name = if ($Params.name) { [string]$Params.name } else { "" }
      $template = if ($Params.template) { [string]$Params.template } else { "" }
      $result = $origin.CreatePage([int]$Params.pageCode, $name, $template)
      return @{
        result = $result
        pageType = $Params.pageType
        name = $name
      }
    }

    "listPages" {
      $origin = Get-OriginApp
      $pages = Get-OriginPagesSummary -Origin $origin
      return @{ ok = $true; pages = $pages }
    }

    "inspectGraph" {
      $origin = Get-OriginApp
      $gName = if ($Params.graphName) { [string]$Params.graphName } else { $null }
      return (Inspect-OriginGraph -Origin $origin -GraphName $gName)
    }

    "formatLayerXml" {
      $origin = Get-OriginApp
      $gName = if ($Params.graphName) { [string]$Params.graphName } else { $null }
      $xmlParams = @{
        Origin = $origin
        GraphName = $gName
        LayerIndex = [int]$Params.layerIndex
        Action = [string]$Params.action
        SectionFilter = $Params.sectionFilter
        KeepSections = $Params.keepSections
        Patches = $Params.patches
        AutoUngroup = $(if ($null -ne $Params.autoUngroup) { [bool]$Params.autoUngroup } else { $false })
      }
      return (Invoke-LayerXmlFormat @xmlParams)
    }

    "manageLabels" {
      $origin = Get-OriginApp
      $gName = if ($Params.graphName) { [string]$Params.graphName } else { $null }
      $layerIdx = if ($null -ne $Params.layerIndex) { [int]$Params.layerIndex } else { 1 }
      $lblParams = @{
        Origin = $origin
        GraphName = $gName
        LayerIndex = $layerIdx
        Action = [string]$Params.action
        Names = $Params.names
        Prefix = $(if ($Params.prefix) { [string]$Params.prefix } else { $null })
      }
      return (Manage-OriginLabels @lblParams)
    }

    "putWorksheet" {
      $origin = Get-OriginApp
      $rowOffset = if ($Params.rowOffset) { [int]$Params.rowOffset } else { 0 }
      $columnOffset = if ($Params.columnOffset) { [int]$Params.columnOffset } else { 0 }
      $truncateRows = if ($null -ne $Params.truncateRows) { [bool]$Params.truncateRows } else { $false }
      $putParams = @{
        Origin = $origin
        WorksheetRange = [string]$Params.worksheetRange
        Rows = $Params.data
        RowOffset = $rowOffset
        ColumnOffset = $columnOffset
        TruncateRows = $truncateRows
        LongNames = $Params.longNames
        Units = $Params.units
        Comments = $Params.comments
        Designations = $Params.designations
      }
      $result = Set-OriginWorksheetCells @putParams
      return @{
        ok = [bool]$result
        worksheetRange = $Params.worksheetRange
        rowCount = $Params.data.Count
        columnCount = if ($Params.data.Count -gt 0) { (@($Params.data[0])).Count } else { 0 }
      }
    }

    "getWorksheet" {
      $origin = Get-OriginApp
      $rowOffset = if ($Params.rowOffset) { [int]$Params.rowOffset } else { 0 }
      $columnOffset = if ($Params.columnOffset) { [int]$Params.columnOffset } else { 0 }
      $rowCount = if ($null -ne $Params.rowCount) { [int]$Params.rowCount } else { $null }
      $columnCount = if ($null -ne $Params.columnCount) { [int]$Params.columnCount } else { $null }
      $readResult = Read-OriginWorksheetCells -Origin $origin -WorksheetRange ([string]$Params.worksheetRange) -RowOffset $rowOffset -ColumnOffset $columnOffset -RowCount $rowCount -ColumnCount $columnCount
      return @{
        worksheetRange = $Params.worksheetRange
        rowOffset = $rowOffset
        columnOffset = $columnOffset
        data = $readResult.data
        rowCount = $readResult.rowCount
        columnCount = $readResult.columnCount
        actualRowCount = $readResult.actualRowCount
        actualColumnCount = $readResult.actualColumnCount
        truncated = $readResult.truncated
      }
    }

    "getLtVar" {
      $origin = Get-OriginApp
      return @{
        name = $Params.name
        value = Get-SafeLtVar -Origin $origin -Name ([string]$Params.name)
      }
    }

    "setLtVar" {
      $origin = Get-OriginApp
      $null = Set-ComIndexedProperty -Target $origin -Name "LTVar" -Arguments @([string]$Params.name, [double]$Params.value)
      return @{ name = $Params.name; value = [double]$Params.value }
    }

    "getLtStr" {
      $origin = Get-OriginApp
      return @{
        name = $Params.name
        value = Get-SafeLtStr -Origin $origin -Name ([string]$Params.name)
      }
    }

    "setLtStr" {
      $origin = Get-OriginApp
      $null = Set-ComIndexedProperty -Target $origin -Name "LTStr" -Arguments @([string]$Params.name, [string]$Params.value)
      return @{ name = $Params.name; value = [string]$Params.value }
    }

    "exportGraph" {
      $origin = Get-OriginApp
      $null = $origin.Execute('@N=1; @V=1; doc -s; string __LASTEXP$="";')
      $graphSelector = ""
      if ($Params.graphName) {
        $gName = [string]$Params.graphName
        $gId = Format-LabTalkWindowName $gName
        $gLit = ConvertTo-LabTalkStringLiteral $gName
        $null = $origin.Execute("win -a $gId;")
        $graphSelector = " export:=specified pages:=" + $gLit
      }
      $fullPath = [string]$Params.absolutePath
      $dirPath = [System.IO.Path]::GetDirectoryName($fullPath)
      $fileName = [System.IO.Path]::GetFileNameWithoutExtension($fullPath)
      $dirLiteral = ConvertTo-LabTalkStringLiteral $dirPath
      $fileLiteral = ConvertTo-LabTalkStringLiteral $fileName
      $fmt = [string]$Params.format
      $widthOpt = ""
      if ($Params.widthPx -and ([int]$Params.widthPx -gt 0) -and ($fmt -in @("png", "jpg", "tif", "bmp"))) {
        $widthOpt = " tr1.Unit:=2 tr1.Width:=" + [int]$Params.widthPx
      }
      $script = "@N=1; @V=1; expgraph -sw type:=" + $fmt + " path:=" + $dirLiteral + " filename:=" + $fileLiteral + $graphSelector + $widthOpt + " overwrite:=replace;"
      $result = $origin.Execute($script)
      $lastExp = Get-SafeLtStr -Origin $origin -Name "__LASTEXP"
      return @{
        script = $script
        result = [bool]$result
        relativePath = $Params.relativePath
        format = $fmt
        lastExportPath = $lastExp
      }
    }

    default {
      throw "Unsupported bridge method: $Method"
    }
  }
}

try {
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) {
      break
    }

    if ($line.Trim().Length -eq 0) {
      continue
    }

    $request = $null
    try {
      $request = $line | ConvertFrom-Json
      $result = Invoke-OriginMethod -Method ([string]$request.method) -Params $request.params
      Write-BridgeResponse -Id ([long]$request.id) -Result $result
    } catch {
      $requestId = 0
      if ($request -and $request.id) {
        $requestId = [long]$request.id
      }
      Write-BridgeResponse -Id $requestId -ErrorMessage ($_.Exception.Message)
    }
  }
} finally {
  Cleanup-Origin
}
`;
