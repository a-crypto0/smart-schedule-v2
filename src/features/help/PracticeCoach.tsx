// src/features/help/PracticeCoach.tsx
// 따라 하기 창 — 설명서에서 연습을 시작하면 어느 화면으로 가도 구석에 떠 있는 단계 목록.
//
// 입력 창(Modal, z-50)이 열려도 순서를 볼 수 있게 그 위(z-[55])에 둔다. 대신 작게 붙여 두고
// 언제든 접을 수 있게 한다 — 컴퓨터는 오른쪽 아래, 휴대폰은 아래 탭 바로 위.
// ⚠️ 휴대폰에서 위쪽(머리줄 바로 밑)에 두면 접은 알약까지 근무표 상단 줄의 '더보기'와 머리줄 '가+'의
// 글자 크기 창을 덮었다 — 휴대폰 연습(화면 둘러보기·근무표 읽기·내 근무 시간)이 바로 그 단추를 누르라고
// 한다(A6-009). 위 줄은 비워 두고, 가리는 것이 있으면 휴대폰에서도 창을 왼쪽·오른쪽으로 옮길 수 있다.
"use client";
import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { findLesson } from "@/features/help/manualLessons";
import { resetLesson, setPracticeCollapsed, stopPractice, togglePracticeSide, toggleStep, usePracticeState } from "@/features/help/practiceStore";

export const HELP_HREF = "/help";

export function PracticeCoach() {
  const practice = usePracticeState();
  const pathname = usePathname();
  const lesson = findLesson(practice.lessonId);
  if (!lesson) return null;

  const done = practice.done[lesson.id] ?? [];
  const total = lesson.steps.length;
  const nextIndex = lesson.steps.findIndex((_, index) => !done.includes(index));
  const finished = nextIndex === -1;

  const position = clsx(
    "fixed z-[55] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4",
    practice.side === "left" ? "left-3 md:left-4" : "right-3 md:right-4",
  );

  if (practice.collapsed) {
    return (
      <button
        type="button"
        onClick={() => setPracticeCollapsed(false)}
        className={clsx(position, "no-print flex min-h-11 items-center gap-2 rounded-full border border-primary/30 bg-card px-4 text-sm font-semibold text-foreground shadow-lg hover:bg-muted")}
        aria-label={`따라 하기 펼치기 — ${lesson.title}, ${done.length}/${total}단계`}
      >
        <span aria-hidden>📘</span>
        따라 하기 {done.length}/{total}
      </button>
    );
  }

  return (
    <section
      aria-label={`따라 하기: ${lesson.title}`}
      className={clsx(position, "no-print flex max-h-[70dvh] w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-primary/30 bg-card shadow-2xl")}
    >
      <div className="flex items-start gap-2 border-b border-border bg-accent/60 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-muted-foreground">따라 하기 · {done.length}/{total}단계</p>
          <h2 className="truncate text-base font-bold text-foreground">{lesson.title}</h2>
        </div>
        <button
          type="button"
          onClick={togglePracticeSide}
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground"
          aria-label={practice.side === "left" ? "따라 하기 창을 오른쪽으로 옮기기" : "따라 하기 창을 왼쪽으로 옮기기"}
          title="창 위치 바꾸기"
        >
          <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16l-4-4 4-4M17 8l4 4-4 4M3 12h18" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => setPracticeCollapsed(true)}
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground"
          aria-label="따라 하기 작게 접기"
          title="작게 접기"
        >
          <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M20 12H4" />
          </svg>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-900">🛡️ {lesson.safety}</p>
        <ol className="space-y-2">
          {lesson.steps.map((step, index) => {
            const checked = done.includes(index);
            const current = index === nextIndex;
            const here = step.href ? pathname === step.href.split("?")[0] : false;
            return (
              <li
                key={index}
                className={clsx(
                  "rounded-xl border px-3 py-2.5",
                  current ? "border-primary bg-primary/5" : "border-transparent",
                )}
              >
                <label className="flex cursor-pointer gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStep(lesson.id, index)}
                    className="mt-0.5 size-5 shrink-0 accent-[hsl(var(--primary))]"
                    aria-label={`${index + 1}단계 했어요`}
                  />
                  <span className={clsx("text-sm leading-relaxed", checked ? "text-muted-foreground line-through" : "text-foreground")}>
                    <span className="font-bold">{index + 1}. </span>{step.text}
                  </span>
                </label>
                {!checked && step.check && (
                  <p className="ml-8 mt-1 text-xs leading-relaxed text-muted-foreground">👀 {step.check}</p>
                )}
                {!checked && step.href && !here && (
                  <Link
                    href={step.href}
                    className="ml-8 mt-1.5 inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    {step.hrefLabel ?? "이 화면 열기"} →
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
        {finished && (
          <p className="mt-3 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-accent-foreground">
            🎉 다 했어요! 설명서에서 다음 연습을 골라 보세요.
          </p>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-border px-3 py-2">
        <Link href={HELP_HREF} className="inline-flex min-h-9 items-center rounded-lg px-2 text-sm font-semibold text-primary hover:bg-muted">
          설명서로
        </Link>
        {done.length > 0 && (
          <button type="button" onClick={() => resetLesson(lesson.id)} className="min-h-9 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
            처음부터
          </button>
        )}
        <button type="button" onClick={stopPractice} className="ml-auto min-h-9 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          그만하기
        </button>
      </div>
    </section>
  );
}
