# publish the LIST of the scripts made for norns-js, so that a new one needs no release.
#
#   .\tools\publish-own-scripts.ps1            SHOW what would be published
#   .\tools\publish-own-scripts.ps1 -Push      publish it
#
# Each script is its own public repository (pinktentacle/poche, ...). The page
# reads the list of them from pinktentacle/norns-js-scripts
# (src/community/own-scripts.ts, OWN_LIST) and installs a listed script from
# its own repository, as it installs any catalogue script. That repository
# holds the list and nothing else: index.json -- written from
# tools/own-scripts.json by tools/build-own-scripts.mjs, naming each script's
# repository and cover -- and a README. No script file is published here.
#
# Every copy of the page (the site, the portable copy, the desktop app) offers
# what the list names the next time it starts; raw.githubusercontent.com may
# take a few minutes to show a new list.
#
# TO ADD A SCRIPT: publish its own repository, name it in
# tools/own-scripts.json ("repo" when it is not github.com/<author>/<name>,
# and a "cover" screenshot in it), commit that, then run this with -Push.
#
# AND THE SCAN OF GITHUB: tools/scan-github.mjs and tools/norns-repo.mjs,
# with tools/scan-github.yml as .github/workflows/scan.yml. That Action runs
# daily in the list's repository and writes github.json there (the norns
# scripts found on GitHub, which the store shows as a source of its own)
# and github-checked.json. Those two are the Action's: this script keeps
# them as they are. Publishing a workflow needs gh's `workflow` scope; when
# gh does not have it, -Push asks for it (gh auth refresh, in the browser).
#
# BEFORE ANYTHING IS SENT, every listed repository is checked from outside,
# with no login: its <name>.lua and its cover must answer. A list naming a
# private or missing repository is refused, not published.
#
# The first -Push creates the list's repository, public, if it is not there.
# It needs `gh` logged in with the right to push to it. Commits are made as
# John Doe, as every commit of this project is.

param(
  [switch] $Push,
  [string] $Repo = "pinktentacle/norns-js-scripts",
  [string] $Work = (Join-Path ([System.IO.Path]::GetTempPath()) "norns-js-scripts-publish")
)

# Not "Stop": Windows PowerShell 5.1 turns a native command's stderr into a
# terminating error under it, and gh and git both talk on stderr. Every
# native call below checks $LASTEXITCODE instead.
$ErrorActionPreference = "Continue"
function Die([string] $m) { Write-Host ""; Write-Host "  $m" -ForegroundColor Red; Write-Host ""; exit 1 }
function Step([string] $m) { Write-Host ""; Write-Host "== $m" -ForegroundColor Cyan }
function Say([string] $m) { Write-Host "  $m" -ForegroundColor DarkGray }

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Step "the list"
# Written from tools/own-scripts.json to a file and read back as UTF-8,
# rather than captured from node's output, which Windows PowerShell would
# decode in the console's code page.
$IndexFile = Join-Path ([System.IO.Path]::GetTempPath()) "norns-js-own-scripts-index.json"
Remove-Item $IndexFile -ErrorAction SilentlyContinue
Push-Location $Root
try { $report = (& node tools/build-own-scripts.mjs --index $IndexFile 2>&1 | Out-String) } finally { Pop-Location }
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $IndexFile)) { Write-Host $report; Die "tools/own-scripts.json could not be turned into the list." }
$indexText = [System.IO.File]::ReadAllText($IndexFile)
Remove-Item $IndexFile -ErrorAction SilentlyContinue
Say "the list is tools/own-scripts.json, as committed."
$index = $indexText | ConvertFrom-Json
$scripts = @($index.scripts)
if ($scripts.Count -eq 0) { Die "index.json names no script." }

Step "each script's repository, from outside"
$bad = @()
foreach ($s in $scripts) {
  $m = [regex]::Match([string]$s.repo, '^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)/?$')
  if (-not $m.Success) { $bad += "$($s.name): no GitHub repository in the list ($($s.repo))"; continue }
  $raw = "https://raw.githubusercontent.com/$($m.Groups[1].Value)/$($m.Groups[2].Value)/HEAD"
  if (-not $s.cover) { $bad += "$($s.name): no cover in the list"; continue }
  $missing = @()
  foreach ($f in @("$($s.name).lua", [string]$s.cover)) {
    try {
      $r = Invoke-WebRequest -Uri "$raw/$f" -Method Head -UseBasicParsing -TimeoutSec 30
      if ($r.StatusCode -ne 200) { $missing += $f }
    } catch { $missing += $f }
  }
  if ($missing.Count -gt 0) { $bad += "$($s.name): $($s.repo) does not answer for $($missing -join ', ') (private, missing, or not pushed?)" }
  else { Say "$($s.name)  $($s.repo)" }
}
if ($bad.Count -gt 0) {
  foreach ($b in $bad) { Write-Host "  $b" -ForegroundColor Red }
  Die "the list names something nobody could install. Nothing was published."
}

