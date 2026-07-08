// src/components/onboarding/WelcomeGuide.tsx
// 첫 로그인 1회 안내 오버레이 — 역할별 2~3장 슬라이드로 핵심 동선만 소개한다.
// 한 번 닫으면 localStorage("welcomeGuideSeen")로 다시 표시하지 않는다.
"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { isWorkerOnlyUser, canEditScheduling } from "@/utils/roles";
import { Button } from "@/components/ui/Button";

const SEEN_KEY = "welcomeGuideSeen";

interface Slide {
  icon: React.ReactNode;
  title: string;
  body: string;
}

const CalendarIcon = (
  <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
);
const HomeIcon = (
  <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l9-9 9 9M5 10v10a1 1 0 001 1h4a1 1 0 001-1v-5h2v5a1 1 0 001 1h4a1 1 0 001-1V10" />
  </svg>
);
const FontIcon = (
  <span className="text-3xl font-bold leading-none" aria-hidden="true">가<span className="text-lg align-top">+</span></span>
);
const SettingsIcon = (
  <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const WORKER_SLIDES: Slide[] = [
  {
    icon: HomeIcon,
    title: "홈에서 다음 근무를 확인하세요",
    body: "로그인하면 보이는 이 홈 화면 맨 위에 나의 다음 근무가 크게 표시됩니다. 화면 아래 탭에서 홈과 달력을 오갈 수 있습니다.",
  },
  {
    icon: CalendarIcon,
    title: "달력 탭에서 이번 달 근무를 보세요",
    body: "달력 탭을 누르면 이번 달 나의 근무가 날짜순 목록으로 나옵니다. 근무를 누르면 자세한 내용을 볼 수 있습니다.",
  },
  {
    icon: FontIcon,
    title: "글자가 작으면 키울 수 있어요",
    body: "화면 오른쪽 위의 \"가+\" 버튼을 누르면 글자 크기를 '크게' 또는 '아주 크게'로 바꿀 수 있습니다.",
  },
];

const EDITOR_SLIDES: Slide[] = [
  {
    icon: CalendarIcon,
    title: "달력에서 날짜를 눌러 근무를 등록하세요",
    body: "달력 화면에서 원하는 날짜를 누르면 근무·일정 추가 메뉴가 열립니다. 먼저 상단의 \"대상자\" 필터에서 대상자를 선택해야 달력에 근무가 표시됩니다.",
  },
  {
    icon: SettingsIcon,
    title: "설정에서 대상자와 패턴을 관리하세요",
    body: "설정 메뉴에서 대상자 등록·한도 설정, 반복 근무 패턴 만들기를 할 수 있습니다. 만든 패턴은 달력 화면의 \"패턴\" 버튼으로 원하는 달에 적용합니다.",
  },
  {
    icon: FontIcon,
    title: "글자 크기와 요약을 활용하세요",
    body: "화면 오른쪽 위의 \"가+\" 버튼으로 글자를 키울 수 있고, 달력의 \"요약\" 패널에서 대상자별 한도와 사용 시간을 확인할 수 있습니다.",
  },
];

export function WelcomeGuide() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!user) return;
    try {
      if (localStorage.getItem(SEEN_KEY) === "1") return;
    } catch { /* storage 불가 환경 무시 */ }
    setVisible(true);
  }, [user]);

  if (!visible || !user) return null;

  const slides = isWorkerOnlyUser(user) || !canEditScheduling(user) ? WORKER_SLIDES : EDITOR_SLIDES;
  const slide = slides[Math.min(step, slides.length - 1)];
  const isLast = step >= slides.length - 1;

  const close = () => {
    setVisible(false);
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* storage 불가 환경 무시 */ }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/50" role="dialog" aria-modal="true" aria-label="시작 안내">
      <div className="w-full max-w-sm rounded-2xl bg-card border border-border shadow-xl p-6 text-center">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
          {slide.icon}
        </div>
        <h2 className="text-lg font-bold text-foreground">{slide.title}</h2>
        <p className="text-base text-muted-foreground mt-2 leading-relaxed">{slide.body}</p>

        {/* 단계 표시 점 */}
        <div className="flex items-center justify-center gap-1.5 mt-5" aria-label={`${slides.length}장 중 ${step + 1}번째`}>
          {slides.map((_, i) => (
            <span key={i} className={`w-2 h-2 rounded-full ${i === step ? "bg-primary" : "bg-border"}`} />
          ))}
        </div>

        <div className="flex gap-2 mt-5">
          <Button variant="secondary" className="h-12 flex-1 text-base" onClick={close}>
            건너뛰기
          </Button>
          <Button
            className="h-12 flex-1 text-base"
            onClick={() => (isLast ? close() : setStep((s) => s + 1))}
          >
            {isLast ? "시작하기" : "다음"}
          </Button>
        </div>
      </div>
    </div>
  );
}
