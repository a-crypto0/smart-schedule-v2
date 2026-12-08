// src/features/calendar/components/helpers/scenarioWindow.ts
/** 저장하기 전에 열어 팝업 차단을 피하고, 원래 달력과 편집 상태를 분리한다. */
export function prepareScenarioWindow(): Window | null {
  const popup = window.open("about:blank", "_blank", "popup,width=1200,height=850");
  if (popup) {
    popup.opener = null;
    popup.document.title = "시나리오 준비 중";
    popup.document.body.textContent = "시나리오를 만드는 중입니다…";
  }
  return popup;
}

export function scenarioWindowUrl(id: string, date: string, clientIds: string[]): string {
  const url = new URL("/calendar", window.location.origin);
  url.searchParams.set("date", date);
  url.searchParams.set("scenario", id);
  if (clientIds.length > 0) url.searchParams.set("clients", [...new Set(clientIds)].join(","));
  return url.toString();
}
