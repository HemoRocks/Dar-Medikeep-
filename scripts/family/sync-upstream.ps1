# Sync the family fork with upstream MediKeep from this computer.
# Use it when the automatic sync PR has conflicts, or to sync right away.
#
#   ./scripts/family/sync-upstream.ps1          # update main, merge into family
#   ./scripts/family/sync-upstream.ps1 -Push    # ...and push both branches

param([switch]$Push)
$ErrorActionPreference = 'Stop'

function Invoke-Git { git @args; if ($LASTEXITCODE -ne 0) { throw "git $args failed" } }

if (git status --porcelain) { throw 'Working tree has uncommitted changes. Commit or stash them first.' }

if (-not (git remote | Select-String -Quiet '^upstream$')) {
    Invoke-Git remote add upstream https://github.com/afairgiant/MediKeep.git
}

Invoke-Git fetch upstream main
Invoke-Git fetch origin

Invoke-Git checkout main
Invoke-Git merge --ff-only upstream/main

Invoke-Git checkout family
Invoke-Git merge --ff-only origin/family
git merge --no-edit main
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host 'Merge conflicts. Resolve the files listed by "git status", then run:' -ForegroundColor Yellow
    Write-Host '  git add <files>; git commit' -ForegroundColor Yellow
    Write-Host 'and push with: git push origin main family' -ForegroundColor Yellow
    exit 1
}

if ($Push) {
    Invoke-Git push origin main family
    Write-Host 'Pushed. The family image will rebuild on GitHub Actions.'
} else {
    Write-Host 'Merged locally. Push with: git push origin main family'
}
