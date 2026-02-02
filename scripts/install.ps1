$installDir = "$env:LOCALAPPDATA\vimeo2bunny"
$repo = "BunnyWay/vimeo2bunny"

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Write-Host "Downloading vimeo2bunny..."
Invoke-WebRequest -Uri "https://github.com/$repo/releases/latest/download/vimeo2bunny-win-x64.exe" -OutFile "$installDir\vimeo2bunny.exe"

Write-Host "Installed to $installDir\vimeo2bunny.exe"
Write-Host "Add to PATH: [Environment]::SetEnvironmentVariable('PATH', `$env:PATH + ';$installDir', 'User')"
