// src/components/ui/InfoTip.tsx
// 라벨 옆 "?" 도움말 팝오버 — 터치에서도 동작(hover title=과 달리 클릭 토글). 바깥 클릭·Esc로 닫는다.
// 내용은 두 가지다: GLOSSARY 용어(`termKey`·`entry` — 용어 이름 + 정의)와 자유 문구(`text` + 스크린리더 `label`).
// 예전에는 HelpTip(자유 문구)·InfoTip(용어집) 두 컴포넌트였다 — 상태·닫기·접근성은 이제 한 벌이고,
// 두 계열의 모양과 닫는 방법(자유 문구만 바깥 터치로도 닫힘)은 아래 표에 그대로 남겼다(A6-072).
"use client";
import { useCallback, useId, useRef, useState } from "react";
import { GLOSSARY, type GlossaryEntry } from "@/constants/glossary";
import { useDismissable } from "@/components/ui/useDismissable";

type Props =
  | {
      /** GLOSSARY 키로 참조 (termKey 또는 entry 중 하나) */
      termKey?: string;
      /** 직접 항목 전달 */
      entry?: GlossaryEntry;
      text?: undefined;
      label?: undefined;
      className?: string;
    }
  | {
      /** 용어집에 없는 자유 문구 */
      text: string;
      /** 스크린리더용 라벨 (기본: "도움말") */
      label?: string;
      termKey?: undefined;
      entry?: undefined;
      className?: string;
    };

/** 계열별 모양·동작. 둘을 하나로 맞추면 화면이 바뀌므로 묶을 때 그대로 옮겼다. */
const TIP_KINDS = {
  term: {
    root: "",
    button: () =>
      "inline-flex items-center justify-center w-6 h-6 rounded-full bg-muted text-muted-foreground text-xs font-bold leading-none hover:bg-primary/10 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/30",
    // 라벨이 굵을 수 있으므로 font-normal로 초기화. 오른쪽 경계 넘침은 max-w로 완화.
    bubble: "absolute left-0 top-7 z-50 w-64 max-w-[80vw] rounded-lg border border-border bg-card p-3 text-left text-sm font-normal shadow-lg",
    dismissOnTouch: false,
    // 라벨(<label>) 안에 놓여도 체크박스가 토글되지 않게 기본 동작까지 막는다.
    preventDefault: true,
    stopBubbleClick: true,
  },
  text: {
    root: "no-print",
    button: (open: boolean) =>
      `w-5 h-5 rounded-full text-xs font-bold inline-flex items-center justify-center transition-colors ${
        open ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-primary/10 hover:text-primary"
      }`,
    bubble: "absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 w-60 max-w-[80vw] rounded-lg border border-border bg-card px-3 py-2 text-sm font-normal leading-relaxed text-foreground shadow-lg whitespace-normal text-left normal-case tracking-normal",
    dismissOnTouch: true,
    preventDefault: false,
    stopBubbleClick: false,
  },
} as const;

export function InfoTip(props: Props) {
  const { className = "" } = props;
  const term = props.text === undefined ? (props.entry ?? (props.termKey ? GLOSSARY[props.termKey] : undefined)) : undefined;
  const kind = TIP_KINDS[props.text === undefined ? "term" : "text"];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const bubbleId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismissable(ref, open, close, { touch: kind.dismissOnTouch, escape: true });

  if (props.text === undefined && !term) return null;
  const ariaLabel = term ? `${term.term} 설명` : (props.label ?? "도움말");

  return (
    <span ref={ref} className={`relative inline-flex align-middle ${kind.root} ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (kind.preventDefault) e.preventDefault();
          setOpen((v) => !v);
        }}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? bubbleId : undefined}
        className={kind.button(open)}
      >
        ?
      </button>
      {open && (
        <span
          id={bubbleId}
          role="tooltip"
          className={kind.bubble}
          onClick={kind.stopBubbleClick ? (e) => e.stopPropagation() : undefined}
        >
          {term ? (
            <>
              <span className="block font-semibold text-foreground mb-1">{term.term}</span>
              <span className="block text-muted-foreground leading-relaxed">{term.def}</span>
            </>
          ) : (
            props.text
          )}
        </span>
      )}
    </span>
  );
}
