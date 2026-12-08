Write-Host "DEMARRAGE DU TUNNEL CLOUDFLARE ILLIMITE (Port 3402)..." -ForegroundColor Cyan
while ($true) {
    npx --yes cloudflared tunnel --url http://localhost:3402
    Start-Sleep -Seconds 5
}
