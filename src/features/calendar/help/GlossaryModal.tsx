// src/features/calendar/help/GlossaryModal.tsx
// 중앙 도움말 — 서비스 색·약어 범례 + 서비스 설명 + 자주 쓰는 용어 사전.
// 달력 툴바 "도움말" 버튼에서 열리며 전 역할(지원인력 포함)이 접근 가능하다.
"use client";
import { Modal } from "@/components/ui/Modal";
import { GLOSSARY, GLOSSARY_ORDER, SERVICE_DESCRIPTIONS } from "@/constants/glossary";
import { SERVICES, SERVICE_ABBR, SERVICE_COLOR_STYLES, DEFAULT_SERVICE_COLOR_STYLE } from "@/constants";

export function GlossaryModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="도움말 · 용어 안내">
      <div className="space-y-6 text-sm">
        <section>
          <h3 className="font-semibold text-foreground mb-2">서비스 색상</h3>
          <div className="flex flex-wrap gap-x-3 gap-y-2">
            {SERVICES.map((s) => {
              const st = SERVICE_COLOR_STYLES[s] ?? DEFAULT_SERVICE_COLOR_STYLE;
              return (
                <span key={s} className="flex items-center gap-1.5">
                  <span className={`${st.badge} px-1.5 py-0.5 rounded text-xs font-bold leading-none`}>
                    {SERVICE_ABBR[s] ?? s}
                  </span>
                  <span className="text-foreground">{s}</span>
                </span>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="font-semibold text-foreground mb-2">서비스 설명</h3>
          <dl className="space-y-1.5">
            {SERVICES.map((s) => (
              <div key={s} className="leading-relaxed">
                <dt className="inline font-medium text-foreground">{s}</dt>
                <dd className="inline text-muted-foreground"> — {SERVICE_DESCRIPTIONS[s]}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h3 className="font-semibold text-foreground mb-2">자주 쓰는 용어</h3>
          <dl className="space-y-3">
            {GLOSSARY_ORDER.filter((k) => GLOSSARY[k]).map((k) => (
              <div key={k}>
                <dt className="font-medium text-foreground">{GLOSSARY[k].term}</dt>
                <dd className="text-muted-foreground leading-relaxed">{GLOSSARY[k].def}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
