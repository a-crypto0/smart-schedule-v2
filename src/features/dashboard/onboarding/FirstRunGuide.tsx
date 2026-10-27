// src/features/dashboard/onboarding/FirstRunGuide.tsx
// 첫 로그인 1회성 안내 — 고령 사용자를 위한 짧고 큰 글씨의 단계 카드.
// localStorage("onboardingSeen") 플래그로 1회만 노출(InstallPrompt와 동일 패턴).
// 역할별로 내용이 다르다(지원인력=조회 중심, 관리/복지사=근무 만들기 중심).
"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

const SEEN_KEY = "onboardingSeen";

const MANUAL_HINT = "‘사용 설명서 · 연습’(휴대폰은 맨 위 책 모양 단추)을 열고 ‘따라 하기 시작’을 누르면, 순서가 화면 구석에 떠 있는 채로 실제 화면에서 연습할 수 있어요. 근무 넣기 연습은 복사본에서 해서 실제 근무표는 바뀌지 않아요.";

interface Step {
  title: string;
  body: React.ReactNode;
}

function buildSteps(isWorkerOnly: boolean, canWrite: boolean): Step[] {
  if (isWorkerOnly) {
    return [
      { title: "환영합니다 👋", body: "이 앱에서 내 근무 일정을 확인할 수 있어요. 아래 ‘근무표’ 탭(컴퓨터는 왼쪽 메뉴)에서 봅니다." },
      { title: "큰 글씨 목록으로 보기", body: "근무표는 ‘목록’ 보기를 누르면 큰 글씨로 편하게 볼 수 있어요. (휴대폰에서는 목록 보기가 기본입니다.)" },
      { title: "글자가 작다면", body: "왼쪽 메뉴 아래쪽(휴대폰은 화면 맨 위 ‘가+’ 버튼)의 ‘화면 글자 크기’에서 글자를 더 크게 키울 수 있어요." },
      { title: "연습해 보기", body: MANUAL_HINT },
    ];
  }
  if (canWrite) {
    return [
      { title: "환영합니다 👋", body: "근무표를 만들고 관리하는 앱이에요. 아래 3단계만 기억하면 됩니다." },
      { title: "① 대상자를 고르세요", body: "근무표 위쪽 ‘대상자’ 칸에서 담당 대상자를 선택하면 근무가 나타납니다. 홈의 ‘담당 대상자 근무표’를 누르면 한 번에 골라진 채로 열려요." },
      { title: "② 근무를 추가하세요", body: "파란색 ‘+ 근무 추가’ 버튼이나 날짜 칸의 ‘+’를 눌러 근무를 넣습니다. 새 달은 ‘이달 채우기’에서 지난달 복사·패턴으로 한 번에 채워요. ‘근무’는 서비스 제공 일정, ‘할 일’은 메모예요." },
      { title: "③ 도움이 필요하면", body: "어려운 용어 옆의 ‘?’ 또는 근무표의 ‘도움말’을 눌러 설명을 볼 수 있어요. 글자 크기는 왼쪽 메뉴 아래쪽에서 키웁니다." },
      { title: "연습해 보기", body: MANUAL_HINT },
    ];
  }
  return [
    { title: "환영합니다 👋", body: "‘근무표’ 탭에서 일정을 확인할 수 있어요." },
    { title: "글자 크기", body: "왼쪽 메뉴 아래쪽(휴대폰은 화면 맨 위 ‘가+’ 버튼)의 ‘화면 글자 크기’에서 글자를 더 크게 키울 수 있어요." },
  ];
}

export function FirstRunGuide({ isWorkerOnly, canWrite }: { isWorkerOnly: boolean; canWrite: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  // 최초 1회만: 저장된 플래그가 없으면 mount 후 노출 (SSR-safe: 초기 open=false)
  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY) === "1") return;
    } catch { /* storage 불가 환경 무시 */ }
    setOpen(true);
  }, []);

  const close = () => {
    setOpen(false);
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* storage 불가 환경 무시 */ }
  };

  const steps = buildSteps(isWorkerOnly, canWrite);
  if (!open || steps.length === 0) return null;

  const safeStep = Math.min(step, steps.length - 1);
  const isLast = safeStep >= steps.length - 1;
  const cur = steps[safeStep];

  return (
    <Modal isOpen={open} onClose={close} title={cur.title}>
      <div className="space-y-5">
        <p className="text-base leading-relaxed text-foreground">{cur.body}</p>

        {/* 단계 표시 점 */}
        <div className="flex justify-center gap-1.5" aria-hidden="true">
          {steps.map((_, i) => (
            <span key={i} className={`w-2 h-2 rounded-full ${i === safeStep ? "bg-primary" : "bg-muted"}`} />
          ))}
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={close}
            className="text-sm text-muted-foreground hover:text-foreground min-h-[44px] px-1"
          >
            다시 보지 않기
          </button>
          <div className="flex items-center gap-2">
            {safeStep > 0 && (
              <Button variant="secondary" size="lg" onClick={() => setStep(safeStep - 1)}>이전</Button>
            )}
            {isLast ? (
              <Button size="lg" onClick={close}>시작하기</Button>
            ) : (
              <Button size="lg" onClick={() => setStep(safeStep + 1)}>다음</Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
