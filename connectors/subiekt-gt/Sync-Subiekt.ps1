param(
  [string]$ConfigPath = "$PSScriptRoot\subiekt-config.xml",
  [switch]$Configure,
  [switch]$Preview
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Read-TextSetting([string]$Prompt, [string]$Current) {
  $label = $Prompt
  if ($Current) { $label = "$Prompt [$Current] (Enter zachowuje)" }
  $value = Read-Host -Prompt $label
  if ([string]::IsNullOrWhiteSpace($value) -and $Current) { return $Current }
  return $value.Trim()
}

function Get-SettingValue($Settings, [string]$Name) {
  if (-not $Settings) { return $null }
  if ($Settings -is [System.Collections.IDictionary]) {
    if ($Settings.Contains($Name)) { return $Settings[$Name] }
    return $null
  }
  $property = $Settings.PSObject.Properties[$Name]
  if ($property) { return $property.Value }
  return $null
}

function Read-SecureSetting([string]$Prompt, [System.Security.SecureString]$Current) {
  $value = Read-Host -Prompt "$Prompt (puste zachowuje zapisane)" -AsSecureString
  if ($value.Length -eq 0 -and $Current) { return $Current }
  return $value
}

function ConvertTo-PlainText([System.Security.SecureString]$Value) {
  if (-not $Value) { return '' }
  return (New-Object System.Net.NetworkCredential('', $Value)).Password
}

function Release-ComObject($Value) {
  if ($Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value)
  }
}

function Connect-SubiektSfera($Settings, [int]$WarehouseId) {
  if (-not $Settings.WriteBack -or -not $Settings.SqlUser -or -not $Settings.Operator) {
    throw 'PW/RW wymaga jawnego WriteBack, loginu SQL i operatora Sfery w konfiguracji lokalnej.'
  }
  $driver = $null
  $utility = $null
  try {
    $sqlPassword = ConvertTo-PlainText $Settings.SqlPassword
    $operatorPassword = ConvertTo-PlainText $Settings.OperatorPassword
    $utility = New-Object -ComObject 'InsERT.Dodatki'
    $driver = New-Object -ComObject 'InsERT.GT'
    $driver.Produkt = 1
    $driver.Serwer = $Settings.Server
    $driver.Baza = $Settings.Database
    # Sfera uses SQL authentication here; the connector's read-only query still uses Windows auth.
    $driver.Autentykacja = 0
    $driver.Uzytkownik = $Settings.SqlUser
    $driver.UzytkownikHaslo = $utility.Szyfruj($sqlPassword)
    $driver.Operator = $Settings.Operator
    if ($operatorPassword) { $driver.OperatorHaslo = $utility.Szyfruj($operatorPassword) }
    $application = $driver.Uruchom(0, 4)
    if (-not $application) {
      throw 'Sfera did not expose the required document and product managers.'
    }
    $application.MagazynId = $WarehouseId
    $documentManager = $application.SuDokumentyManager
    $productManager = $application.Towary
    $documentMethods = @($documentManager | Get-Member -MemberType Method | Select-Object -ExpandProperty Name)
    $productMethods = @($productManager | Get-Member -MemberType Method | Select-Object -ExpandProperty Name)
    if (-not $documentMethods.Contains('DodajPW') -or -not $documentMethods.Contains('DodajRW') -or -not $productMethods.Contains('Wczytaj')) {
      Release-ComObject $documentManager
      Release-ComObject $productManager
      throw 'Sfera version does not expose the verified PW/RW and product methods.'
    }
    Release-ComObject $documentManager
    Release-ComObject $productManager
    return @{ Driver = $driver; Utility = $utility; App = $application }
  } catch {
    Release-ComObject $driver
    Release-ComObject $utility
    throw 'Cannot start Sfera. Check local registration, SQL login and operator.'
  }
}

function Disconnect-SubiektSfera($Session) {
  if (-not $Session) { return }
  Release-ComObject $Session.App
  Release-ComObject $Session.Driver
  Release-ComObject $Session.Utility
}

