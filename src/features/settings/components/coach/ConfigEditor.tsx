// src/features/settings/components/coach/ConfigEditor.tsx
// 주거코치 근무 코드 프리셋 + 코치별 급여 파라미터 편집(admin 전용). 저장은 한 요청이 두 문서(프리셋·급여 파라미터 — 설계 D3-06)를 쓴다.
"use client";
import { useState, useEffect } from "react";
import { saveHouseCoachConfig } from "@/services/house-coach.service";
import { Button } from "@/components/ui/Button";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { isReservedRosterCode, rosterCodeKey } from "@/domain/shared/csv/houseCoachRoster";
import toast from "react-hot-toast";
import type { CoachPayrollView } from "@/domain/payroll/coachPayroll";
import type { Worker, HouseCoachConfig, HouseCoachShiftPreset, HouseCoachPayParams } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";

const NEW_PRESET: HouseCoachShiftPreset = {
  code: "", startTime: "20:00", endTime: "09:00", isOvernightEnd: true,
  breakMinutes: 180, nightBreakMinutes: 180,
};

const DEFAULT_PARAMS: HouseCoachPayParams = { dailyContractHours: 8, weeklyRestEligible: true };

// ── 근무 코드 프리셋 + 코치별 급여 파라미터 편집 (admin 전용) ────────────────
/** 저장 전 프리셋 검사 — 서버(`src/server/routes/house-coach-config.ts`)와 같은 판정. 문제가 없으면 null. */
function presetsError(presets: HouseCoachShiftPreset[]): string | null {
  const codes = presets.map((preset) => preset.code.trim());
  if (codes.some((code) => code.length === 0)) return "코드 이름을 입력해주세요.";
  // 근무표 가져오기가 먼저 다르게 읽는 글자, 대소문자만 다른 코드(설계 D5-04).
  const reserved = codes.find(isReservedRosterCode);
  if (reserved !== undefined) {
    return `'${reserved}'은(는) 근무 코드로 쓸 수 없습니다. 주휴·연차·교육·회의나 '공'으로 시작하는 글자는 근무표 칸에서 다른 뜻입니다.`;
  }
  if (new Set(codes.map(rosterCodeKey)).size !== codes.length) return "코드 이름이 중복됩니다(대소문자만 달라도 같은 코드입니다).";
  if (presets.some((preset) => preset.nightBreakMinutes > preset.breakMinutes)) return "야간대 휴게는 전체 휴게시간을 넘을 수 없습니다.";
  return null;
}

