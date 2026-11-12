// src/features/help/manualLessons.ts
// 사용 설명서의 내용 — 설명서 화면(ManualWorkspace)과 따라 하기 창(PracticeCoach)이 함께 쓰는 정본.
//
// 연습은 실제 화면에서 한다. 그래서 "실제 근무를 바꾸는" 단계는 전부 시나리오(복사본) 안에서만
// 하도록 썼다 — 시나리오를 고쳐도 실제 근무표·급여·변경 이력은 그대로다(ScenarioPanel 안내와 같다).
// 화면 이름·단추 이름을 바꾸면 여기 문구도 함께 고친다(테스트가 주소만은 지킨다).
import { calendarHref } from "@/features/calendar/calendarLaunch";
import { settingsHref } from "@/features/settings/navigation";

/** 누가 보는 연습인가. 한 계정이 여러 역할이면 해당하는 것을 모두 본다. */
export type ManualAudience = "everyone" | "manager" | "admin" | "worker" | "coach";

export interface ManualStep {
  text: string;
  /** 이 단계를 하러 갈 화면. 없으면 지금 화면에서 이어서 한다. */
  href?: string;
  hrefLabel?: string;
  /** 단계를 끝냈을 때 화면에서 보이는 것 — "됐나?"를 스스로 확인하게 한다. */
  check?: string;
}

export interface ManualLesson {
  id: string;
  title: string;
  summary: string;
  audience: ManualAudience[];
  minutes: number;
  /** 컴퓨터에서만 되는 연습(휴대폰은 근무를 읽는 화면이라 여러 건 작업이 없다). */
  desktopOnly?: boolean;
  /** 연습해도 실제 데이터가 바뀌지 않는 이유 — 화면에 초록 띠로 보인다. */
  safety: string;
  steps: ManualStep[];
}

