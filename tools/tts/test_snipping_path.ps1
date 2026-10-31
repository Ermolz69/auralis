$ErrorActionPreference = 'Stop'
$source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../crates/common/src/model_admission.ps1'))
$tokens = $null
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($source, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Shared admission script does not parse' }
$definition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-OfficialSnippingTool' }, $true)
if (-not $definition) { throw 'Official Snipping Tool classification is missing' }
Invoke-Expression $definition.Extent.Text
$official = Join-Path $env:ProgramFiles 'WindowsApps\Microsoft.ScreenSketch_11.2608.41.0_x64__8wekyb3d8bbwe\SnippingTool\SnippingTool.exe'
$cases = @(
    @{Id='official-package';Name='SnippingTool.exe';Path=$official;Expected=$true},
    @{Id='wrong-name';Name='llama-server.exe';Path=$official;Expected=$false},
    @{Id='wrong-path';Name='SnippingTool.exe';Path='C:\tmp\SnippingTool.exe';Expected=$false},
    @{Id='wrong-family';Name='SnippingTool.exe';Path=(Join-Path $env:ProgramFiles 'WindowsApps\Other.ScreenSketch_11.2608.41.0_x64__8wekyb3d8bbwe\SnippingTool\SnippingTool.exe');Expected=$false},
    @{Id='wrong-executable';Name='SnippingTool.exe';Path=(Join-Path $env:ProgramFiles 'WindowsApps\Microsoft.ScreenSketch_11.2608.41.0_x64__8wekyb3d8bbwe\SnippingTool\llama-server.exe');Expected=$false}
)
foreach ($case in $cases) {
    $process = [pscustomobject]@{Name=$case.Name;ExecutablePath=$case.Path}
    $actual = [bool](Test-OfficialSnippingTool $process)
    if ($actual -ne $case.Expected) { throw ('Snipping Tool identity control failed: ' + $case.Id) }
}
Write-Output 'Five official Snipping Tool path controls passed; no admission lease or model started.'
