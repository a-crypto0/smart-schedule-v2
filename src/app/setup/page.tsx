"use client";
export const dynamic = "force-dynamic";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { setDoc, doc, getDocs, collection } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import toast from "react-hot-toast";

export default function SetupPage() {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [hasUsers, setHasUsers] = useState(false);
  const [form, setForm] = useState({ loginId: "", password: "", name: "" });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getDocs(collection(db, COLLECTIONS.USERS)).then((snap) => {
      setHasUsers(snap.size > 0);
      setChecked(true);
    });
  }, []);

  if (!checked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-gray-400 text-sm">
        확인 중...
      </div>
    );
  }

  if (hasUsers) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-600 mb-4">이미 계정이 존재합니다.</p>
          <button
            onClick={() => router.push("/login")}
            className="text-blue-600 text-sm underline"
          >
            로그인 페이지로
          </button>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.loginId || !form.password || !form.name) {
      toast.error("모든 항목을 입력해주세요.");
      return;
    }
    setLoading(true);
    try {
      const email = `${form.loginId}@center.local`;
      const credential = await createUserWithEmailAndPassword(auth, email, form.password);
      await setDoc(doc(db, COLLECTIONS.USERS, credential.user.uid), {
        uid: credential.user.uid,
        loginId: form.loginId,
        name: form.name,
        role: "admin",
        email,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
      toast.success("관리자 계정이 생성됐습니다.");
      router.push("/calendar");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8">
        <h1 className="text-xl font-bold text-center text-gray-800 mb-2">초기 설정</h1>
        <p className="text-xs text-gray-400 text-center mb-6">최초 관리자 계정을 생성합니다</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">이름</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="관리자 이름"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">아이디</label>
            <input
              type="text"
              value={form.loginId}
              onChange={(e) => setForm((f) => ({ ...f, loginId: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="로그인 아이디"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">비밀번호</label>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="6자 이상"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? "생성 중..." : "관리자 계정 생성"}
          </button>
        </form>
      </div>
    </div>
  );
}
