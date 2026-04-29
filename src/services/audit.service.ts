// src/services/audit.service.ts
import { collection, doc, setDoc, query, orderBy, getDocs, limit, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { AuditLog } from "@/types";

export async function logAuditEvent(
  userId: string,
  userName: string,
  action: "create" | "update" | "delete",
  resource: string,
  resourceId: string,
  options?: {
    resourceName?: string;
    before?: Record<string, any>;
    after?: Record<string, any>;
    details?: string;
  }
): Promise<string> {
  try {
    const ref = doc(collection(db, COLLECTIONS.AUDIT_LOGS));
    const auditLog: AuditLog = {
      id: ref.id,
      timestamp: new Date().toISOString(),
      userId,
      userName,
      action,
      resource,
      resourceId,
      resourceName: options?.resourceName,
      changes:
        options?.before || options?.after
          ? {
              before: options?.before,
              after: options?.after,
            }
          : undefined,
      details: options?.details,
    };
    await setDoc(ref, auditLog);
    return ref.id;
  } catch (error) {
    console.error("감사 로그 저장 중 오류:", error);
    // 감시 로그 실패는 무시 (메인 작업에 영향 없음)
    return "";
  }
}

export async function getAuditLogs(options?: {
  userId?: string;
  resource?: string;
  action?: string;
  limit?: number;
}): Promise<AuditLog[]> {
  try {
    let constraints: any[] = [orderBy("timestamp", "desc")];

    if (options?.userId) {
      constraints.push(where("userId", "==", options.userId));
    }
    if (options?.resource) {
      constraints.push(where("resource", "==", options.resource));
    }
    if (options?.action) {
      constraints.push(where("action", "==", options.action));
    }
    if (options?.limit) {
      constraints.push(limit(options.limit));
    }

    const q = query(collection(db, COLLECTIONS.AUDIT_LOGS), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditLog);
  } catch (error) {
    console.error("감사 로그 조회 중 오류:", error);
    return [];
  }
}
