// src/domain/notifications/ics.ts
// 할일 → iCalendar(.ics) 피드 생성 순수 로직. 구글/애플(iCloud) 캘린더 "구독"으로 추가한다.
// 시간이 있는 할일은 KST를 UTC로 변환해 Z 표기(무-VTIMEZONE, 클라이언트 호환)로, 없으면 종일 이벤트로 만든다.
import { kstDateTimeToMs } from "./reminderDispatch";

export interface IcsTodo {
  id: string;
  date: string;          // "YYYY-MM-DD"
  content: string;
  clientName?: string;
  startTime?: string;    // "HH:mm"
  endTime?: string;      // "HH:mm"
}

/** RFC 5545 텍스트 이스케이프(백슬래시·쉼표·세미콜론·개행). */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** 75옥텟 라인 폴딩(RFC 5545). 초과 시 CRLF + 선행 공백. */
function foldLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) {
    parts.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest.length > 0) parts.push(" " + rest);
  return parts.join("\r\n");
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** epoch(ms) → UTC "YYYYMMDDTHHMMSSZ". */
export function toIcsUtc(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** "YYYY-MM-DD" → "YYYYMMDD"(종일 이벤트 DATE 값). */
function toIcsDate(date: string): string {
  return date.replace(/-/g, "");
}

/** "YYYY-MM-DD"에서 1일 뒤 "YYYYMMDD"(종일 DTEND는 배타적). */
function nextIcsDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return toIcsDate(new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10));
}

function buildEvent(todo: IcsTodo, dtstamp: string): string[] {
  const summary = escapeText(todo.clientName ? `${todo.clientName} · ${todo.content}` : todo.content);
  const lines = [
    "BEGIN:VEVENT",
    `UID:${todo.id}@smart-schedule`,
    `DTSTAMP:${dtstamp}`,
    `SUMMARY:${summary}`,
  ];
  if (todo.startTime && todo.endTime) {
    lines.push(`DTSTART:${toIcsUtc(kstDateTimeToMs(todo.date, todo.startTime))}`);
    lines.push(`DTEND:${toIcsUtc(kstDateTimeToMs(todo.date, todo.endTime))}`);
  } else if (todo.startTime) {
    const startMs = kstDateTimeToMs(todo.date, todo.startTime);
    lines.push(`DTSTART:${toIcsUtc(startMs)}`);
    lines.push(`DTEND:${toIcsUtc(startMs + 60 * 60 * 1000)}`); // 종료 없으면 1시간
  } else {
    lines.push(`DTSTART;VALUE=DATE:${toIcsDate(todo.date)}`);
    lines.push(`DTEND;VALUE=DATE:${nextIcsDate(todo.date)}`);
  }
  if (todo.clientName) lines.push(`LOCATION:${escapeText(todo.clientName)}`);
  lines.push("END:VEVENT");
  return lines;
}

/** 할일 목록으로 .ics 문자열을 만든다. nowMs는 DTSTAMP(생성 시각)로 쓴다. */
export function buildTodoIcs(todos: IcsTodo[], options: { calendarName?: string; nowMs: number }): string {
  const dtstamp = toIcsUtc(options.nowMs);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//smart-schedule//todo-feed//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(options.calendarName ?? "할 일")}`,
    "X-PUBLISHED-TTL:PT1H",
    ...todos.flatMap((todo) => buildEvent(todo, dtstamp)),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
