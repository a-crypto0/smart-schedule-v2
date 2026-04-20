"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ClientList } from "@/components/settings/ClientList";
import { AccountList } from "@/components/settings/AccountList";
import { DataResetPanel } from "@/components/settings/DataResetPanel";
import { PatternList } from "@/components/settings/PatternList";
import { HolidayPanel } from "@/components/settings/HolidayPanel";

const TABS = [
  { key: "clients", label: "대상자" },
  { key: "accounts", label: "계정" },
  { key: "patterns", label: "패턴" },
  { key: "holidays", label: "공휴일" },
  { key: "data", label: "데이터 초기화" },
] as const;

type TabKey = typeof TABS[number]["key"];

export default function SettingsPage() {
  const { user, isAdmin } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("clients");

  useEffect(() => {
    if (user && !isAdmin()) router.replace("/calendar");
  }, [user, isAdmin, router]);

  if (!user || !isAdmin()) return null;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="text-lg font-bold text-gray-800 mb-6">설정</h1>

      <div className="flex border-b mb-6">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.key
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "clients" && <ClientList />}
      {tab === "accounts" && <AccountList />}
      {tab === "patterns" && <PatternList />}
      {tab === "holidays" && <HolidayPanel />}
      {tab === "data" && <DataResetPanel />}
    </div>
  );
}
