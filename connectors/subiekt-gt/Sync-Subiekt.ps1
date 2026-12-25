param(
  [string]$ConfigPath = "$PSScriptRoot\subiekt-config.xml",
  [switch]$Configure,
  [switch]$Preview
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
# SecureString values exported by CLIXML use Windows DPAPI for this user/machine.
if ($Configure) {
  $settings = @{
    Server = (Read-Host 'SQL Server (np. KOMPUTER\INSERTGT)')
    Database = (Read-Host 'Nazwa bazy podmiotu')
    Warehouse = [int](Read-Host 'ID magazynu')
    PriceLevel = [int](Read-Host 'Poziom cen brutto (1-10), tylko PLN')
    StoreId = (Read-Host 'ID integracji Sellnexo')
    Token = (Read-Host 'Token integracji Sellnexo' -AsSecureString)
  }
  if ($settings.Warehouse -lt 1 -or $settings.PriceLevel -lt 1 -or $settings.PriceLevel -gt 10) { throw 'Nieprawidlowy magazyn lub poziom cen.' }
  if ($settings.StoreId -notmatch '^sgt_[a-f0-9]{18}$') { throw 'Nieprawidlowe ID integracji.' }
  $settings | Export-Clixml -LiteralPath $ConfigPath
  Write-Output 'Zapisano konfiguracje. Uruchom najpierw z -Preview.'
  exit
}
$settings = Import-Clixml -LiteralPath $ConfigPath
$warehouse = [int]$settings.Warehouse
$level = [int]$settings.PriceLevel
if ($warehouse -lt 1 -or $level -lt 1 -or $level -gt 10) { throw 'Nieprawidlowa konfiguracja.' }
if ($settings.StoreId -notmatch '^sgt_[a-f0-9]{18}$') { throw 'Nieprawidlowe ID integracji.' }

# Windows authentication; grant this account SELECT only on the source tables.
$builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$builder.DataSource = $settings.Server
$builder.InitialCatalog = $settings.Database
$builder.IntegratedSecurity = $true
$builder.ConnectTimeout = 15
$connection = New-Object System.Data.SqlClient.SqlConnection($builder.ConnectionString)
$lock = $null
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
    @{ id=[string]$_.id; sku=[string]$_.sku; name=[string]$_.name; price=[decimal]$_.price; stock=[decimal]$_.stock; currency='PLN'; active= -not [bool]$_.blocked }
  })
  if ($Preview) {
    $products | Select-Object -First 10 | ConvertTo-Json -Depth 4
    Write-Output "Liczba towarow: $($products.Count). Nic nie wyslano."
    exit
  }

  $token = (New-Object System.Net.NetworkCredential('', $settings.Token)).Password
  $headers = @{ Authorization="Bearer $token"; 'x-sellio-store-id'=$settings.StoreId }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $batchCount = [Math]::Max(1, [int][Math]::Ceiling($products.Count / 100.0))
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
        $done = $true
        break
      } catch {
        if ($attempt -lt 2) { Start-Sleep -Seconds (2 * ($attempt + 1)) }
      }
    }
    if (-not $done) { throw 'Nie potwierdzono zapisu partii. Ponow synchronizacje; ID towarow zapobiegaja duplikatom.' }
  }
  Write-Output "Wyslano $($products.Count) towarow. $(Get-Date -Format s)"
} finally {
  $connection.Dispose()
  if ($lock) { $lock.Dispose() }
}
