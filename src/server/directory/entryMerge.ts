// src/server/directory/entryMerge.ts
// 파생 요약 문서의 **항목 하나**를 병합 저장할 때 쓰는 payload를 만든다.
//
// 왜 필요한가: 증분 갱신은 `set(..., { merge: true })`로 `entries.{id}`만 건드린다(문서가
// 없으면 만들어지고, 쓰기도 1건이다). 그런데 merge는 맵 필드를 **깊게** 병합하므로
// 항목에서 키를 빼는 것만으로는 기존 값이 지워지지 않는다. 사회복지사가 메모를 지워도
// 요약에는 옛 메모가 남아 홈 카드가 계속 그것을 보여줬다 — 원본 `users`는 이미 비었는데도(docs/errors.md 2026-09-02).
//
// 그래서 선택 필드는 "없음"을 **명시적 삭제**로 보낸다. 삭제 sentinel은 merge 쓰기에서
// 허용되고, 중첩 맵 안에서도 동작한다.
import { FieldValue } from "@/server/firebase/firestore";

/**
 * 항목을 그대로 쓰되, `optionalFields` 중 값이 없는 키는 `FieldValue.delete()`로 채운다.
 * 그래서 "값을 비워 저장했다"가 요약에도 그대로 반영된다.
 */
export function directoryEntryMergePayload<T extends object>(
  entry: T,
  optionalFields: readonly (keyof T & string)[],
): Record<string, unknown> {
  const payload = { ...entry } as Record<string, unknown>;
  for (const field of optionalFields) {
    if (payload[field] === undefined) payload[field] = FieldValue.delete();
  }
  return payload;
}