Step "github"
$gh = $null
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { $gh = "gh is not installed (https://cli.github.com)." }
else {
  $null = & gh auth status 2>&1
  if ($LASTEXITCODE -ne 0) { $gh = "gh is not logged in. Run: gh auth login" }
}
if ($null -ne $gh) {
  if ($Push) { Die $gh }
  # Showing what would go needs no GitHub: carry on as if it were empty.
  Say "$gh -- showing what would be published as if $Repo were empty."
  $exists = $false
} else {
  # A workflow file is refused without the `workflow` scope.
  $status = (& gh auth status 2>&1 | Out-String)
  if ($status -notmatch "'workflow'") {
    if ($Push) {
      Say "gh needs the 'workflow' scope to publish the scan's Action: asking for it (a browser opens) ..."
      & gh auth refresh -h github.com -s workflow
      if ($LASTEXITCODE -ne 0) { Die "gh auth refresh -s workflow failed: the scan's Action cannot be published without it." }
    } else {
      Say "gh has no 'workflow' scope yet: -Push will ask for it (gh auth refresh, in the browser)."
    }
  }
  $null = & gh repo view $Repo --json name 2>&1
  $exists = ($LASTEXITCODE -eq 0)
  if ($exists) { Say "$Repo is there." }
  elseif ($Push) {
    Say "creating $Repo, public ..."
    & gh repo create $Repo --public --disable-wiki --disable-issues --description "The list of the scripts made for norns-js, which its script store reads" | Out-Null
    if ($LASTEXITCODE -ne 0) { Die "gh repo create failed." }
    $exists = $true
  } else {
    Say "$Repo does not exist yet: -Push creates it, public."
  }
}

Step "the copy"
if (Test-Path $Work) { Remove-Item -Recurse -Force $Work -ErrorAction Stop }
if ($exists) {
  & git -c core.autocrlf=false clone --quiet "https://github.com/$Repo.git" $Work 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { Die "git clone of $Repo failed." }
} else {
  New-Item -ItemType Directory -Force $Work | Out-Null
  & git -C $Work init --quiet | Out-Null
}
# The list, its README and the scan, and nothing else: whatever else is
# there goes -- except what the scan's Action writes, which is its own.
$Kept = @(".git", "github.json", "github-checked.json")
Get-ChildItem $Work -Force | Where-Object { $Kept -notcontains $_.Name } | Remove-Item -Recurse -Force -ErrorAction Stop
[System.IO.File]::WriteAllText((Join-Path $Work "index.json"), $indexText)
foreach ($f in @("scan-github.mjs", "norns-repo.mjs")) {
  Copy-Item (Join-Path $Root "tools\$f") (Join-Path $Work $f) -ErrorAction Stop
}
New-Item -ItemType Directory -Force (Join-Path $Work ".github\workflows") | Out-Null
Copy-Item (Join-Path $Root "tools\scan-github.yml") (Join-Path $Work ".github\workflows\scan.yml") -ErrorAction Stop
$lines = @(
  "# norns-js-scripts",
  "",
  "The list of the scripts made for [norns-js](https://github.com/pinktentacle/norns-js), which its script store",
  "reads: ``index.json``. Each script is its own repository, named in the list, and the store installs it from there.",
  "",
  "``github.json`` is the norns scripts found on GitHub -- tagged norns, or saying norns in their description, each one",
  "read to check it is a norns script -- written daily by the Action in ``.github/workflows/scan.yml``",
  "(``scan-github.mjs``). The store shows them as a source of their own; nobody has reviewed them.",
  "",
  "Written by ``tools/publish-own-scripts.ps1`` in norns-js; changes made here are overwritten.",
  ""
)
foreach ($s in $scripts) { $lines += "- [$($s.name)]($($s.repo)) -- $($s.description)" }
$lines += ""
[System.IO.File]::WriteAllText((Join-Path $Work "README.md"), ($lines -join "`n"))

& git -C $Work -c core.autocrlf=false add -A
$changes = @(& git -C $Work -c core.autocrlf=false status --porcelain)
if ($changes.Count -eq 0) {
  Say "nothing to publish: $Repo already has exactly this list."
  Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
  exit 0
}
$changes | ForEach-Object { Say "  $_" }
$unexpected = @($changes | Where-Object { $_ -notmatch '\s(index\.json|README\.md|scan-github\.mjs|norns-repo\.mjs|\.github/workflows/scan\.yml)$' })
if ($unexpected.Count -gt 0) { Die ("only the list, its README and the scan may be published here, not: " + ($unexpected -join ", ")) }

if (-not $Push) {
  Write-Host ""
  Write-Host "  nothing sent. Run again with -Push to publish." -ForegroundColor Yellow
  Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
  exit 0
}

Step "publish"
& git -C $Work -c core.autocrlf=false -c user.name="John Doe" -c user.email="john.doe@example.com" commit --quiet -m ("list: " + (($scripts | ForEach-Object { $_.name }) -join ", ") + "; scan")
if ($LASTEXITCODE -ne 0) { Die "git commit failed." }
& git -C $Work branch -M main
if (-not ((& git -C $Work remote) -contains "origin")) { & git -C $Work remote add origin "https://github.com/$Repo.git" }
& git -C $Work push --quiet origin main 2>&1 | ForEach-Object { Say "$_" }
if ($LASTEXITCODE -ne 0) {
  # The scan's Action may have pushed in between: once more, on top of it.
  Say "the push was refused; taking what the Action pushed and trying once more ..."
  & git -C $Work -c core.autocrlf=false -c user.name="John Doe" -c user.email="john.doe@example.com" pull --quiet --rebase origin main 2>&1 | ForEach-Object { Say "$_" }
  & git -C $Work push --quiet origin main 2>&1 | ForEach-Object { Say "$_" }
  if ($LASTEXITCODE -ne 0) { Die "git push failed (a workflow file needs gh's 'workflow' scope: gh auth refresh -s workflow)." }
}
Say "published. The page reads https://raw.githubusercontent.com/$Repo/main/index.json"
Say "the scan's Action runs on this push and then daily; its list is https://raw.githubusercontent.com/$Repo/main/github.json"
Say "(raw.githubusercontent.com may show the old list for a few minutes)."
Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
