$ErrorActionPreference = 'Stop'
$source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../crates/common/src/model_admission.ps1'))
$tokens = $null
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($source, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Shared admission script does not parse' }
$definition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-LocalBetweenTwoWorlds' }, $true)
if (-not $definition) { throw 'Local BetweenTwoWorlds classification is missing' }
Invoke-Expression $definition.Extent.Text

$game = 'T:\UnrealProjects\BetweenTwoWorlds\Binaries\Win64\BetweenTwoWorlds.exe'
$cases = @(
    @{Id='exact-path';Name='BetweenTwoWorlds.exe';Path=$game;Expected=$true},
    @{Id='wrong-name';Name='llama-server.exe';Path=$game;Expected=$false},
    @{Id='wrong-drive';Name='BetweenTwoWorlds.exe';Path='C:\UnrealProjects\BetweenTwoWorlds\Binaries\Win64\BetweenTwoWorlds.exe';Expected=$false},
    @{Id='wrong-directory';Name='BetweenTwoWorlds.exe';Path='T:\Other\BetweenTwoWorlds\Binaries\Win64\BetweenTwoWorlds.exe';Expected=$false},
    @{Id='wrong-executable';Name='BetweenTwoWorlds.exe';Path='T:\UnrealProjects\BetweenTwoWorlds\Binaries\Win64\llama-server.exe';Expected=$false}
)
foreach ($case in $cases) {
    $process = [pscustomobject]@{Name=$case.Name;ExecutablePath=$case.Path}
    $actual = [bool](Test-LocalBetweenTwoWorlds $process)
    if ($actual -ne $case.Expected) { throw ('BetweenTwoWorlds identity control failed: ' + $case.Id) }
}
Write-Output 'Five local BetweenTwoWorlds path controls passed; no admission lease or model started.'
