# FAMILY: build the family image on this PC and push it to GHCR, so the NAS
# can pull it without using GitHub Actions minutes.
#
#   powershell -File scripts/family/build-image.ps1          # build and push
#   powershell -File scripts/family/build-image.ps1 -NoPush  # build only
#
# Needs Docker Desktop running, and a GitHub CLI login that can write
# packages (once: gh auth refresh -s write:packages).

param([switch]$NoPush)

# Not 'Stop': docker writes its normal progress to stderr, which Windows
# PowerShell would treat as a failure. Exit codes are checked instead.
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

$image = 'ghcr.io/hemorocks/medikeep-family'
$sha = (git rev-parse --short HEAD).Trim()

docker build --platform linux/amd64 -f docker/Dockerfile -t "${image}:latest" -t "${image}:sha-$sha" .
if ($LASTEXITCODE -ne 0) { throw 'docker build failed' }

if ($NoPush) { Write-Host "Built ${image}:latest (sha-$sha), not pushed."; exit 0 }

# Piped through cmd: Windows PowerShell's own pipe to a native program
# mangles the token and GHCR answers "denied".
cmd /c "gh auth token | docker login ghcr.io -u HemoRocks --password-stdin"
if ($LASTEXITCODE -ne 0) { throw 'docker login to ghcr.io failed (gh auth refresh -s write:packages)' }

docker push "${image}:latest"
if ($LASTEXITCODE -ne 0) { throw 'docker push failed' }
docker push "${image}:sha-$sha"
Write-Host "Pushed ${image}:latest (sha-$sha)."
