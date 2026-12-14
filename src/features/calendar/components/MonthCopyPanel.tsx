// src/features/calendar/components/MonthCopyPanel.tsx
// 지난달 복사 — 엑셀의 "지난달 시트 복사" 워크플로 대체.
// 지난달 근무를 주차+요일 정렬로 이번 달에 전개하고, 겹침·주차 소멸은 건너뛴 뒤 미리보기로 보여준다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildMonthCopyPlan } from "@/features/calendar/components/helpers/monthCopy";
import { buildClientNameMap, resolveClientName } from "@/domain/client/clientName";
import { calcWork } from "@/domain/schedule/workCalculation";
import { findDailyLimitExcess } from "@/domain/schedule/dailyLimit";
import { newScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import {
  checkSoftDailyLimit,
  describeSoftDailyLimitHits,
  type SoftDailyLimitHit,
} from "@/domain/schedule/dailyLimitWarning";
import { saveSchedulesBatch } from "@/services/schedule.service";
import { partialSaveMessage } from "@/features/calendar/components/helpers/chunkedSave";
import { announceCreated, DirectSaveNotice } from "@/features/calendar/components/justCreatedSchedules";
import { useChunkedSavePlan } from "@/features/calendar/components/useChunkedSavePlan";
import { BulkSaveNotices } from "@/features/calendar/components/BulkSaveNotices";
import { fetchCareCoachAnnualSchedulesForClients, fetchClientMonthSchedulesOnce, fetchSchedulesForMonthValidation } from "@/services/schedule-queries.service";
import toast from "react-hot-toast";
import { describeOperationError } from "@/utils/operationError";
import type { AppUser, Schedule, Client } from "@/types";
import { careCoachAnnualLimitOf, findCareCoachAnnualOverflow } from "@/domain/schedule/careCoachLimit";
import { matchesCalendarFilter } from "@/domain/schedule/calendarFilter";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

interface Props {
  year: number;   // 대상(이번) 달
  month: number;  // 1~12
  holidaySet: Set<string>;
  clients: Client[];
  selectedClientIds: string[];
  filterWorkers: string[];
  /** 서비스 필터 — 화면에서 걸러진 근무는 복사하지 않는다. */
  filterServices: string[];
  // 지난달 조회·연간 한도 검증을 rules 읽기 범위로 좁히기 위한 사용자·대상자 스코프.
  user: AppUser | null;
  validationScope: string[] | null;
  onClose: () => void;
}

/** 복사 끝 안내 — 겹쳐서 건너뛴 건수를 함께. */
const copiedMessage = (count: number, conflicts: number) => `${count}건을 복사했습니다.${conflicts > 0 ? ` (겹침 ${conflicts}건 건너뜀)` : ""}`;

export function MonthCopyPanel({ year, month, holidaySet, clients, selectedClientIds, filterWorkers, filterServices, user, validationScope, onClose }: Props) {
  const clientCount = clients.length;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;

  const [sourceSchedules, setSourceSchedules] = useState<Schedule[]>([]);
  const [validationSchedules, setValidationSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [skipHolidays, setSkipHolidays] = useState(false);
  const [applying, setApplying] = useState(false);
  // 150건 넘는 복사가 중간 청크에서 실패하면 앞 청크는 이미 저장돼 있다(A5-002). 그때 이 값을 올려
  // 검증 조회를 다시 돌린다 — 저장된 근무가 기존 근무로 잡혀 다음 계획에서 겹침으로 빠지므로
  // 다시 눌러도 첫 청크를 또 보내지 않는다. 읽기: 패널을 다시 연 것과 같은 1회(부분 실패 때만).
  const [reloadKey, setReloadKey] = useState(0);

  // 복사 범위는 화면 필터(선택 대상자)다 — `filteredSource`가 그 밖을 버린다. 그러니 지난달도
  // 그 대상자만 읽는다. 예전에는 무스코프 사용자(admin·coach)가 지난달+이번달을 센터 전체로
  // 읽어 한 번에 ≈12,000건이 나갔고, 그중 선택 대상자 몫 외에는 전부 버려졌다.
  const copyScopeKey = useMemo(() => [...selectedClientIds].sort().join(","), [selectedClientIds]);

  useEffect(() => {
    let active = true;
    const copyClientIds = copyScopeKey.split(",").filter(Boolean);
    if (copyClientIds.length === 0) {
      setSourceSchedules([]);
      setValidationSchedules([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    // 스코프가 있는 사용자(staff)는 볼 수 있는 대상자만 — 서버도 같은 술어로 거른다.
    const sourceScope = validationScope === null
      ? copyClientIds
      : copyClientIds.filter((id) => validationScope.includes(id));
    // 지난달 원본은 대상자-월 서버 캐시로 — 원본 쿼리(30명 ≈1,000건) 대신 대개 대상자당 4건이다(B4-001).
    (user ? fetchClientMonthSchedulesOnce(prevYear, prevMonth, sourceScope) : Promise.resolve([]))
      .then(async (source) => {
        if (!active) return;
        setSourceSchedules(source);
        // 충돌 검사는 대상 월만 필요하다 — 연간 한도는 적용 시점에 대상자별로 따로 읽는다.
        // 축은 복사가 만들어낼 근무의 대상자·근무자다(지난달 원본이 그대로 정한다).
        const validation = await fetchSchedulesForMonthValidation(year, month, user, validationScope, {
          clientIds: copyClientIds,
          workerIds: [...new Set(source.map((schedule) => schedule.workerId))],
          // 대상자 대부분을 복사하면 축 두 개(중복 과금)보다 월 1회 조회가 싸다.
          totalClients: clientCount,
        });
        if (active) setValidationSchedules(validation);
      })
      .catch((error) => {
        const detail = describeOperationError("monthCopy:fetchSchedules", error);
        if (active) toast.error(`지난달 근무 데이터를 불러오지 못했습니다.${detail}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [prevYear, prevMonth, year, month, user, validationScope, copyScopeKey, clientCount, reloadKey]);

  // 현재 화면 필터를 그대로 복사 범위로 사용 — 선택 대상자(+인력·서비스 필터)의 근무만 복사
  const filteredSource = useMemo(() => {
    const filter = { clientIds: selectedClientIds, workerIds: filterWorkers, services: filterServices };
    return sourceSchedules.filter((s) => matchesCalendarFilter(s, filter));
  }, [sourceSchedules, selectedClientIds, filterWorkers, filterServices]);

  const plan = useMemo(
    () =>
      buildMonthCopyPlan({
        sourceSchedules: filteredSource,
        targetYear: year,
        targetMonth: month,
        existingSchedules: validationSchedules,
        holidaySet,
        skipHolidays,
      }),
    [filteredSource, year, month, validationSchedules, holidaySet, skipHolidays],
  );

  // 대상자별 생성 예정 건수 (미리보기)
  // ⚠️ 이름이 아니라 **id로 묶는다.** `clientName`은 근무 문서에 복사 저장돼 개명 전후가
  // 섞이므로, 이름으로 묶으면 한 대상자가 두 행으로 쪼개져 "누구 근무를 몇 건 복사하는가"가
  // 틀리게 보인다. 표시 이름은 대상자 문서의 현재 이름을 쓰고, 문서가 없으면(비활성·담당 밖)
  // 저장된 복사본으로 폴백한다.
  const perClient = useMemo(() => {
    const nameById = buildClientNameMap(clients);
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const { source } of plan.items) {
      const name = resolveClientName(source.clientId, source.clientName, nameById);
      const entry = counts.get(source.clientId);
      if (entry) entry.count += 1;
      else counts.set(source.clientId, { id: source.clientId, name, count: 1 });
    }
    return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [plan.items, clients]);

  // 소프트 일일 한도(활동지원 12h·방문형 8h) — 복사를 막지 않고 건수만 미리 알린다.
  // 누계에는 이번 달 기존 근무와 이 배치에서 앞서 복사된 건이 함께 들어간다.
  const softLimitHits = useMemo(() => {
    const hits: SoftDailyLimitHit[] = [];
    const running = [...validationSchedules];
    for (const { source, targetDate } of plan.items) {
      const calc = calcWork(
        {
          date: targetDate,
          startTime: source.startTime,
          endTime: source.endTime,
          service: source.service,
          isOvernightEnd: source.isOvernightEnd ?? false,
        },
        holidaySet,
      );
      const hit = checkSoftDailyLimit({ ...source, date: targetDate }, calc.effectiveHours, running);
      if (hit) hits.push(hit);
      running.push({ ...source, id: `planned-copy-${source.id}-${targetDate}`, date: targetDate, hours: calc.effectiveHours });
    }
    return hits;
  }, [plan.items, validationSchedules, holidaySet]);


  // 쓰기 계약 필드만 보낸다 — 시간·가산·이름·작성자는 서버가 다시 정한다(A5-053). 2인 표시는 새 근무라 싣지 않는다.
  const copyItems = useMemo(() => plan.items.map(({ source, targetDate }) => newScheduleWriteInput(source, targetDate)), [plan.items]);
  // 보낼 순서·쓰기 상한 안내는 서비스와 같은 항목·같은 기존 근무(지난달 원본 + 대상 월 검증 조회)로 셈한다(B4-001).
  const { pool: savePool, notice: chunkNotice, quotaNotice } = useChunkedSavePlan(copyItems, sourceSchedules, validationSchedules);

  const handleApply = async () => {
    if (plan.items.length === 0) { toast.error("복사할 수 있는 근무가 없습니다."); return; }
    setApplying(true);
    const progress = { saved: 0, createdIds: [] as readonly string[] };
    try {
      const plannedSchedules = [...validationSchedules];

      // 돌봄코치 연간 한도는 월 데이터로는 판정할 수 없어 관여 대상자만 따로 읽는다.
      // (복사할 돌봄코치 근무가 없으면 조회가 아예 나가지 않는다.)
      const annualPool = await fetchCareCoachAnnualSchedulesForClients(
        year,
        plan.items.filter(({ source }) => hasAnnualLimit(source.service)).map(({ source }) => source.clientId),
      );

      for (const { source, targetDate } of plan.items) {
        const calc = calcWork(
          {
            date: targetDate,
            startTime: source.startTime,
            endTime: source.endTime,
            service: source.service,
            isOvernightEnd: source.isOvernightEnd ?? false,
          },
          holidaySet,
        );
        // 하드 한도는 저장 전에 사전 검사 — 150건을 넘으면 청크마다 따로 거부되므로 여기서 막아야 일부만 들어가는
        // 일이 줄어든다. 판정은 서버와 같은 함수다(공백 제외·기관 서비스는 대상자 축 — 예전 사본은 근무자 축만 봤다).
        const excess = findDailyLimitExcess({ ...source, date: targetDate }, calc.effectiveHours, plannedSchedules);
        if (excess?.hard) {
          throw new Error(`${targetDate} ${source.service} 일일 ${excess.limitHours}시간 한도를 초과합니다.`);
        }
        // 돌봄코치 연간 — 서버와 같은 판정(전년 12/31 야간의 1/1 이후 구간·연말 야간의 해별 귀속 포함).
        if (hasAnnualLimit(source.service)) {
          const annualLimit = careCoachAnnualLimitOf(clients.find((c) => c.id === source.clientId));
          const candidate = { ...source, date: targetDate, hours: calc.effectiveHours };
          if (findCareCoachAnnualOverflow(candidate, annualPool, annualLimit)) {
            throw new Error(`${source.clientName} 돌봄코치 연간 ${annualLimit}시간 한도를 초과합니다.`);
          }
        }

        // 같은 배치의 앞선 근무도 다음 근무의 일일·연간 누계에 들어간다(계산한 시간으로).
        const planned: Schedule = {
          ...source, id: `planned-copy-${source.id}-${targetDate}`, date: targetDate, hours: calc.effectiveHours, pairSupport: undefined,
        };
        plannedSchedules.push(planned);
        // 같은 배치 안의 돌봄코치 근무도 연간 누계에 반영해야 한다(한 번에 여러 건 복사).
        if (hasAnnualLimit(source.service)) annualPool.push(planned);
      }

      const createdIds = await saveSchedulesBatch(copyItems, (done, _total, _sent, ids) => { progress.saved = done; progress.createdIds = ids; }, savePool);
      announceCreated(copiedMessage(plan.items.length, plan.conflicts.length), createdIds);
      onClose();
    } catch (error) {
      const message = apiErrorText(error, "알 수 없는 오류");
      if (progress.saved > 0) {
        // 저장된 청크의 근무만 지울 수 있다 — 지우면 검증 조회를 다시 읽어 다시 누를 때 그 근무도 보낸다.
        announceCreated(partialSaveMessage(progress.saved, plan.items.length, message), progress.createdIds, { failed: true, onDeleted: () => setReloadKey((key) => key + 1) });
        setReloadKey((key) => key + 1);
      } else {
        toast.error(`복사 중 오류가 발생했습니다: ${message}`);
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-80 max-w-[90vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">
          지난달 복사 — {prevYear}년 {prevMonth}월 → {year}년 {month}월
        </h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <DirectSaveNotice />
        <p className="text-xs text-gray-500 leading-relaxed">
          지난달 근무를 <strong>같은 주차·같은 요일</strong>로 이번 달에 복사합니다.
          (예: 지난달 둘째 주 월요일 → 이번 달 둘째 주 월요일)
          이번 달에 없는 주차의 근무와 이미 등록된 근무와 겹치는 건은 건너뜁니다.
        </p>

        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none min-h-[44px]">
          <input
            type="checkbox"
            checked={skipHolidays}
            onChange={(e) => setSkipHolidays(e.target.checked)}
            className="w-5 h-5 accent-blue-600"
          />
          공휴일에 떨어지는 근무는 건너뛰기
        </label>

        {loading ? (
          <p className="text-xs text-gray-400 text-center py-8">지난달 근무를 불러오는 중...</p>
        ) : filteredSource.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-8">
            지난달({prevYear}년 {prevMonth}월)에 선택한 대상자의 근무가 없습니다.
          </p>
        ) : (
          <div className="rounded-lg border border-gray-200 divide-y">
            {perClient.map(({ id, name, count }) => (
              <div key={id} className="flex items-center justify-between px-3 py-2 text-sm">

                <span className="text-gray-800">{name}</span>
                <span className="text-green-600 font-medium">{count}건</span>
              </div>
            ))}
            {perClient.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-4">복사 가능한 근무가 없습니다.</p>
            )}
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
          <span>복사 예정: <strong className="text-green-600">{plan.items.length}건</strong></span>
          {plan.conflicts.length > 0 && <span>겹침 건너뜀: <strong className="text-red-500">{plan.conflicts.length}건</strong></span>}
          {plan.dropped.length > 0 && <span>날짜 없음/공휴일: <strong className="text-gray-500">{plan.dropped.length}건</strong></span>}
        </div>
        {softLimitHits.length > 0 && (
          <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800" role="status">
            ⚠️ {describeSoftDailyLimitHits(softLimitHits)} — 막지는 않습니다. 복사 전에 확인해 주세요.
          </p>
        )}
        <BulkSaveNotices notice={chunkNotice} quotaNotice={quotaNotice} />

        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={loading || applying || plan.items.length === 0} className="flex-1">
            {loading ? "불러오는 중..." : applying ? "복사 중..." : "복사"}
          </Button>
        </div>
      </div>
    </div>
  );
}
