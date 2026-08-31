// src/server/routes/ai/parse-availability.ts
// 카톡·문자로 받은 근무 불가 사정을 붙여넣으면 구조화해 돌려준다.
//
// ⚠️ **저장하지 않는다.** 해석 결과만 돌려주고, 저장은 사람이 검토 화면에서 확인한 뒤
// `/api/worker-availability`로 따로 한다. 모델이 잘못 읽은 날짜가 조용히 저장되면
// 근무표를 다 짠 뒤에야 발견한다.
//
// ⚠️ **모델은 날짜를 계산하지 않는다.** "셋째 주 화요일"이라는 표현만 뽑고, 실제 날짜는
// 화면이 `resolveEntries`로 만든다(domain/availability/relativeDate.ts).
//
// 프라이버시: 붙여넣은 텍스트가 Anthropic API로 나간다. 지원인력 실명과 "병원" 같은
// 건강 관련 사유가 섞일 수 있으므로 ① 기능 전체 off(키 미설정) ② 이름을 후보 id로 치환해
// 보내는 옵션 ③ 감사 로그에 본문을 남기지 않고 글자 수만 기록 — 셋을 모두 둔다.

import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { getAnthropicClient, isAiConfigured, PARSE_MODEL } from "@/server/ai/anthropicClient";
import { buildAiParseAuditLog } from "@/domain/audit/auditLog";
import {
  MAX_PARSE_INPUT_LENGTH,
  PARSE_TOOL_NAME,
  PARSE_TOOL_SCHEMA,
  validateParseResult,
} from "@/domain/availability/parseSchema";
import { isValidFirestoreDocumentId } from "@/domain/schedule/scheduleMutation";

export const runtime = "nodejs";

const INVALID = "invalid-ai-parse-input";
/** 남용·비용 사고 방지 — 한 사람이 1분에 10회면 붙여넣기 용도로 충분하다. */
const RATE_LIMIT = { maxAttempts: 10, windowMs: 60_000 };
/** 후보 명단 상한. 프롬프트가 비대해지면 비용과 오인 가능성이 함께 는다. */
const MAX_CANDIDATES = 200;

interface Candidate { id: string; name: string }

interface ParseInput {
  text: string;
  year: number;
  month: number;
  candidates: Candidate[];
}

function validateInput(body: Record<string, unknown>): ParseInput {
  const { text, year, month, candidates } = body;
  if (typeof text !== "string" || text.trim().length === 0 || text.length > MAX_PARSE_INPUT_LENGTH) {
    throw new Error(INVALID);
  }
  if (!Number.isInteger(year) || (year as number) < 2020 || (year as number) > 2100) throw new Error(INVALID);
  if (!Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) throw new Error(INVALID);
  if (!Array.isArray(candidates) || candidates.length === 0 || candidates.length > MAX_CANDIDATES) {
    throw new Error(INVALID);
  }
  const list = candidates.map((raw) => {
    const item = raw as Partial<Candidate>;
    if (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id)
      || typeof item.name !== "string" || item.name.length === 0 || item.name.length > 100) {
      throw new Error(INVALID);
    }
    return { id: item.id, name: item.name };
  });
  return { text: text.trim(), year: year as number, month: month as number, candidates: list };
}

function buildSystemPrompt(year: number, month: number, candidates: Candidate[]): string {
  const roster = candidates.map((c) => `- ${c.id}: ${c.name}`).join("\n");
  return [
    `너는 ${year}년 ${month}월 근무표를 짜는 사회복지사를 돕는다.`,
    "문자·카톡으로 받은 지원인력의 근무 불가 사정을 구조화하는 것이 유일한 일이다.",
    "",
    "규칙:",
    `1. **날짜를 계산하지 마라.** "셋째 주 화요일"이면 {kind:"nthWeekday",nth:3,weekday:2}처럼`,
    "   표현 그대로 옮긴다. 실제 몇 일인지는 프로그램이 정한다. 요일은 0=일 … 6=토.",
    "2. **이름을 추측하지 마라.** 아래 후보 명단에서 확실히 한 사람으로 좁혀질 때만 workerId를",
    "   채우고, 동명이인이거나 애매하면 workerId를 null로 두고 workerLabel에 원문 표기를 남긴다.",
    "3. \"오후만 가능\"처럼 **가능한 시간**을 말하면 polarity를 \"availableOnly\"로,",
    "   \"2시에 병원\"처럼 **안 되는 시간**을 말하면 \"unavailable\"로 둔다. 시간이 없으면 종일 불가다.",
    "4. reason은 \"병원\"·\"개인사정\"·\"교육\"처럼 **짧은 라벨**만 쓴다. 상세한 병명·사유는 옮기지 마라.",
    "5. sourceText에는 그 항목의 근거가 된 **원문 문장을 그대로** 넣는다. 사람이 검증해야 한다.",
    "6. 근무 불가와 무관한 문장은 무시한다. 해당 내용이 없으면 entries를 빈 배열로 둔다.",
    "",
    "후보 명단(id: 이름):",
    roster,
  ].join("\n");
}

export async function GET(request: NextRequest) {
  try {
    await requireScheduleEditor(request.headers.get("authorization"));
    // 화면이 "자연어 붙여넣기" 입력을 보여줄지 정하는 신호. 키 자체는 절대 돌려주지 않는다.
    return NextResponse.json({ configured: isAiConfigured() });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"));
    const input = validateInput(await readJsonBody(request));

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(db, "ai-parse", actor.uid, now, RATE_LIMIT);

    const client = getAnthropicClient();
    const response = await client.messages.create({
      model: PARSE_MODEL,
      max_tokens: 16000,
      system: buildSystemPrompt(input.year, input.month, input.candidates),
      // strict tool use — 스키마에 맞는 입력만 오게 한다(추가 필드·누락 필드 없음).
      tools: [{ ...PARSE_TOOL_SCHEMA, strict: true }],
      tool_choice: { type: "tool", name: PARSE_TOOL_NAME },
      messages: [{ role: "user", content: input.text }],
    });

    // 안전 분류기가 거절하면 content를 읽기 전에 걸러야 한다.
    if (response.stop_reason === "refusal") throw new Error("ai-parse-refused");

    const toolUse = response.content.find(
      (block): block is Extract<typeof block, { type: "tool_use" }> =>
        block.type === "tool_use" && block.name === PARSE_TOOL_NAME,
    );
    if (!toolUse) throw new Error("ai-parse-invalid-output");

    // strict가 모양은 보장하지만 **의미**는 보장하지 않는다 — 없는 인력 id, 시각 역전 등.
    const knownIds = new Set(input.candidates.map((c) => c.id));
    const result = validateParseResult(toolUse.input, knownIds);

    // ⚠️ 감사 로그에 본문·이름·사유를 남기지 않는다. "누가 언제 몇 자를 보냈나"까지만.
    await db.collection("auditLogs").doc().set(buildAiParseAuditLog({
      actor,
      inputLength: input.text.length,
      entryCount: result.entries.length,
      timestamp: now,
    }));

    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
