param(
  [string]$Owner = "Sergeu06",
  [string]$Repo = "project-yum-demo",
  [string]$Visibility = "public",
  [string]$Tag = "v1.0.0"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$localGh = Join-Path $repoRoot "tools\gh\bin\gh.exe"
$gh = if (Test-Path $localGh) { $localGh } else { "gh" }
$asset = Join-Path $repoRoot "release-assets\project-yum-web-build-v1.0.0.zip"
$notes = Join-Path $repoRoot "RELEASE_NOTES_v1.0.0.md"
$repoFullName = "$Owner/$Repo"

Push-Location $repoRoot
try {
  & $gh auth status | Out-Null

  $repoExists = $true
  try {
    & $gh repo view $repoFullName | Out-Null
  } catch {
    $repoExists = $false
  }

  if (-not $repoExists) {
    & $gh repo create $repoFullName --$Visibility --source . --remote origin --push `
      --description "Public demo snapshot of the Project: Yum game client."
  } else {
    $currentBranch = (git branch --show-current).Trim()
    git remote add origin "https://github.com/$repoFullName.git" 2>$null
    git push -u origin $currentBranch
  }

  & $gh release create $Tag $asset --repo $repoFullName `
    --title "Release Project: Yum Web Build" `
    --notes-file $notes
} finally {
  Pop-Location
}
