# ============================================================
# Retium Validator Node - Startup Script (Windows PowerShell)
# ============================================================
#
# Usage:
#   .\start_validator.ps1 -Role worker -Port 9500
#   .\start_validator.ps1 -Role suit -Port 9501
#
# This script:
#   1. Checks that all required files exist
#   2. Starts retium_node.exe with the correct flags
#   3. Saves all logs to a timestamped file in logs/
#   4. Shows live logs in the terminal
#   5. Auto-restarts the node if it crashes (up to 5 times)
#
# The node connects to no one. Once started it signs up with the network
# through the public RPC address below; the network then calls it on -Port,
# which must be open for inbound TCP. Ctrl+C stops it cleanly: the node signs
# off first. Killing the process (taskkill /F) skips the sign-off.
#
# ============================================================

param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("worker", "suit")]
    [string]$Role,

    [Parameter(Mandatory=$true)]
    [int]$Port
)

# --- Configuration ---
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

$NodeBinary = ".\retium_node.exe"
$IdentityDir = ".\identity"
$LogDir = ".\logs"
$MaxRestarts = 5
$RestartDelaySec = 10

# The network's public RPC address: sign-up, sign-off and status go through it.
$RpcUrl = "https://rpc.retium.org"

# --- Pre-flight checks ---
Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Retium Validator Node - Startup"           -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# Check binary exists
if (-not (Test-Path $NodeBinary)) {
    Write-Host "[ERROR] retium_node.exe not found in $ScriptDir" -ForegroundColor Red
    Write-Host "        Download the official signed binary from:" -ForegroundColor Red
    Write-Host "        https://github.com/Retium-Org/external_validators" -ForegroundColor Red
    exit 1
}

# Check identity directory and .sk file
if (-not (Test-Path $IdentityDir)) {
    Write-Host "[ERROR] identity/ folder not found." -ForegroundColor Red
    Write-Host "        Create it and place your .sk file inside:" -ForegroundColor Red
    Write-Host "        mkdir identity" -ForegroundColor Yellow
    Write-Host "        retium_keygen.exe --out identity\my_validator.sk" -ForegroundColor Yellow
    exit 1
}

$SkFiles = Get-ChildItem -Path $IdentityDir -Filter "*.sk" -ErrorAction SilentlyContinue
if ($SkFiles.Count -eq 0) {
    Write-Host "[ERROR] No .sk file found in identity/" -ForegroundColor Red
    Write-Host "        Generate your identity:" -ForegroundColor Red
    Write-Host "        retium_keygen.exe --out identity\my_validator.sk" -ForegroundColor Yellow
    exit 1
}

# Check genesis file
$GenesisFile = Join-Path $IdentityDir "genesis_validators.json"
if (-not (Test-Path $GenesisFile)) {
    # Try copying from pack root
    $RootGenesis = ".\genesis_validators.json"
    if (Test-Path $RootGenesis) {
        Copy-Item $RootGenesis $GenesisFile
        Write-Host "[INFO] Copied genesis_validators.json to identity/" -ForegroundColor Green
    } else {
        Write-Host "[ERROR] genesis_validators.json not found." -ForegroundColor Red
        Write-Host "        Copy it into the identity/ folder." -ForegroundColor Red
        exit 1
    }
}

# Create logs directory
if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir | Out-Null
}

# --- Display info ---
$SkFileName = $SkFiles[0].Name
Write-Host "  Role:           $Role" -ForegroundColor White
Write-Host "  Port:           $Port" -ForegroundColor White
Write-Host "  Identity:       identity\$SkFileName" -ForegroundColor White
Write-Host "  RPC:            $RpcUrl" -ForegroundColor White
Write-Host "  Inbound port:   $Port (TCP, must be open)" -ForegroundColor White
Write-Host "  Log directory:  logs\" -ForegroundColor White
Write-Host ""

# --- Start node with auto-restart ---
$RestartCount = 0

