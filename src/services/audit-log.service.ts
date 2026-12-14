// src/services/audit-log.service.ts
import {
  collection,
  limit,
  orderBy,
  query,
  type Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import type { AuditLog } from "@/domain/audit/auditLog";
import { notifySubscriptionError } from "@/utils/subscriptionError";

export function subscribeRecentAuditLogs(
  cb: (logs: AuditLog[]) => void,
  maxCount = 100,
): Unsubscribe {
  const q = query(
    collection(db, "auditLogs"),
    orderBy("timestamp", "desc"),
    limit(maxCount),
  );
  return listenMetered("auditLogs.recent", q,
    (snap) => cb(snap.docs.map((d) => ({ ...d.data(), resourceId: d.data().resourceId ?? d.id } as AuditLog))),
    (err) => notifySubscriptionError("subscribeRecentAuditLogs", err),
  );
}
