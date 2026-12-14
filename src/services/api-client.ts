// src/services/api-client.ts
// 서비스 레이어가 서버 API(`/api/*`)를 부르는 **단 하나의 길** — 인증 헤더·JSON 본문·오류 본문 해석·청크 전송.
//
// 예전에는 서비스 21개 파일이 `Authorization: Bearer` fetch를 45곳에서 손으로 쓰고, 오류 본문을 어떤 곳은
// `.catch(() => ({}))`로, 20곳은 보호 없이 읽었다(A4-011·A4-012). 본문이 JSON이 아닌 오류(Vercel 413·502·504의 HTML)에서
// 보호 없는 곳은 원래 문구 대신 SyntaxError 문구를 사용자에게 보였다. 이제 오류 본문은 `readErrorCode` 하나로 읽는다.
// 구조 테스트가 "services의 fetch는 이 파일에서만"을 강제한다(`architecture-boundaries.test.ts`).
//
// 요청 모양은 종전과 같다 — GET은 `{ headers: { Authorization } }`만, 본문이 있으면 `Content-Type: application/json`.
// 서버는 오류를 **코드**(`{ error: "kebab-case" }`)로만 싣는다(`apiErrorResponse`). 코드를 문구로 바꾸는 일은 화면이 한다.
//
// 끝난 세션(토큰 만료·폐기 401, 계정 사용 중지 403 `active-user-required`, 웹 SDK의 토큰 갱신 거부)은 여기 한 곳에서
// 알아보고 `notifySessionEnded`로 올린다 — 화면은 안내를 한 번 보이고 로그아웃해 로그인 화면으로 보낸다(사용자 결정 2026-11-18).
// 호출부에는 종전대로 실패가 돌아간다(본문은 복제본에서 읽는다). 보통 권한 거부·임시 비밀번호·최근 로그인 거부는 올리지 않는다.
// ⚠️ 401은 곧바로 올리지 않는다 — 서버가 공개키·사용자 조회에 실패해도, 기기 시계가 틀려 낡은 토큰을 보내도 같은 401이다.
// 토큰을 새로 받아 보고(`probeSessionEnd`) 웹 SDK가 거부할 때만 올린다. 403 `active-user-required`는 서버가 사용자 문서를
// 읽고 낸 답이라 바로 올린다.
import { auth } from "@/lib/firebase";
import { notifySessionEnded, probeSessionEnd } from "@/lib/session-end";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import {
  apiCodeForSessionEnd,
  sessionEndReasonFromApi,
  sessionEndReasonFromAuthError,
  type SessionEndReason,
} from "@/domain/access/sessionEnd";

export async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  try {
    return await currentUser.getIdToken();
  } catch (error) {
    // 토큰을 새로 받다 거부됐다(폐기·사용 중지) — 웹 SDK는 이때 스스로 로그아웃한다. 호출부에는 SDK 원문 대신 서버와 같은 코드를 준다.
    const reason = sessionEndReasonFromAuthError(error);
    if (!reason) throw error;
    notifySessionEnded(reason);
    throw new Error(apiCodeForSessionEnd(reason));
  }
}

export interface ApiRequest {
  /** 생략하면 GET(브라우저 기본값 — init에 method를 싣지 않는다). */
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  /** JSON 본문. 주면 `Content-Type: application/json`을 붙여 직렬화한다. */
  json?: unknown;
  /** 이미 받은 ID 토큰 — 한 작업의 여러 요청(청크·월별 조회)이 토큰을 한 번만 받는다. 없으면 지금 받는다. */
  token?: string;
  /** `false`면 인증 헤더 없이 보낸다 — 무인증 공개 API(가입 신청)만. */
  auth?: false;
  cache?: RequestCache;
  /** 페이지가 닫혀도 요청을 끝까지 보낸다(읽기 계측 보고 — 본문 64KB 이하). */
  keepalive?: boolean;
}

/**
 * 실패를 Error로 만드는 방법.
 * - `fallback`: 서버가 실은 코드(`{ error }`)가 먼저, 없으면(코드 없는 본문·JSON 아닌 본문) 이 문구 — 종전 `error.error || fallback`.
 * - `statusError`: 본문을 보지 않고 상태 코드로 만든다(`client-search-429` 같은 진단 코드, 고정 문구).
 */
export type ApiFailure = { fallback: string } | { statusError: (status: number) => string };

/** 인증 헤더를 붙여 보낸다. 응답 상태는 보지 않는다 — 실패를 직접 다루는 곳(설정 조회·월별 공휴일)만 쓴다. */
export async function authedFetch(path: string, request: ApiRequest = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (request.json !== undefined) headers["Content-Type"] = "application/json";
  if (request.auth !== false) headers.Authorization = `Bearer ${request.token ?? await getRequiredIdToken()}`;
  const init: RequestInit = { headers };
  if (request.method) init.method = request.method;
  if (request.json !== undefined) init.body = JSON.stringify(request.json);
  if (request.cache) init.cache = request.cache;
  if (request.keepalive) init.keepalive = true;
  const response = await fetch(path, init);
  if (request.auth !== false) await reportEndedSession(response);
  return response;
}

