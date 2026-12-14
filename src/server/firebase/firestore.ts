// src/server/firebase/firestore.ts
/** Route Handler가 Firebase Admin SDK를 직접 참조하지 않도록 제공하는 서버 전용 경계. */
import type { DocumentData, DocumentReference, PartialWithFieldValue, SetOptions } from "firebase-admin/firestore";

export { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
export type {
  DocumentData,
  DocumentReference,
  Firestore,
  Query,
  Timestamp,
  Transaction,
  WriteBatch,
} from "firebase-admin/firestore";

/**
 * 원본 쓰기와 **같은 커밋**에 파생 문서(캐시 게이트·신호·요약)를 싣는 쓰기 대상 — transaction이든 batch든 받는다.
 *
 * 두 클래스의 `set`은 반환형(체이닝 대상)만 달라 `Transaction | WriteBatch` 합집합으로는 부를 수 없었다.
 * 그래서 받는 함수마다 `(writer as WriteBatch).set` 단언을 두었는데(다섯 곳 — A3-040·A3-056), 단언은
 * 다른 것을 넘겨도 컴파일된다. 여기서는 병합 쓰기(`options` 필수) 하나만 요구해 두 클래스가 그대로 맞는다.
 */
export interface MergeSetWriter {
  set<AppModelType, DbModelType extends DocumentData>(
    documentRef: DocumentReference<AppModelType, DbModelType>,
    data: PartialWithFieldValue<AppModelType>,
    options: SetOptions,
  ): unknown;
}
