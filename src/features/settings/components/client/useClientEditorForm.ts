// src/features/settings/components/client/useClientEditorForm.ts
// 대상자 편집 폼 상태 하나 — 예전에는 ClientInlineEditor에 useState가 약 20개 있고, 값·세터 29개가 props로 내려갔다(A6-075).
// 초기값(문서 → 입력 문자열)과 저장 규칙(빈 칸 = 삭제)은 domain/client/clientEditorForm이 정한다. 여기는 상태만 든다.
"use client";
import { useCallback, useState } from "react";
import {
  buildClientEditorUpdate,
  clientEditorFieldsFromClient,
  type ClientEditorFields,
} from "@/domain/client/clientEditorForm";
import type { Client } from "@/types";

/** 필드 하나를 바꾼다 — 값이나 이전 값을 받는 함수(바우처·한도처럼 안쪽 키 하나만 바꿀 때). */
export type SetClientEditorField = <K extends keyof ClientEditorFields>(
  key: K,
  value: ClientEditorFields[K] | ((previous: ClientEditorFields[K]) => ClientEditorFields[K]),
) => void;

export function useClientEditorForm(client: Client) {
  const [initial] = useState<ClientEditorFields>(() => clientEditorFieldsFromClient(client));
  const [form, setForm] = useState<ClientEditorFields>(initial);
  // 마지막으로 저장한(처음에는 문서의) 입력 — 저장 줄의 '고친 곳'·줄마다 '고침'·처음 보일 서비스 묶음이 이것과 견준다.
  const [savedFields, setSavedFields] = useState<ClientEditorFields>(initial);
  // 필드 단위 검증 오류 (키: voucher-national, dayActivity, limit-시니어 등)
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setField = useCallback<SetClientEditorField>((key, value) => {
    setForm((previous) => ({
      ...previous,
      // 폼 필드에는 함수 값이 없다 — 함수면 이전 값을 받는 갱신이다.
      [key]: typeof value === "function" ? (value as (prev: unknown) => unknown)(previous[key]) : value,
    }));
  }, []);

  // 담당 인력 배정 — 켜면 뒤에 붙이고 끄면 뺀다(저장 순서는 고른 순서).
  const toggleAssigned = useCallback((uid: string) => {
    setForm((previous) => ({
      ...previous,
      assigneeIds: previous.assigneeIds.includes(uid)
        ? previous.assigneeIds.filter((id) => id !== uid)
        : [...previous.assigneeIds, uid],
    }));
  }, []);

  /**
   * 검증하고 저장 요청(변경 + 삭제 필드)을 만든다. 오류가 있으면 칸마다 걸고 request는 null —
   * 부르는 쪽이 오류 키로 그 칸이 있는 묶음을 펼친다(상태는 다음 렌더에야 읽혀 오류를 함께 돌려준다).
   */
  const buildUpdate = (isAdmin: boolean) => {
    const result = buildClientEditorUpdate({ ...form, isAdmin }, client);
    setErrors(result.errors);
    const request = Object.keys(result.errors).length > 0 ? null : { updates: result.updates, deleteFields: result.deleteFields };
    return { request, errors: result.errors };
  };

  // 저장된 복지부 배정을 바꿨는가 — 처음 넣는 배정은 쌓인 이월이 없어 알리지 않는다(설계 D6-02).
  const savedWelfare = initial.voucher.national.trim();
  const welfareChanged = savedWelfare !== "" && Number(form.voucher.national.trim() || 0) !== Number(savedWelfare);

  return { form, setField, toggleAssigned, errors, buildUpdate, welfareChanged, savedFields, markSaved: setSavedFields };
}

export type ClientEditorForm = ReturnType<typeof useClientEditorForm>;