/**
 * 401·403이 끝난 세션이면 올린다. 본문은 복제본에서 읽어 호출부가 원본을 그대로 읽게 둔다.
 * 401은 토큰을 새로 받아 본 뒤에만 올린다 — 확인은 기다리지 않는다(호출부의 실패는 종전처럼 바로 돌아간다).
 */
async function reportEndedSession(response: Response): Promise<void> {
  if (response.status !== 401 && response.status !== 403) return;
  const reason = sessionEndReasonFromApi(response.status, await readErrorCode(response.clone()));
  if (reason === "inactive") notifySessionEnded(reason);
  if (reason === "expired") {
    void confirmSessionEnded().then((confirmed) => {
      if (confirmed) notifySessionEnded(confirmed);
    });
  }
}

/** 지금 돌고 있는 확인 — 한꺼번에 실패한 요청들(달력은 여러 요청을 함께 보낸다)이 토큰 요청 1회를 나눠 쓴다. */
let pendingProbe: Promise<SessionEndReason | null> | null = null;

/**
 * 401을 받은 세션이 정말 끝났는가. 지금 로그인한 사용자가 없으면 확인하지 않는다(null) — 웹 SDK가 이미 로그아웃했다면
 * 그 안내는 `lib/auth-context`가 맡고, 사용자가 스스로 로그아웃한 것이면 알릴 것이 없다.
 */
function confirmSessionEnded(): Promise<SessionEndReason | null> {
  const user = auth.currentUser;
  if (!user) return Promise.resolve(null);
  pendingProbe ??= probeSessionEnd(user).finally(() => { pendingProbe = null; });
  return pendingProbe;
}

/** 오류 응답 본문의 서버 코드(`{ error }`). 본문이 JSON이 아니거나 코드가 없으면 undefined(A4-011). */
export async function readErrorCode(response: Response): Promise<unknown> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  return body?.error;
}

async function ensureOk(response: Response, failure: ApiFailure): Promise<Response> {
  if (response.ok) return response;
  if ("statusError" in failure) throw new Error(failure.statusError(response.status));
  const code = await readErrorCode(response);
  throw new Error((code as string) || failure.fallback);
}

/** 보내고 실패면 던진다. 성공 응답의 본문은 읽지 않은 채 돌려준다(본문이 없거나 직접 읽는 곳). */
export async function apiSend(path: string, request: ApiRequest & ApiFailure): Promise<Response> {
  return ensureOk(await authedFetch(path, request), request);
}

/** 보내고 실패면 던진다. 성공 응답의 JSON 본문을 돌려준다. */
export async function apiJson<T>(path: string, request: ApiRequest & ApiFailure): Promise<T> {
  return (await apiSend(path, request)).json() as Promise<T>;
}

interface BatchOptions<T> {
  method: "POST" | "DELETE";
  /** 본문에서 목록을 싣는 키 — 저장은 `items`, 삭제는 `ids`. */
  key: "items" | "ids";
  /** 서버가 한 요청에 받는 항목 수 상한. 기본 `MAX_WRITE_BATCH_ITEMS`(근무는 `MAX_SCHEDULE_BATCH_SIZE`). */
  size?: number;
  fallback: string;
  token?: string;
  /** 청크 하나가 성공할 때마다 — 응답, 그 청크, 지금까지 보낸 수. */
  onChunk?: (response: Response, chunk: T[], sent: number) => void | Promise<void>;
}

/**
 * 목록을 서버 상한 단위로 나눠 **순서대로** 보낸다. 토큰은 한 번만 받는다. 실패한 청크에서 멈춘다 —
 * 청크는 각각 독립 요청이라 앞선 청크는 이미 반영돼 있다(진행률은 `onChunk`로 알린다).
 * ⚠️ 빈 목록이어도 토큰은 받는다(종전 저장 함수와 같다). 빈 목록이면 아무것도 하지 않아야 하는 삭제는 호출부가 먼저 돌아간다.
 */
export async function sendBatched<T>(path: string, list: readonly T[], options: BatchOptions<T>): Promise<void> {
  const size = options.size ?? MAX_WRITE_BATCH_ITEMS;
  const token = options.token ?? await getRequiredIdToken();
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    const response = await apiSend(path, { method: options.method, json: { [options.key]: chunk }, token, fallback: options.fallback });
    await options.onChunk?.(response, chunk, Math.min(i + size, list.length));
  }
}