function Get-CurrentStockById($SqlConnection, [string[]]$Ids, [int]$WarehouseId) {
  $result = @{}
  if (-not $Ids.Count) { return $result }
  $command = $SqlConnection.CreateCommand()
  $command.CommandTimeout = 60
  $parameters = @()
  for ($index = 0; $index -lt $Ids.Count; $index++) {
    if ($Ids[$index] -notmatch '^\d{1,12}$') { throw 'Invalid product ID in stock writeback command.' }
    $parameterName = "@item$index"
    [void]$command.Parameters.Add($parameterName, [System.Data.SqlDbType]::Int)
    $command.Parameters[$parameterName].Value = [int]$Ids[$index]
    $parameters += $parameterName
  }
  [void]$command.Parameters.Add('@warehouse', [System.Data.SqlDbType]::Int)
  $command.Parameters['@warehouse'].Value = $WarehouseId
  $command.CommandText = "SELECT t.tw_Id AS id, COALESCE(s.st_Stan,0) AS stock FROM dbo.tw__Towar t LEFT JOIN dbo.tw_Stan s ON s.st_TowId=t.tw_Id AND s.st_MagId=@warehouse WHERE t.tw_Id IN ($($parameters -join ','))"
  $reader = $command.ExecuteReader()
  try {
    while ($reader.Read()) {
      $stock = [decimal]$reader['stock']
      if ($stock -ne [decimal]::Truncate($stock)) { throw "Product $($reader['id']) has fractional stock; central inventory requires whole units." }
      $result[[string]$reader['id']] = [int]$stock
    }
  } finally { $reader.Dispose(); $command.Dispose() }
  return $result
}

function Get-WritebackPlanHash($Settings, [object[]]$Commands) {
  $rows = @($Commands | Sort-Object -Property id | ForEach-Object { '{0}|{1}|{2}' -f $_.id, $_.expected_external_stock, $_.target_stock })
  $context = '{0}|{1}|{2}|{3}|{4}|{5}' -f $Settings.Server, $Settings.Database, $Settings.Warehouse, $Settings.StoreId, $Settings.SqlUser, $Settings.Operator
  $payload = $context + "`n" + [string]::Join("`n", $rows)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($payload))).Replace('-', '').ToLowerInvariant() }
  finally { $sha.Dispose() }
}

function Invoke-SubiektStockCommands($Session, $SqlConnection, [object[]]$Commands, [int]$WarehouseId) {
  $ids = @($Commands | ForEach-Object { [string]$_.id } | Select-Object -Unique)
  $current = Get-CurrentStockById $SqlConnection $ids $WarehouseId
  $eligible = @()
  $skipped = @()
  foreach ($item in $Commands) {
    $id = [string]$item.id
    if (-not $current.ContainsKey($id)) { throw "Nie znaleziono towaru $id w skonfigurowanym magazynie." }
    $actual = [int]$current[$id]
    $target = [int]$item.target_stock
    $expected = [int]$item.expected_external_stock
    if ($actual -eq $target) { continue }
    if ($actual -ne $expected) {
      Write-Warning "Product $id changed after preview. PW/RW skipped; the next sync will detect the conflict."
      $skipped += $item
      continue
    }
    if (-not $item.sku) { throw "Product $id has no symbol required by Sfera." }
    $eligible += [pscustomobject]@{ Id=$id; Sku=[string]$item.sku; Actual=$actual; Target=$target; Delta=$target-$actual }
  }

  $documents = 0
  foreach ($kind in @('PW','RW')) {
    $group = @($eligible | Where-Object { if ($kind -eq 'PW') { $_.Delta -gt 0 } else { $_.Delta -lt 0 } })
    if (-not $group.Count) { continue }
    $document = $null
    try {
      if ($kind -eq 'PW') { $document = $Session.App.SuDokumentyManager.DodajPW() }
      else { $document = $Session.App.SuDokumentyManager.DodajRW() }
      if (-not $document) { throw "Sfera did not create a $kind document." }
      foreach ($item in $group) {
        $product = $Session.App.Towary.Wczytaj($item.Sku)
        if (-not $product) { throw "Sfera could not find product symbol $($item.Sku)." }
        $position = $document.Pozycje.Dodaj($product)
        if (-not $position) { throw "Sfera could not add $($item.Sku) to $kind." }
        $position.IloscJm = [Math]::Abs($item.Delta)
        Release-ComObject $position
        Release-ComObject $product
      }
      $saved = $document.Zapisz()
      if ($saved -eq $false) { throw "Subiekt rejected the $kind document." }
      $documents++
    } finally { Release-ComObject $document }
  }

  $verified = Get-CurrentStockById $SqlConnection $ids $WarehouseId
  foreach ($item in $eligible) {
    if (-not $verified.ContainsKey($item.Id) -or [int]$verified[$item.Id] -ne $item.Target) {
      throw "Sfera did not confirm target stock for product $($item.Id). Retry the read; this script never writes stock to SQL directly."
    }
  }
  return @{ Stocks = $verified; Documents = $documents; Eligible = $eligible; Skipped = $skipped }
}

