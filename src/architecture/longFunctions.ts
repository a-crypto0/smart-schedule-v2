// src/architecture/longFunctions.ts
// 함수 길이 래칫의 상한과 예외 목록 — 구조 테스트(`architecture-boundaries.test.ts`)가 읽는다. 측정은 `functionLengths.ts`.
//
// 상한 100줄(본문, 빈 줄·주석 포함)을 고른 이유(2026-11-18 실측 — 테스트 아닌 src 함수 4,186개):
//  - 50줄 초과 181개 · 80줄 초과 100개 · 100줄 초과 77개 · 120줄 초과 60개 · 150줄 초과 43개. 뚜렷한 꺾임이 없어 98%가 이미
//    들어오는 100에 둔다(ESLint 기본값 50이면 JSX를 그리는 화면 컴포넌트 대부분이 목록에 들어가 래칫이 의미를 잃는다).
//  - 100줄을 넘는 새 함수는 거의 늘 "상태 + 동작 + 그리기"나 "읽기 + 판정 + 쓰기"를 한데 둔 것이다 — 3-3에서 나눈 근무 저장
//    POST(82줄)·근무 창(81줄)·주거코치 근무표 훅(91줄)이 그 아래로 들어왔다. 넘으면 훅·소컴포넌트·단계 함수로 나눈다.
//
// 아래는 오늘 100줄을 넘는 함수와 그 줄 수다 — 래칫이다. 숫자는 지금 줄 수와 같아야 한다: 늘면 실패, 줄였으면 숫자도
// 그 줄 수로 낮춰야 통과한다(그대로 두면 줄었다가 다시 자라도 통과하는 정적 래칫이 된다), 새로 100줄을 넘으면 실패,
// 100줄 안으로 들어오거나 사라지면 여기서 지워야 통과한다.
// 키는 `src 기준 경로 › 이름 사슬`이다. 함수 이름을 바꾸거나 옮기면 키도 함께 고친다.

export const FUNCTION_LENGTH_LIMIT = 100;