export const MANUAL_LESSONS: ManualLesson[] = [
  {
    id: "basics",
    title: "화면 둘러보기",
    summary: "메뉴가 어디 있는지, 글자를 크게 하는 법을 익혀요.",
    audience: ["everyone"],
    minutes: 2,
    safety: "보기만 하는 연습이라 아무것도 바뀌지 않아요.",
    steps: [
      { text: "홈 화면을 열어요. 오늘 할 일과 일정이 한눈에 보여요.", href: "/dashboard", hrefLabel: "홈 열기" },
      { text: "컴퓨터는 왼쪽 메뉴, 휴대폰은 화면 맨 아래 단추로 화면을 옮겨 다녀요.", check: "지금 보고 있는 화면 이름이 진하게 표시돼요." },
      { text: "글자가 작으면 컴퓨터는 왼쪽 메뉴 맨 아래 ‘글자 크기’, 휴대폰은 맨 위 ‘가+’ 단추로 키워요.", check: "화면 글자가 커져요. 원래대로 돌려도 괜찮아요." },
      { text: "모르는 말이 나오면 옆의 ‘?’ 표시를 눌러 보세요. 근무표 위쪽 ‘도움말’에는 색깔과 용어 설명이 모여 있어요." },
    ],
  },
  {
    id: "read-schedule",
    title: "근무표 읽기",
    summary: "한 달 근무를 보고, 다른 달로 넘기고, 목록으로 크게 봐요.",
    audience: ["everyone"],
    minutes: 3,
    safety: "보기만 하는 연습이라 아무것도 바뀌지 않아요.",
    steps: [
      { text: "근무표를 열어요.", href: "/calendar", hrefLabel: "근무표 열기" },
      { text: "관리자·사회복지사는 위쪽 ‘대상자’ 칸에서 이름을 골라야 근무가 나타나요. 이름 대신 초성(예: ㄱㄱㅅ)으로 찾아도 돼요.", check: "고른 대상자의 근무가 날짜 칸에 색깔 막대로 나타나요." },
      { text: "연월 옆의 ‹ › 단추로 지난달·다음 달을 봐요. 휴대폰은 ‘더보기’ 안의 ‘오늘로’를 누르면 이번 달로 돌아와요." },
      { text: "‘목록’을 누르면 날짜별로 큰 글씨 목록이 나와요. ‘월’을 누르면 달력으로 돌아와요.", check: "날짜·시간·이름이 한 줄씩 보여요." },
      { text: "근무 막대를 누르면 시간과 메모를 자세히 볼 수 있어요. 보기만 하고 닫기(×)를 누르세요." },
    ],
  },
  {
    id: "my-month",
    title: "이번 달 내 근무 시간 보기",
    summary: "내가 이번 달 몇 시간 일했는지 확인해요.",
    audience: ["worker"],
    minutes: 2,
    safety: "보기만 하는 연습이라 아무것도 바뀌지 않아요.",
    steps: [
      { text: "근무표를 열어요. 내 근무만 보여요.", href: "/calendar", hrefLabel: "근무표 열기" },
      { text: "위쪽 ‘현황’을 눌러요(휴대폰은 ‘더보기’ 안에 있어요).", check: "이번 달 근무 시간과 가산 시간이 나타나요." },
      { text: "가산은 밤·일요일·공휴일에 더 인정되는 시간이에요. 옆의 ‘?’를 누르면 설명이 나와요." },
    ],
  },
  {
    id: "coach-roster-read",
    title: "주거코치 근무 보기",
    summary: "내 주거코치 근무와 다른 코치의 근무를 확인해요.",
    audience: ["coach"],
    minutes: 2,
    safety: "보기만 하는 연습이라 아무것도 바뀌지 않아요.",
    steps: [
      { text: "근무표를 열어요. 주거코치 근무가 함께 보여요.", href: "/calendar", hrefLabel: "근무표 열기" },
      { text: "대상자를 찾을 때는 ‘대상자’ 칸에 이름을 입력해 검색해요. 목록이 아니라 검색으로만 찾을 수 있어요." },
      { text: "‘목록’을 누르면 날짜별로 크게 볼 수 있어요." },
    ],
  },
  {
    id: "practice-add",
    title: "근무 넣기 연습 (복사본에서)",
    summary: "실제 근무표를 그대로 복사한 연습장에서 근무를 넣고 고쳐 봐요.",
    audience: ["manager"],
    minutes: 5,
    desktopOnly: true,
    safety: "‘시나리오’는 근무표의 복사본이에요. 여기서 넣고 지운 근무는 실제 근무표에 들어가지 않아요. 단, ‘실제로 적용’은 누르지 마세요. ‘할 일’(메모)은 연습장에서도 실제로 저장되니 근무만 넣어 보세요.",
    steps: [
      { text: "근무표를 열고 ‘대상자’ 칸에서 담당 대상자를 한 명 골라요. 보기는 ‘월’이어야 해요.", href: "/calendar", hrefLabel: "근무표 열기" },
      { text: "근무표 위쪽 단추 줄의 ‘⋯’(기타 작업) 단추 → ‘시나리오 비교’를 눌러요.", check: "오른쪽에 ‘시나리오 비교’ 창이 열려요." },
      { text: "‘새 시나리오 만들기’ 칸에 ‘연습’이라고 쓰고 만들기를 눌러요.", check: "화면 위에 노란 띠 ‘🧪 시나리오 … 실제 근무표 아님 (초안)’이 보여요. 이 띠가 있는 동안은 연습장이에요." },
      { text: "파란 ‘근무 추가’ 단추를 눌러요. 날짜·대상자·서비스·지원인력·시작·종료 시간을 고르고 ‘저장’을 눌러요.", check: "고른 날짜 칸에 새 근무가 생겨요." },
      { text: "방금 넣은 근무를 눌러 종료 시간을 바꾸고 다시 ‘저장’해 봐요. 그다음 한 번 더 눌러 ‘삭제’도 해 봐요." },
      { text: "돌봄코치·일용근로 근무에서 법정 휴게보다 휴게를 더 주는 날은 ‘휴게시간 추가’를 체크하고 ‘휴게 시작’·‘휴게 종료’에 그날 휴게 전체 시간(법정 휴게 포함)을 적어요. 자정을 넘는 근무는 다음 날 시각을 그대로 적어요(예: 21:00~06:00 근무의 01:00~03:00).", check: "파란 계산 칸에 ‘근무 9h − 휴게 2h’처럼 휴게를 뺀 시간이 보여요." },
      { text: "같은 시간에 두 명이 함께 지원해야 하는 날만 ‘2인 동시 지원 (예외)’을 체크해요(활동지원·자부담·돌봄코치·일용근로). 같은 대상자·같은 시간에 두 번째 지원인력 근무를 넣으면서 체크하면 먼저 있던 근무에도 함께 표시돼요.", check: "두 근무 카드에 주황색 ‘2인’ 표시가 붙어요." },
      { text: "노란 띠의 ‘원본과 비교’를 누르면 실제 근무표와 무엇이 다른지 볼 수 있어요." },
      { text: "다 했으면 노란 띠의 ‘편집 종료’를 눌러요. ‘⋯’ → ‘시나리오 비교’에서 ‘연습’을 삭제하면 깨끗하게 정리돼요.", check: "노란 띠가 사라지고 원래 근무표로 돌아와요." },
    ],
  },
  {
    id: "practice-drag",
    title: "끌어서 옮기기·복사 연습 (복사본에서)",
    summary: "근무를 마우스로 끌어 다른 날로 옮기거나 복사해요.",
    audience: ["manager"],
    minutes: 4,
    desktopOnly: true,
    safety: "시나리오(복사본) 안에서만 해요. 노란 띠가 보이는지 먼저 확인하세요. 연습장에서는 근무만 옮겨지고 할 일·주거코치 근무는 움직이지 않아요.",
    steps: [
      { text: "근무표에서 대상자를 고르고 ‘⋯’ → ‘시나리오 비교’에서 ‘연습’ 시나리오를 열어요(없으면 새로 만들어요).", href: "/calendar", hrefLabel: "근무표 열기", check: "위에 노란 띠가 보여요." },
      { text: "위쪽 ‘끌어서 옮기기|복사’에서 ‘옮기기’가 눌려 있는지 봐요. 근무 막대를 잡고 다른 날짜 칸에 놓아요.", check: "근무가 그 날짜로 옮겨져요." },
      { text: "‘복사’를 누르고 다시 끌어 놓아요.", check: "원래 칸에도 남고, 놓은 칸에도 같은 근무가 생겨요." },
      { text: "잘못 놓았으면 다시 끌어서 원래 날짜로 옮기거나, 근무를 눌러 ‘삭제’해요. 연습장 안이라 괜찮아요." },
      { text: "끝나면 노란 띠의 ‘편집 종료’를 누르고 시나리오 창에서 ‘연습’을 삭제해요.", check: "노란 띠가 사라져요." },
    ],
  },
  {
    id: "summary-print",
    title: "현황 보기와 인쇄·엑셀 저장",
    summary: "대상자별 남은 시간을 보고, 근무표를 종이나 엑셀로 뽑아요.",
    audience: ["manager"],
    minutes: 3,
    safety: "보고 내려받기만 하는 연습이라 근무는 바뀌지 않아요.",
    steps: [
      { text: "근무표를 열고 ‘대상자’ 칸에서 대상자를 골라요.", href: calendarHref({ action: "summary" }), hrefLabel: "현황 연 채로 근무표 열기" },
      { text: "오른쪽 ‘현황’에서 배정·사용·잔여 시간을 봐요. 사용은 실근무와 가산을 더한 값이에요.", check: "대상자마다 바우처별 시간이 표로 보여요." },
      { text: "‘인쇄’를 누르면 마지막에 쓴 형식으로 바로 인쇄 창이 떠요. 옆의 ▾에서 형식과 ‘엑셀(CSV)로 저장’을 고를 수 있어요.", check: "인쇄 미리보기가 뜨면 ‘취소’를 눌러도 괜찮아요." },
    ],
  },
  {
    id: "manage-tour",
    title: "관리 화면 둘러보기",
    summary: "대상자·근무 불가·반복 패턴이 어디 있는지 익혀요.",
    audience: ["manager"],
    minutes: 3,
    desktopOnly: true,
    safety: "둘러보기만 해요. 이 화면들은 저장하면 실제 자료가 바뀌니 연습 중에는 ‘저장’을 누르지 마세요.",
    steps: [
      { text: "‘대상자’ 화면을 열어요. 대상자 목록과 각자의 바우처 시간·담당 지원인력을 볼 수 있어요.", href: settingsHref("clients"), hrefLabel: "대상자 열기" },
      { text: "‘근무 불가’ 화면을 열어요. 지원인력이 못 나오는 날을 여기에 적어 두면 ‘이달 채우기 → 자동 생성’이 그날을 피해서 근무를 짜요.", href: settingsHref("availability"), hrefLabel: "근무 불가 열기" },
      { text: "‘반복 패턴’ 화면을 열어요. 매주 같은 근무를 패턴으로 저장해 두면 ‘이달 채우기’로 한 달을 한 번에 채워요.", href: settingsHref("patterns"), hrefLabel: "반복 패턴 열기" },
    ],
  },
  {
    id: "admin-tour",
    title: "정산·시스템 화면 둘러보기",
    summary: "급여·자부담·변경 이력을 어디서 보는지 익혀요.",
    audience: ["admin"],
    minutes: 3,
    desktopOnly: true,
    safety: "둘러보기만 해요. 계정·단가·데이터 화면은 저장하면 실제로 바뀌니 연습 중에는 ‘저장’을 누르지 마세요.",
    steps: [
      { text: "‘급여’ 화면을 열어 이번 달 지원인력별 근무 시간과 금액을 봐요.", href: settingsHref("payroll"), hrefLabel: "급여 열기" },
      { text: "‘자부담’ 화면을 열어 대상자별 본인 부담금을 봐요.", href: settingsHref("selfpay"), hrefLabel: "자부담 열기" },
      { text: "‘변경 이력’ 화면을 열어요. 누가 언제 무엇을 바꿨는지 남아 있어요.", href: settingsHref("audit"), hrefLabel: "변경 이력 열기" },
    ],
  },
];

export interface ManualViewer {
  manager: boolean;
  admin: boolean;
  worker: boolean;
  coach: boolean;
}

export function canSeeLesson(lesson: ManualLesson, viewer: ManualViewer): boolean {
  return lesson.audience.some((audience) => audience === "everyone" || viewer[audience]);
}

export function lessonsFor(viewer: ManualViewer): ManualLesson[] {
  return MANUAL_LESSONS.filter((lesson) => canSeeLesson(lesson, viewer));
}

export function findLesson(id: string | null | undefined): ManualLesson | undefined {
  return MANUAL_LESSONS.find((lesson) => lesson.id === id);
}
