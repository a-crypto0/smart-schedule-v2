// src/features/dashboard/pwa/InstallPrompt.tsx
// 홈 화면 설치 안내 — Android는 네이티브 설치 프롬프트, iOS Safari는 수동 안내.
// 이미 설치(standalone)되었거나 사용자가 닫은 경우 표시하지 않는다.
"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "pwaInstallDismissed";

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function InstallPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch { /* storage 불가 환경 무시 */ }
    if (isStandalone()) return;
    setDismissed(false);
    if (isIos()) setShowIosGuide(true);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage 불가 환경 무시 */ }
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setDismissed(true);
    setInstallEvent(null);
  };

  if (dismissed || (!installEvent && !showIosGuide)) return null;

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3.5 flex items-start gap-3">
      <span className="shrink-0 w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v12m0 0l-4-4m4 4l4-4m-9 8h10" />
        </svg>
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-base font-semibold text-foreground">홈 화면에 추가하면 앱처럼 쓸 수 있어요</p>
        {installEvent ? (
          <p className="text-sm text-muted-foreground mt-0.5">
            설치하면 홈 화면 아이콘으로 바로 근무표를 열 수 있습니다.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground mt-0.5">
            Safari 하단의 공유 버튼{" "}
            {/* iOS 공유 아이콘 (사각형 + 위 화살표) — 글자만으로 못 찾는 사용자를 위한 그림 */}
            <span aria-hidden="true" className="inline-flex items-center justify-center w-6 h-6 align-middle rounded border border-border bg-card text-blue-500">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12l-4 4m4-4l4 4" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 11H5a1 1 0 00-1 1v8a1 1 0 001 1h14a1 1 0 001-1v-8a1 1 0 00-1-1h-1" />
              </svg>
            </span>{" "}
            을 누른 뒤 <span className="font-semibold text-foreground">&ldquo;홈 화면에 추가&rdquo;</span>를 선택하세요.
          </p>
        )}
        <div className="flex items-center gap-2 mt-2.5">
          {installEvent && (
            <Button size="sm" onClick={install}>앱으로 설치</Button>
          )}
          <Button variant="ghost" size="sm" onClick={dismiss} className="text-muted-foreground">
            다시 보지 않기
          </Button>
        </div>
      </div>
    </div>
  );
}