if ($Configure) {
  $existing = $null
  if (Test-Path -LiteralPath $ConfigPath) { try { $existing = Import-Clixml -LiteralPath $ConfigPath } catch { $existing = $null } }
  $server = Read-TextSetting 'SQL Server (np. KOMPUTER\INSERTGT)' ([string](Get-SettingValue $existing 'Server'))
  $database = Read-TextSetting 'Nazwa bazy podmiotu' ([string](Get-SettingValue $existing 'Database'))
  $warehouseText = Read-TextSetting 'ID magazynu Subiekta' ([string](Get-SettingValue $existing 'Warehouse'))
  $priceText = Read-TextSetting 'Poziom cen brutto (1-10), tylko PLN' ([string](Get-SettingValue $existing 'PriceLevel'))
  $storeId = Read-TextSetting 'ID integracji SellNexo' ([string](Get-SettingValue $existing 'StoreId'))
  $token = Read-SecureSetting 'Token integracji SellNexo' (Get-SettingValue $existing 'Token')
  $writeBack = (Read-Host 'Allow this connector to create PW/RW through Sfera? Type YES to enable the local gate') -ceq 'YES'
  $sqlUser = ''; $sqlPassword = $null; $operator = ''; $operatorPassword = $null
  if ($writeBack) {
    $sqlUser = Read-TextSetting 'SQL login for Sfera' ([string](Get-SettingValue $existing 'SqlUser'))
    $sqlPassword = Read-SecureSetting 'SQL password for Sfera' (Get-SettingValue $existing 'SqlPassword')
    $operator = Read-TextSetting 'Subiekt operator login' ([string](Get-SettingValue $existing 'Operator'))
    $operatorPassword = Read-SecureSetting 'Operator password (empty if none)' (Get-SettingValue $existing 'OperatorPassword')
    if (-not $sqlUser -or -not $sqlPassword -or -not $operator) { throw 'PW/RW requires a SQL login, SQL password and Sfera operator name.' }
  }
  $settings = @{
    ConfigVersion = 2
    Server = $server
    Database = $database
    Warehouse = [int]$warehouseText
    PriceLevel = [int]$priceText
    StoreId = $storeId
    Token = $token
    WriteBack = $writeBack
    SqlUser = $sqlUser
    SqlPassword = $sqlPassword
    Operator = $operator
    OperatorPassword = $operatorPassword
    WriteBackVerified = $false
    ApprovedPlanHash = ''
  }
  if (-not $settings.Server -or -not $settings.Database -or $settings.Warehouse -lt 1 -or $settings.PriceLevel -lt 1 -or $settings.PriceLevel -gt 10) { throw 'Nieprawidlowy serwer, baza, magazyn lub poziom cen.' }
  if ($settings.StoreId -notmatch '^sgt_[a-f0-9]{18}$' -or -not $settings.Token) { throw 'Nieprawidlowe ID lub brak tokenu integracji.' }
  $settings | Export-Clixml -LiteralPath $ConfigPath
  Write-Output 'Configuration saved. Run -Preview first. WriteBack also requires the server-side SellNexo switch.'
  exit
}

