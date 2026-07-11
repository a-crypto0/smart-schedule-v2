# VibePilot Auto-Resume Watcher
# 사용법: PowerShell에서 실행 → .\watcher.ps1
# Claude가 한도 초과로 종료되면 자동으로 대기 후 재실행합니다
#
# 기본 대기 시간: 5시간 30분 + 버퍼 10분 = 총 5시간 40분
# (Pro 플랜 5시간 초기화 + 여유 시간)

param(
    [string]$ProjectPath = ".",
    [int]$RateLimitWaitHours = 5,
    [int]$RateLimitWaitMinutes = 30,
    [int]$BufferMinutes = 10,
    [string]$ResumePrompt = "이어서 계속해줘",
    [string]$StartPrompt = ""
)

# 총 대기 시간 (초)
# 예: 5h * 3600 + 30min * 60 + 10min * 60 = 20400초 = 340분
$TotalWaitSeconds = ($RateLimitWaitHours * 3600) + ($RateLimitWaitMinutes * 60) + ($BufferMinutes * 60)
$TotalWaitMinutes = [Math]::Round($TotalWaitSeconds / 60)

# ─────────────────────────────────────────
# 설정
# ─────────────────────────────────────────
$StateFile = Join-Path $ProjectPath "state.json"
$LogFile   = Join-Path $ProjectPath "watcher.log"
$MaxRetries = 10

function Write-Log {
    param([string]$Message, [string]$Level = "INFO")
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $line = "[$timestamp][$Level] $Message"
    Write-Host $line
    Add-Content -Path $LogFile -Value $line
}

function Read-StateJson {
    if (Test-Path $StateFile) {
        try { return Get-Content $StateFile -Raw | ConvertFrom-Json }
        catch { return $null }
    }
    return $null
}

function Is-TaskDone {
    $state = Read-StateJson
    if ($null -eq $state) { return $false }
    return $state.status -eq "DONE"
}

function Is-RateLimitSuspended {
    $state = Read-StateJson
    if ($null -eq $state) { return $false }
    return ($state.status -eq "SUSPENDED") -and ($state.suspend_reason -eq "rate_limit")
}

function Get-ResumeTime {
    $state = Read-StateJson
    if ($null -ne $state -and $null -ne $state.resume_at) {
        try { return [DateTime]::Parse($state.resume_at) }
        catch { return $null }
    }
    return $null
}

function Wait-UntilResumeTime {
    param([DateTime]$TargetTime)

    # resume_at 시간에 버퍼를 추가하여 안전하게 대기
    $SafeTime = $TargetTime.AddMinutes($BufferMinutes)
    $now = Get-Date

    if ($SafeTime -le $now) {
        Write-Log "재개 시간(+버퍼)이 이미 지났습니다. 즉시 재시작합니다."
        return
    }

    $waitMinutes = [Math]::Round(($SafeTime - $now).TotalMinutes, 1)
    Write-Log "재개 예정: $($SafeTime.ToString('MM/dd HH:mm:ss')) (약 ${waitMinutes}분 후, 버퍼 ${BufferMinutes}분 포함)"
    Write-Host ""
    Write-Host "  ⏳ 자동 재개까지 대기 중... (이 창을 닫지 마세요)" -ForegroundColor Yellow
    Write-Host ""

    while ((Get-Date) -lt $SafeTime) {
        $remaining = [Math]::Round(($SafeTime - (Get-Date)).TotalMinutes, 0)
        Write-Host "  ⏰ 재개까지 약 ${remaining}분 남음..." -ForegroundColor DarkYellow
        if ($remaining -gt 5) {
            Start-Sleep -Seconds 60
        } else {
            Start-Sleep -Seconds 30
        }
    }
}

