// src/features/access/SetupPage.tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

export function SetupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ loginId: "", password: "", name: "", setupSecret: "" });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.loginId || !form.password || !form.name || !form.setupSecret) {
      toast.error("모든 항목을 입력해주세요.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-setup-secret": form.setupSecret },
        body: JSON.stringify({ loginId: form.loginId, password: form.password, name: form.name }),
      });
      if (!response.ok) {
        const error = await response.json();
        if (response.status === 409) {
          toast.error("이미 계정이 존재합니다. 로그인 페이지로 이동합니다.");
          router.push("/login");
          return;
        }
        throw new Error(error.error || "초기 관리자 계정 생성에 실패했습니다.");
      }
      toast.success("관리자 계정이 생성됐습니다. 로그인해주세요.");
      router.push("/login");
    } catch (err: unknown) {
      toast.error(apiErrorText(err, "초기 관리자 계정 생성에 실패했습니다."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-lg p-8">
        <h1 className="text-xl font-bold text-center text-gray-800 mb-2">초기 설정</h1>
        <p className="text-xs text-gray-400 text-center mb-6">배포 환경의 비밀키로 최초 관리자 계정을 생성합니다.</p>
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
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">초기 설정 비밀키</label>
            <input
              type="password"
              value={form.setupSecret}
              onChange={(e) => setForm((f) => ({ ...f, setupSecret: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="배포 환경에 설정된 비밀키"
            />
            <p className="mt-1.5 text-xs text-gray-400 leading-relaxed">
              비밀키는 시스템을 배포한 담당자(개발자)가 배포 환경 변수
              <code className="mx-1 px-1 bg-gray-100 rounded text-gray-600">SETUP_BOOTSTRAP_SECRET</code>
              로 설정한 값입니다. 모르시면 배포 담당자에게 문의해주세요.
            </p>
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
