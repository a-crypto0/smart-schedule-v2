// src/domain/audit/auditEnvelope.ts — 모든 감사 로그가 공유하는 봉투(빌더는 `src/domain/audit/auditLog.ts`)
import { auditLogExpireAt, type AuditAction, type AuditActor } from "@/domain/audit/auditLog.types";

/**
 * 모든 감사 로그가 공유하는 봉투(누가·언제·무엇을·보존만료) — 빌더는 이것 하나로 공통 필드를 만든다.
 * action의 구체 유니온 타입을 잃지 않도록 제네릭으로 받는다.
 */
export function auditEnvelope<A extends AuditAction, R extends string>(
  action: A,
  actor: AuditActor,
  resourceId: R,
  timestamp: string,
) {
  return {
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resourceId,
    timestamp,
  };
}