function Wait-Default {
    # state.json에 resume_at이 없을 때 기본 대기
    $resumeTime = (Get-Date).AddSeconds($TotalWaitSeconds)
    Write-Log "재개 시간 정보 없음. 기본 대기 ${TotalWaitMinutes}분 후 재시도. (${RateLimitWaitHours}시간 ${RateLimitWaitMinutes}분 + 버퍼 ${BufferMinutes}분)"
    Write-Host ""
    Write-Host "  ⏳ 기본 대기 시작: ${TotalWaitMinutes}분 후 재개 (이 창을 닫지 마세요)" -ForegroundColor Yellow

    while ((Get-Date) -lt $resumeTime) {
        $remaining = [Math]::Round(($resumeTime - (Get-Date)).TotalMinutes, 0)
        Write-Host "  ⏰ 재개까지 약 ${remaining}분 남음..." -ForegroundColor DarkYellow
        if ($remaining -gt 5) {
            Start-Sleep -Seconds 60
        } else {
            Start-Sleep -Seconds 30
        }
    }
}

function Run-Claude {
    param([string]$Prompt)
    Write-Log "Claude 실행: $Prompt"
    $process = Start-Process -FilePath "claude" `
        -ArgumentList "-p", "`"$Prompt`"" `
        -WorkingDirectory $ProjectPath `
        -PassThru -NoNewWindow
    $process.WaitForExit()
    Write-Log "Claude 종료 (exit code: $($process.ExitCode))"
    return $process.ExitCode
}

# ─────────────────────────────────────────
# 메인 실행
# ─────────────────────────────────────────
Write-Host ""
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host "  VibePilot Auto-Resume Watcher" -ForegroundColor Cyan
Write-Host "  대기 설정: ${RateLimitWaitHours}시간 ${RateLimitWaitMinutes}분 + 버퍼 ${BufferMinutes}분" -ForegroundColor Gray
Write-Host "  이 창을 닫지 마세요" -ForegroundColor Yellow
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host ""

Write-Log "Watcher 시작. 총 대기: ${TotalWaitMinutes}분 (한도 초과 시)"

# 첫 실행 프롬프트 결정
$state = Read-StateJson
$isResume = ($null -ne $state) -and ($state.status -ne "DONE")

$currentPrompt = if ($isResume) {
    Write-Log "기존 작업 발견 (status: $($state.status)). 이어서 진행합니다."
    $ResumePrompt
} elseif ($StartPrompt -ne "") {
    Write-Log "새 작업 시작."
    $StartPrompt
} else {
    Write-Host "시작할 프롬프트를 입력하세요 (예: HRReport 프로젝트 만들어줘):" -ForegroundColor Green
    Read-Host
}

$retryCount = 0

while ($retryCount -lt $MaxRetries) {

    $exitCode = Run-Claude -Prompt $currentPrompt

    # 작업 완료 확인
    if (Is-TaskDone) {
        Write-Host ""
        Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Green
        Write-Host "  ✅ 모든 작업이 완료되었습니다!" -ForegroundColor Green
        Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Green
        Write-Log "작업 완료. Watcher 종료."
        break
    }

    # 한도 초과로 중단된 경우
    if (Is-RateLimitSuspended) {
        Write-Host ""
        Write-Host "  ⏸️  사용량 한도 초과 감지" -ForegroundColor Yellow

        $resumeTime = Get-ResumeTime
        if ($null -ne $resumeTime) {
            Wait-UntilResumeTime -TargetTime $resumeTime
        } else {
            Wait-Default
        }

        $currentPrompt = $ResumePrompt
        $retryCount++
        Write-Log "재시도 ${retryCount}/${MaxRetries}"
        Write-Host ""
        Write-Host "  🔄 자동 재개 시작..." -ForegroundColor Cyan
        continue
    }

    # 예상치 못한 종료 (컨텍스트 한도 등)
    Write-Host ""
    Write-Host "  ⚠️  예상치 못한 종료. 2분 후 재시도합니다..." -ForegroundColor Yellow
    Write-Log "예상치 못한 종료. 재시도 ${retryCount}/${MaxRetries}"
    Start-Sleep -Seconds 120

    $currentPrompt = $ResumePrompt
    $retryCount++
}

if ($retryCount -ge $MaxRetries) {
    Write-Host ""
    Write-Host "  ❌ 최대 재시도($MaxRetries)를 초과했습니다." -ForegroundColor Red
    Write-Host "     state.json 확인 후 수동으로 재시작하세요." -ForegroundColor Red
    Write-Log "최대 재시도 초과." "ERROR"
}

Write-Host ""
Read-Host "Enter를 눌러 창을 닫으세요"
