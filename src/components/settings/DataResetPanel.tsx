"use client";
import { useState } from "react";
import { collection, getDocs, writeBatch, doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

const RESET_COLLECTIONS = [
  COLLECTIONS.SCHEDULES,
  COLLECTIONS.TODOS,
  COLLECTIONS.HOUSE_COACH_SHIFTS,
  COLLECTIONS.CLIENTS,
];

export function DataResetPanel() {
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (!confirm("⚠️ 모든 데이터(근무, 일정, 대상자, 주거코치 근무)가 영구 삭제됩니다.\n\n정말 초기화하시겠습니까?")) return;
    if (!confirm("마지막 확인: 되돌릴 수 없습니다. 계속하시겠습니까?")) return;

    setLoading(true);
    try {
      for (const col of RESET_COLLECTIONS) {
        const snap = await getDocs(collection(db, col));
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(doc(db, col, d.id)));
        await batch.commit();
      }
      toast.success("모든 데이터가 초기화됐습니다.");
    } catch {
      toast.error("초기화 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-red-200 rounded-xl p-5 bg-red-50">
      <h3 className="text-sm font-semibold text-red-700 mb-2">데이터 초기화</h3>
      <p className="text-xs text-red-500 mb-4">
        근무, 일정, 주거코치 근무, 대상자 데이터를 모두 삭제합니다. 계정(사용자)은 삭제되지 않습니다.
      </p>
      <Button variant="danger" size="sm" onClick={handleReset} disabled={loading}>
        {loading ? "초기화 중..." : "전체 데이터 초기화"}
      </Button>
    </div>
  );
}