export const LONG_FUNCTIONS: Readonly<Record<string, number>> = {
  "components/ui/ClientSearchBox.tsx › ClientSearchBox": 130,
  "domain/client/clientEditorForm.ts › buildClientEditorUpdate": 124,
  "domain/coach/coachAutoRoster.ts › buildCoachBackfillPlan": 137,
  "domain/payroll/payrollCsv.ts › buildPayrollCsv": 102,
  "domain/roster/aiRosterAdjustment.ts › buildAiRosterAdjustmentPlan": 103,
  "domain/roster/autoRosterPlan.ts › runStage": 191,
  "domain/voucher/patternBudgetPlan.ts › buildPatternBudgetPlan": 122,
  "domain/voucher/voucherAutoFill.ts › buildVoucherFillPlan": 118,
  "features/access/SignupPage.tsx › SignupPage": 136,
  "features/app-shell/AppShell.tsx › AppShell": 192,
  "features/calendar/components/AgendaView.tsx › AgendaView": 207,
  "features/calendar/components/AgendaView.tsx › AgendaView › days.map(…)": 129,
  "features/calendar/components/AutoRosterPanel.tsx › AutoRosterPanel": 300,
  "features/calendar/components/BulkSchedulePanel.tsx › BulkSchedulePanel": 323,
  "features/calendar/components/CalendarCommandBar.tsx › CalendarCommandBar": 233,
  "features/calendar/components/CalendarViews.tsx › CalendarViews": 127,
  "features/calendar/components/helpers/calendar-print.ts › buildAndPrintCalendar": 163,
  "features/calendar/components/MatrixView.tsx › MatrixView": 134,
  "features/calendar/components/MonthCopyPanel.tsx › MonthCopyPanel": 263,
  "features/calendar/components/MultiSelectFilter.tsx › MultiSelectFilter": 190,
  "features/calendar/components/PatternApplyPanel.tsx › PatternApplyPanel": 290,
  "features/calendar/components/ScenarioPanel.tsx › ScenarioPanel": 112,
  "features/calendar/components/ScheduleImportPanel.tsx › ScheduleImportPanel": 266,
  "features/calendar/components/ScheduleImportPanel.tsx › ScheduleImportPanel › handleFileSelect": 116,
  "features/calendar/components/summary/ManagerSummaryPanel.tsx › ManagerSummaryPanel": 267,
  "features/calendar/components/UnifiedCalendar.tsx › UnifiedCalendar": 306,
  "features/calendar/components/useCalendarActions.ts › useCalendarActions": 110,
  "features/calendar/components/useCalendarData.ts › useCalendarData": 228,
  "features/calendar/components/useCalendarPreferences.ts › useCalendarPreferences": 107,
  "features/calendar/components/useCalendarSelection.ts › useCalendarSelection": 115,
  "features/calendar/components/useCalendarViewModel.ts › useCalendarViewModel": 225,
  "features/calendar/components/useScenarioActions.ts › useScenarioActions": 125,
  "features/calendar/components/useScenarioEditor.ts › useScenarioEditor": 189,
  "features/calendar/components/VoucherAutoFillPanel.tsx › VoucherAutoFillPanel": 179,
  "features/calendar/components/WorkerScheduleViewer.tsx › WorkerScheduleViewer": 143,
  "features/calendar/modals/TodoModal.tsx › TodoModal": 202,
  "features/calendar/modals/useScheduleSave.ts › useScheduleSave": 107,
  "features/coach/HouseCoachModal.tsx › HouseCoachModal": 298,
  "features/dashboard/components/DashboardView.tsx › DashboardView": 385,
  "features/dashboard/components/EditWorkerProfileModal.tsx › EditWorkerProfileModal": 131,
  "features/dashboard/useDashboardOverview.ts › useDashboardOverview": 213,
  "features/help/PracticeCoach.tsx › PracticeCoach": 129,
  "features/settings/components/account/AccountRow.tsx › AccountRow": 139,
  "features/settings/components/account/EditAccountModal.tsx › EditAccountModal": 211,
  "features/settings/components/account/useAccountManagement.ts › useAccountManagement": 176,
  "features/settings/components/AccountList.tsx › AccountList": 172,
  "features/settings/components/AvailabilityPasteBox.tsx › AvailabilityPasteBox": 109,
  "features/settings/components/client/ClientInlineDetail.tsx › ClientInlineDetail": 139,
  "features/settings/components/client/ClientInlineEditor.tsx › ClientInlineEditor": 176,
  "features/settings/components/client/ClientLimitsEditor.tsx › ClientLimitsEditor": 158,
  "features/settings/components/ClientList.tsx › ClientList": 316,
  "features/settings/components/coach/ConfigEditor.tsx › ConfigEditor": 211,
  "features/settings/components/CoachAutoRosterPanel.tsx › CoachAutoRosterPanel": 222,
  "features/settings/components/HolidayPanel.tsx › HolidayPanel": 191,
  "features/settings/components/HouseCoachRosterImportPanel.tsx › HouseCoachRosterImportPanel": 194,
  "features/settings/components/HouseCoachRosterPanel.tsx › HouseCoachRosterPanel": 112,
  "features/settings/components/PatternList.tsx › PatternList": 342,
  "features/settings/components/PatternList.tsx › PatternList › sortedGroupKeys.map(…)": 112,
  "features/settings/components/PatternModal.tsx › PatternModal": 221,
  "features/settings/components/PayrollPanel.tsx › PayrollPanel": 276,
  "features/settings/components/RateTablePanel.tsx › RateTablePanel": 346,
  "features/settings/components/SelfPayPanel.tsx › SelfPayPanel": 187,
  "features/settings/components/SettingsOverview.tsx › SettingsOverview": 171,
  "features/settings/components/StaffAttendancePanel.tsx › StaffAttendancePanel": 309,
  "features/settings/components/useMonthlyRateSheet.ts › useMonthlyRateSheet": 105,
  "features/settings/components/WeeklyWindowsEditor.tsx › WeeklyWindowsEditor": 113,
  "lib/auth-context.tsx › AuthProvider": 157,
  "server/routes/admin/data-reset.ts › POST": 128,
  "server/routes/house-coach-shifts.ts › POST": 214,
  "server/routes/house-coach-shifts.ts › POST › retryClosedTransaction(…)": 186,
  "services/client-month-schedules.service.ts › subscribeClientMonthSchedules": 143,
};