/** `coachPay`가 null이면 급여 파라미터를 아직 받지 못했다 — 그동안 저장을 막는다(빈 값으로 덮지 않게). */
export function ConfigEditor({ coaches, config, coachPay }: { coaches: Worker[]; config: HouseCoachConfig | null; coachPay: CoachPayrollView | null }) {
  const [presets, setPresets] = useState<HouseCoachShiftPreset[]>([]);
  const [params, setParams] = useState<Record<string, HouseCoachPayParams>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // 저장 전 편집을 보호: dirty 상태가 아닐 때만 서버 값으로 동기화
  useEffect(() => {
    if (dirty) return;
    setPresets(config?.presets ?? []);
    setParams(coachPay?.coachParams ?? {});
  }, [config, coachPay, dirty]);

  const setPreset = (index: number, patch: Partial<HouseCoachShiftPreset>) => {
    setPresets((prev) => prev.map((preset, i) => (i === index ? { ...preset, ...patch } : preset)));
    setDirty(true);
  };

  const setCoachParams = (coachId: string, patch: Partial<HouseCoachPayParams>) => {
    setParams((prev) => ({
      ...prev,
      [coachId]: { ...(prev[coachId] ?? DEFAULT_PARAMS), ...patch },
    }));
    setDirty(true);
  };

  async function handleSave() {
    if (saving || !coachPay) return;
    const error = presetsError(presets);
    if (error) {
      toast.error(error);
      return;
    }
    setSaving(true);
    try {
      // teamId 빈 문자열은 미설정으로 정규화(서버가 빈 문자열을 거부하므로 필드 자체를 제거)
      const cleanedParams: Record<string, HouseCoachPayParams> = {};
      for (const [coachId, value] of Object.entries(params)) {
        const teamId = value.teamId?.trim();
        cleanedParams[coachId] = teamId
          ? { ...value, teamId }
          : { dailyContractHours: value.dailyContractHours, weeklyRestEligible: value.weeklyRestEligible };
      }
      await saveHouseCoachConfig({
        presets: presets.map((preset) => ({ ...preset, code: preset.code.trim() })),
        coachParams: cleanedParams,
      });
      setDirty(false);
      toast.success("설정이 저장됐습니다.");
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "설정 저장 중 오류가 발생했습니다."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-base font-semibold text-foreground">근무 코드 관리</h4>
          <p className="text-sm text-muted-foreground">
            코드 = 시간대 + 휴게. 야간대(22~06시) 휴게만 야간근로에서 빠집니다 (예: N10 야간 5h, 휴게가 주간이면 8h)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { setPresets((prev) => [...prev, { ...NEW_PRESET }]); setDirty(true); }}>
            코드 추가
          </Button>
          <Button type="button" size="sm" onClick={handleSave} disabled={saving || !coachPay || (!dirty && !coachPay.legacy)}>
            {saving ? "저장 중..." : "설정 저장"}
          </Button>
        </div>
      </div>

      <div className="border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">코드</th>
              <th className="px-3 py-2 text-left font-medium">시작</th>
              <th className="px-3 py-2 text-left font-medium">종료</th>
              <th className="px-3 py-2 text-center font-medium">익일</th>
              <th className="px-3 py-2 text-right font-medium">휴게(분)</th>
              <th className="px-3 py-2 text-right font-medium">야간대 휴게(분)</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {presets.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-4 text-center text-sm text-muted-foreground">
                  등록된 근무 코드가 없습니다. 예: N10 = 20:00~익9:00, 휴게 180분(야간대 180분)
                </td>
              </tr>
            ) : presets.map((preset, index) => (
              <tr key={index} className="bg-card">
                <td className="px-3 py-1.5">
                  <input
                    type="text"
                    value={preset.code}
                    onChange={(e) => setPreset(index, { code: e.target.value })}
                    className="settings-input w-20"
                    placeholder="N10"
                    aria-label="코드 이름"
                  />
                </td>
                <td className="px-3 py-1.5">
                  <TimeInput value={preset.startTime} onChange={(value) => setPreset(index, { startTime: value })} className="settings-input w-28" aria-label="시작 시각" />
                </td>
                <td className="px-3 py-1.5">
                  <TimeInput value={preset.endTime} onChange={(value) => setPreset(index, { endTime: value })} className="settings-input w-28" aria-label="종료 시각" />
                </td>
                <td className="px-3 py-1.5 text-center">
                  <input type="checkbox" checked={preset.isOvernightEnd} onChange={(e) => setPreset(index, { isOvernightEnd: e.target.checked })} className="w-4 h-4 accent-purple-600" aria-label="익일 종료" />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <input
                    type="number" min={0} step={30} value={preset.breakMinutes}
                    onChange={(e) => setPreset(index, { breakMinutes: Math.max(0, Number(e.target.value)) })}
                    className="settings-input w-20 text-right" aria-label="휴게 분"
                  />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <input
                    type="number" min={0} step={30} value={preset.nightBreakMinutes}
                    onChange={(e) => setPreset(index, { nightBreakMinutes: Math.max(0, Number(e.target.value)) })}
                    className="settings-input w-20 text-right" aria-label="야간대 휴게 분"
                  />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    onClick={() => { setPresets((prev) => prev.filter((_, i) => i !== index)); setDirty(true); }}
                    className="px-2 py-1 text-xs text-destructive hover:bg-destructive/10 rounded"
                  >
                    삭제
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <CoachParamsSection coaches={coaches} params={params} legacy={coachPay?.legacy === true} onChange={setCoachParams} />
    </div>
  );
}

/** 코치별 급여 파라미터 표. `legacy`면 옛 위치(사회복지사·주거코치도 읽는 문서)에 남은 사본을 옮기라고 알린다(설계 D3-06). */
function CoachParamsSection({ coaches, params, legacy, onChange }: {
  coaches: Worker[];
  params: Record<string, HouseCoachPayParams>;
  legacy: boolean;
  onChange: (coachId: string, patch: Partial<HouseCoachPayParams>) => void;
}) {
  return (
    <>
      <div>
        <h4 className="text-base font-semibold text-foreground">코치별 급여 파라미터</h4>
        <p className="text-sm text-muted-foreground">
          1일 소정근로시간은 주휴수당 인정시간·유급휴일수당·연차수당 계산에 쓰입니다.
          주 15시간 미만 대체 인력은 &quot;주휴·유급휴일 대상&quot;을 해제하세요.
          <strong className="text-foreground"> 조(팀)</strong>는 연차 자동배치에서 대체 근무를 같은 조 안에서만 찾는 그룹입니다(예: 주택A-1조).
        </p>
      </div>
      <div className="border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">코치</th>
              <th className="px-3 py-2 text-left font-medium">조(팀)</th>
              <th className="px-3 py-2 text-right font-medium">1일 소정근로시간</th>
              <th className="px-3 py-2 text-center font-medium">주휴·유급휴일 대상</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {coaches.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-4 text-center text-sm text-muted-foreground">활성 주거코치 계정이 없습니다.</td>
              </tr>
            ) : coaches.map((coach) => {
              const value = params[coach.id] ?? DEFAULT_PARAMS;
              return (
                <tr key={coach.id} className="bg-card">
                  <td className="px-3 py-1.5 font-medium text-foreground">{coach.name}</td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      value={value.teamId ?? ""}
                      onChange={(e) => onChange(coach.id, { teamId: e.target.value })}
                      className="settings-input w-28"
                      placeholder="예: 주택A-1조"
                      aria-label={`${coach.name} 조(팀)`}
                    />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <input
                      type="number" min={1} max={24} step={0.5}
                      value={value.dailyContractHours}
                      onChange={(e) => onChange(coach.id, { dailyContractHours: Math.max(0, Number(e.target.value)) })}
                      className="settings-input w-20 text-right"
                      aria-label={`${coach.name} 1일 소정근로시간`}
                    />
                    <span className="ml-1 text-muted-foreground">h</span>
                  </td>
                  <td className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={value.weeklyRestEligible}
                      onChange={(e) => onChange(coach.id, { weeklyRestEligible: e.target.checked })}
                      className="w-4 h-4 accent-purple-600"
                      aria-label={`${coach.name} 주휴·유급휴일 대상`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {legacy && (
        <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
          코치별 급여 파라미터가 아직 사회복지사·주거코치도 볼 수 있는 곳에 저장돼 있습니다. 위의 &apos;설정 저장&apos;을 한 번 누르면 관리자만 보는 곳으로 옮겨집니다.
        </p>
      )}
    </>
  );
}