while ($RestartCount -lt $MaxRestarts) {
    $Timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
    $LogFile = Join-Path $LogDir "retium_${Role}_${Timestamp}.log"

    Write-Host "[START] Starting Retium node (attempt $($RestartCount + 1)/$MaxRestarts)..." -ForegroundColor Green
    Write-Host "[START] Logs: $LogFile" -ForegroundColor Gray
    Write-Host "[START] Press Ctrl+C to stop" -ForegroundColor Gray
    Write-Host ""
    Write-Host "--- Node output ---" -ForegroundColor DarkGray

    # Start the node process, tee output to both console and log file
    $NodeArgs = "--join-network --role $Role --port $Port --rpc-url $RpcUrl"

    # Use Start-Process to capture output while showing it live
    $proc = Start-Process -FilePath $NodeBinary `
        -ArgumentList $NodeArgs `
        -NoNewWindow `
        -PassThru `
        -RedirectStandardOutput "$LogFile.stdout" `
        -RedirectStandardError "$LogFile.stderr"

    # Tail both stdout and stderr to console while node runs
    $tailJob = Start-Job -ScriptBlock {
        param($stdout, $stderr)
        $lastStdout = 0
        $lastStderr = 0
        while ($true) {
            Start-Sleep -Milliseconds 500
            if (Test-Path $stdout) {
                $content = Get-Content $stdout -ErrorAction SilentlyContinue
                if ($content -and $content.Count -gt $lastStdout) {
                    $content[$lastStdout..($content.Count - 1)] | ForEach-Object { Write-Output $_ }
                    $lastStdout = $content.Count
                }
            }
            if (Test-Path $stderr) {
                $content = Get-Content $stderr -ErrorAction SilentlyContinue
                if ($content -and $content.Count -gt $lastStderr) {
                    $content[$lastStderr..($content.Count - 1)] | ForEach-Object { Write-Output $_ }
                    $lastStderr = $content.Count
                }
            }
        }
    } -ArgumentList "$LogFile.stdout", "$LogFile.stderr"

    # Show tail output in real-time
    $nodeExited = $false
    try {
        while (-not $proc.HasExited) {
            Receive-Job -Job $tailJob -ErrorAction SilentlyContinue | Write-Host
            Start-Sleep -Milliseconds 500
        }
        $nodeExited = $true
    }
    finally {
        if (-not $nodeExited) {
            # Ctrl+C reached the node too (same console): it signs off, then
            # exits. Give it time; kill it only if it does not exit.
            Write-Host ""
            Write-Host "[STOP] Ctrl+C - node is signing off..." -ForegroundColor Yellow

            if (-not $proc.WaitForExit(10000)) {
                $proc.Kill()
                $proc.WaitForExit(5000) | Out-Null
            }

            Stop-Job -Job $tailJob -ErrorAction SilentlyContinue
            Remove-Job -Job $tailJob -Force -ErrorAction SilentlyContinue

            # Merge log files
            if (Test-Path "$LogFile.stdout") {
                Get-Content "$LogFile.stdout" | Out-File $LogFile -Append
                Remove-Item "$LogFile.stdout" -ErrorAction SilentlyContinue
            }
            if (Test-Path "$LogFile.stderr") {
                Get-Content "$LogFile.stderr" | Out-File $LogFile -Append
                Remove-Item "$LogFile.stderr" -ErrorAction SilentlyContinue
            }

            Write-Host "[STOP] Node stopped. Log saved to: $LogFile" -ForegroundColor Yellow
            exit 0
        }
    }

    # Node exited on its own
    Stop-Job -Job $tailJob -ErrorAction SilentlyContinue
    Remove-Job -Job $tailJob -Force -ErrorAction SilentlyContinue

    # Merge log files
    if (Test-Path "$LogFile.stdout") {
        Get-Content "$LogFile.stdout" | Out-File $LogFile -Append
        Remove-Item "$LogFile.stdout" -ErrorAction SilentlyContinue
    }
    if (Test-Path "$LogFile.stderr") {
        Get-Content "$LogFile.stderr" | Out-File $LogFile -Append
        Remove-Item "$LogFile.stderr" -ErrorAction SilentlyContinue
    }

    $ExitCode = $proc.ExitCode
    if ($ExitCode -eq 0) {
        # A clean stop (the node signed off): not a crash, no restart.
        Write-Host ""
        Write-Host "[STOP] Node signed off and stopped. Log saved to: $LogFile" -ForegroundColor Yellow
        exit 0
    }
    Write-Host ""
    Write-Host "[CRASH] Node exited with code $ExitCode" -ForegroundColor Red
    Write-Host "[CRASH] Log saved to: $LogFile" -ForegroundColor Red

    $RestartCount++

    if ($RestartCount -lt $MaxRestarts) {
        Write-Host "[RESTART] Restarting in $RestartDelaySec seconds... ($RestartCount/$MaxRestarts)" -ForegroundColor Yellow
        Start-Sleep -Seconds $RestartDelaySec
    }
}

Write-Host ""
Write-Host "[FATAL] Node crashed $MaxRestarts times. Giving up." -ForegroundColor Red
Write-Host "        Check the logs in logs/ for error details." -ForegroundColor Red
Write-Host "        Common issues:" -ForegroundColor Red
Write-Host "        - Binary signature failed: download fresh binary" -ForegroundColor Red
Write-Host "        - Unknown validator: register before starting (see HOW_TO_BECOME_VALIDATOR.md)" -ForegroundColor Red
Write-Host "        - Port in use: choose a different --Port" -ForegroundColor Red
exit 1
