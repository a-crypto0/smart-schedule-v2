// src/features/help/ManualWorkspace.tsx
// 사용 설명서 화면(/help) — 짧은 연습 카드를 늘어놓고, "따라 하기"를 누르면 화면 구석에
// 단계 창(PracticeCoach)을 띄운 채 실제 화면으로 보낸다. 설명서를 보면서 바로 해 볼 수 있다.
"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { lessonsFor, type ManualLesson } from "@/features/help/manualLessons";
import { startPractice, usePracticeState } from "@/features/help/practiceStore";
import { useManualViewer } from "@/features/help/useManualViewer";

function LessonCard({ lesson, number, active, doneCount }: { lesson: ManualLesson; number: number; active: boolean; doneCount: number }) {
  const router = useRouter();
  const total = lesson.steps.length;
  const finished = doneCount >= total;
  const firstHref = lesson.steps.find((step) => step.href)?.href;

  const begin = () => {
    startPractice(lesson.id);
    if (firstHref) router.push(firstHref);
  };

  return (
    <article id={`lesson-${lesson.id}`} className="scroll-mt-20 rounded-2xl border border-border bg-card p-5 shadow-sm break-inside-avoid">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-lg font-bold text-accent-foreground" aria-hidden>
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-foreground">{lesson.title}</h2>
          <p className="mt-0.5 text-base text-muted-foreground">{lesson.summary}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            약 {lesson.minutes}분 · {total}단계
            {lesson.desktopOnly && " · 컴퓨터에서 해 주세요"}
            {doneCount > 0 && ` · ${finished ? "다 했어요 ✓" : `${doneCount}단계 했어요`}`}
          </p>
        </div>
      </div>

      <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">
        <span aria-hidden>🛡️ </span>{lesson.safety}
      </p>

      <ol className="mt-4 space-y-3">
        {lesson.steps.map((step, index) => (
          <li key={index} className="flex gap-3 text-base leading-relaxed text-foreground">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold text-muted-foreground" aria-hidden>
              {index + 1}
            </span>
            <div className="min-w-0">
              <p>{step.text}</p>
              {step.check && <p className="mt-1 text-sm text-muted-foreground">👀 {step.check}</p>}
            </div>
          </li>
        ))}
      </ol>

      <div className="no-print mt-5 flex flex-wrap items-center gap-2">
        <Button size="lg" onClick={begin} className={lesson.desktopOnly ? "hidden md:inline-flex" : undefined}>
          {active ? "이어서 따라 하기" : "따라 하기 시작"}
        </Button>
        {lesson.desktopOnly && (
          <p className="text-sm text-muted-foreground md:hidden">이 연습은 컴퓨터 화면에서 할 수 있어요.</p>
        )}
      </div>
    </article>
  );
}

export function ManualWorkspace() {
  const viewer = useManualViewer();
  const practice = usePracticeState();
  const lessons = lessonsFor(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:px-8 md:py-10">
      <header className="space-y-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-foreground md:text-3xl">사용 설명서</h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          짧은 연습 {lessons.length}개로 자주 쓰는 일을 익혀요. ‘따라 하기 시작’을 누르면 그 화면으로 가고,
          화면 구석에 할 일 순서가 떠 있어요. 한 단계를 하면 ☐를 눌러 체크하세요.
        </p>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
          <p className="font-semibold">연습해도 괜찮을까요?</p>
          <p className="mt-1">
            네. 보기만 하는 연습은 아무것도 바꾸지 않아요. 근무를 넣는 연습은 근무표를 복사한
            <strong> 연습장(시나리오)</strong>에서만 하니 실제 근무표·급여에는 들어가지 않아요.
            화면 위에 <strong>노란 띠</strong>가 보이면 연습장이에요.
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <Button variant="secondary" size="md" onClick={() => window.print()}>설명서 인쇄</Button>
          <Link
            href="/dashboard"
            className="inline-flex items-center rounded-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            홈으로
          </Link>
        </div>
      </header>

      <nav aria-label="연습 목록" className="no-print flex flex-wrap gap-2">
        {lessons.map((lesson, index) => (
          <a
            key={lesson.id}
            href={`#lesson-${lesson.id}`}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            {index + 1}. {lesson.title}
          </a>
        ))}
      </nav>

      <div className="space-y-5">
        {lessons.map((lesson, index) => (
          <LessonCard
            key={lesson.id}
            lesson={lesson}
            number={index + 1}
            active={practice.lessonId === lesson.id}
            doneCount={practice.done[lesson.id]?.length ?? 0}
          />
        ))}
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 text-base leading-relaxed text-foreground">
        <h2 className="text-lg font-bold">막혔을 때</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5">
          <li>잘못 눌렀으면 근무표 위쪽 ‘실행 취소’로 되돌릴 수 있어요.</li>
          <li>화면이 이상하면 새로고침(F5, 휴대폰은 아래로 당기기)을 해 보세요.</li>
          <li>그래도 안 되면 관리자에게 어떤 화면에서 무엇을 눌렀는지 알려 주세요.</li>
        </ul>
      </section>
    </div>
  );
}