$settings = Import-Clixml -LiteralPath $ConfigPath
if (-not $settings.ContainsKey('ConfigVersion') -or $settings.ConfigVersion -ne 2) { throw 'Configuration migration required. Run -Configure; leave the token prompt blank to keep the existing token.' }
if (-not $settings.ContainsKey('WriteBackVerified')) { $settings.WriteBackVerified = $false }
if (-not $settings.ContainsKey('ApprovedPlanHash')) { $settings.ApprovedPlanHash = '' }
$warehouse = [int]$settings.Warehouse
$level = [int]$settings.PriceLevel
if ($warehouse -lt 1 -or $level -lt 1 -or $level -gt 10 -or $settings.StoreId -notmatch '^sgt_[a-f0-9]{18}$') { throw 'Nieprawidlowa konfiguracja.' }

# Windows authentication; this connection is read-only. All writes use Sfera PW/RW documents.
$builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$builder.DataSource = $settings.Server
$builder.InitialCatalog = $settings.Database
$builder.IntegratedSecurity = $true
$builder.ConnectTimeout = 15
$connection = New-Object System.Data.SqlClient.SqlConnection($builder.ConnectionString)
$lock = $null
$sferaSession = $null
try {
  $lock = [System.IO.File]::Open("$ConfigPath.lock", 'OpenOrCreate', 'ReadWrite', 'None')
  $connection.Open()
  $command = $connection.CreateCommand()
  $command.CommandTimeout = 60
  $command.CommandText = 'SELECT COUNT(*) FROM dbo.sl_Magazyn WHERE mag_Id=@warehouse'
  [void]$command.Parameters.AddWithValue('@warehouse', $warehouse)
  if ([int]$command.ExecuteScalar() -ne 1) { throw 'Magazyn nie istnieje. Nic nie wyslano.' }

  # Price column interpolation is safe because PriceLevel is restricted to 1-10.
  $command.CommandText = @"
SELECT t.tw_Id AS id, t.tw_Symbol AS sku, t.tw_Nazwa AS name,
       c.tc_CenaBrutto$level AS price, COALESCE(s.st_Stan,0) AS stock,
       t.tw_Zablokowany AS blocked
FROM dbo.tw__Towar t
LEFT JOIN dbo.tw_Cena c ON c.tc_IdTowar=t.tw_Id
LEFT JOIN dbo.tw_Stan s ON s.st_TowId=t.tw_Id AND s.st_MagId=@warehouse
WHERE t.tw_Rodzaj=1
ORDER BY t.tw_Id
"@
  $table = New-Object System.Data.DataTable
  $reader = $command.ExecuteReader()
  try { $table.Load($reader) } finally { $reader.Dispose() }
  $products = @($table.Rows | ForEach-Object {
    if ($_.price -is [DBNull]) { throw "Brak ceny towaru $($_.id). Przerwano przed wysylka." }
    $stock = [decimal]$_.stock
    if ($stock -ne [decimal]::Truncate($stock)) { throw "Stan towaru $($_.id) jest ulamkowy; centralny zapas wymaga calkowitych sztuk." }
    @{ id=[string]$_.id; sku=[string]$_.sku; name=[string]$_.name; price=[decimal]$_.price; stock=[int]$stock; currency='PLN'; active= -not [bool]$_.blocked }
  })

  $token = ConvertTo-PlainText $settings.Token
  $headers = @{ Authorization="Bearer $token"; 'x-sellio-store-id'=$settings.StoreId }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $serverConnection = Invoke-RestMethod -Uri 'https://sellnexo.pl/v1/connector/connection' -Method Get -Headers $headers -TimeoutSec 30
  $writeEnabled = [bool]$settings.WriteBack -and [bool]$serverConnection.stock_writeback_enabled

  if ($Preview) {
    $seed = New-Object 'System.Collections.Generic.List[object]'
    $inbound = New-Object 'System.Collections.Generic.List[object]'
    $commands = New-Object 'System.Collections.Generic.List[object]'
    $conflicts = New-Object 'System.Collections.Generic.List[object]'
    $previewBatchCount = [Math]::Max(1, [int][Math]::Ceiling($products.Count / 100.0))
    for ($batch=0; $batch -lt $previewBatchCount; $batch++) {
      $start = $batch * 100; $last = [Math]::Min($start + 99, $products.Count - 1); $batchProducts = @()
      if ($products.Count -gt 0) { $batchProducts = @($products[$start..$last]) }
      $items = @($batchProducts | ForEach-Object { @{ id=$_.id; name=$_.name; sku=$_.sku; stock=$_.stock } })
      $body = @{ version=1; items=$items } | ConvertTo-Json -Depth 5 -Compress
      $plan = Invoke-RestMethod -Uri 'https://sellnexo.pl/v1/connector/subiekt/stock-preview' -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 90
      foreach ($item in @($plan.seed_sellnexo)) { $seed.Add($item) }
      foreach ($item in @($plan.update_sellnexo)) { $inbound.Add($item) }
      foreach ($item in @($plan.commands)) { $commands.Add($item) }
    foreach ($item in @($plan.conflicts)) { $conflicts.Add($item) }
    }
    Write-Output "Preview: $($products.Count) products; central stock seeds: $($seed.Count); Subiekt -> SellNexo changes: $($inbound.Count); PW/RW candidates: $($commands.Count); conflicts: $($conflicts.Count)."
    if ($commands.Count -gt 0 -and -not $writeEnabled) { Write-Output 'PW/RW will not run: enable WriteBack locally and in SellNexo integration settings.' }
    if ($commands.Count -gt 0) { $commands | Select-Object -First 10 | ConvertTo-Json -Depth 4 }
    if ($commands.Count -gt 0 -and $writeEnabled) {
      $sferaSession = Connect-SubiektSfera $settings $warehouse
      Write-Output 'Sfera session preflight passed; no documents were created.'
      $planHash = Get-WritebackPlanHash $settings $commands.ToArray()
      $confirmation = Read-Host 'After reviewing the exact PW/RW targets above, type APPLY to approve this initial plan'
      if ($confirmation -ceq 'APPLY') {
        $settings.ApprovedPlanHash = $planHash
        $settings | Export-Clixml -LiteralPath $ConfigPath
        Write-Output 'Initial PW/RW plan approved locally. The SellNexo server switch is still required.'
      } else {
        $settings.ApprovedPlanHash = ''
        $settings | Export-Clixml -LiteralPath $ConfigPath
        Write-Output 'No PW/RW plan was approved.'
      }
    }
    Write-Output 'Preview is read-only: no Subiekt documents or central stock rows were written.'
    exit
  }

  $pendingCommands = New-Object 'System.Collections.Generic.List[object]'
  $batchCount = [Math]::Max(1, [int][Math]::Ceiling($products.Count / 100.0))
  $totalPending = 0; $totalConflicts = 0; $totalWrites = 0
  for ($batch=0; $batch -lt $batchCount; $batch++) {
    $start = $batch * 100
    $last = [Math]::Min($start + 99, $products.Count - 1)
    $batchProducts = @()
    if ($products.Count -gt 0) { $batchProducts = @($products[$start..$last]) }
    $body = @{ version=1; products=$batchProducts } | ConvertTo-Json -Depth 5 -Compress
    $done = $false
    for ($attempt=0; $attempt -lt 3; $attempt++) {
      try {
        $result = Invoke-RestMethod -Uri 'https://sellnexo.pl/v1/connector/subiekt/products' -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 90
        if ($result.accepted -ne $batchProducts.Count) { throw 'Niepelne potwierdzenie partii.' }
        $pending = @($result.stock_sync.commands)
        $totalPending += [int]$result.stock_sync.pending_writeback
        $totalConflicts += @($result.stock_sync.conflicts).Count
        foreach ($item in $pending) { $pendingCommands.Add($item) }
        $done = $true
        break
      } catch {
        if ($attempt -lt 2) { Start-Sleep -Seconds (2 * ($attempt + 1)) }
        else { throw }
      }
    }
    if (-not $done) { throw 'Nie potwierdzono zapisu partii. Ponow synchronizacje; ID towarow zapobiegaja duplikatom.' }
  }

  if ($pendingCommands.Count -gt 0 -and $writeEnabled) {
    $planHash = Get-WritebackPlanHash $settings $pendingCommands.ToArray()
    if (-not $settings.WriteBackVerified -and $settings.ApprovedPlanHash -ne $planHash) {
      $totalPending += $pendingCommands.Count
      Write-Warning 'PW/RW are paused: run -Preview, review the exact targets, type APPLY, then rerun the sync.'
    } else {
      if (-not $sferaSession) { $sferaSession = Connect-SubiektSfera $settings $warehouse }
      $verifiedDocuments = 0
      for ($offset=0; $offset -lt $pendingCommands.Count; $offset+=100) {
        $count = [Math]::Min(100, $pendingCommands.Count - $offset)
        $commandBatch = @($pendingCommands.GetRange($offset, $count))
        $applyResult = Invoke-SubiektStockCommands $sferaSession $connection $commandBatch $warehouse
        $verifiedDocuments += $applyResult.Documents
        $ids = @($commandBatch | ForEach-Object { [string]$_.id } | Select-Object -Unique)
        $stockMap = Get-CurrentStockById $connection $ids $warehouse
        $verifyItems = @($commandBatch | ForEach-Object { @{ id=[string]$_.id; name=[string]$_.name; sku=[string]$_.sku; stock=[int]$stockMap[[string]$_.id] } })
        $verifyBody = @{ version=1; items=$verifyItems } | ConvertTo-Json -Depth 5 -Compress
        $verification = Invoke-RestMethod -Uri 'https://sellnexo.pl/v1/connector/subiekt/stock-sync' -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($verifyBody)) -TimeoutSec 90
        if (@($verification.commands).Count -gt 0) { throw 'PW/RW left unverified differences; inspect the conflict and integration status in SellNexo.' }
        $totalConflicts += @($verification.conflicts).Count
      }
      $totalWrites += $verifiedDocuments
      if ($verifiedDocuments -gt 0) {
        $settings.WriteBackVerified = $true
        $settings.ApprovedPlanHash = ''
        $settings | Export-Clixml -LiteralPath $ConfigPath
      }
    }
  }
  if ($pendingCommands.Count -gt 0 -and -not $writeEnabled) {
    $totalPending += $pendingCommands.Count
    Write-Warning "$($pendingCommands.Count) stock changes are pending. Enable both local WriteBack and server-side PW/RW to apply them."
  }
  Write-Output "Sent $($products.Count) products. $(Get-Date -Format s)"
  if ($totalWrites -gt 0) { Write-Output "Zweryfikowano dokumenty PW/RW dla $totalWrites pozycji." }
  if ($totalPending -gt 0 -and -not $writeEnabled) { Write-Warning "$totalPending stock changes await explicit PW/RW enablement on both SellNexo and the connector." }
  if ($totalConflicts -gt 0) { Write-Warning "$totalConflicts stock conflicts were paused for manual resolution in the Subiekt integration." }
} finally {
  Disconnect-SubiektSfera $sferaSession
  $connection.Dispose()
  if ($lock) { $lock.Dispose() }
}
