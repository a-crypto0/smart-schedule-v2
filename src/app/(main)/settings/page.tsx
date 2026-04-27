"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ClientList } from "@/components/settings/ClientList";
import { AccountList } from "@/components/settings/AccountList";
import { DataResetPanel } from "@/components/settings/DataResetPanel";
import { PatternList } from "@/components/settings/PatternList";
import { HolidayPanel } from "@/components/settings/HolidayPanel";
import { RateTablePanel } from "@/components/settings/RateTablePanel";

const ALL_TABS = [
  { key: "clients",  label: "대상자",      adminOnly: false },
  { key: "accounts", label: "계정",        adminOnly: true  },
  { key: "patterns", label: "패턴",        adminOnly: false },
  { key: "holidays", label: "공휴일",      adminOnly: true  },
  { key: "rates",    label: "단가표",      adminOnly: true  },
  { key: "data",     label: "데이터 초기화", adminOnly: true  },
] as const;

type TabKey = typeof ALL_TABS[number]["key"];

export default function SettingsPage() {
  const { user, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("clients");

  const canAccess = isAdmin() || isStaff();

  useEffect(() => {
    if (user && !canAccess) router.replace("/calendar");
  }, [user, canAccess, router]);

  if (!user || !canAccess) return null;

  const tabs = ALL_TABS.filter((t) => !t.adminOnly || isAdmin());

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="text-lg font-bold text-gray-800 mb-6">설정</h1>

      <div className="flex border-b mb-6">
        {tabs.map((t) => (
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

      {tab === "clients"  && <ClientList />}
      {tab === "accounts" && <AccountList />}
      {tab === "patterns" && <PatternList />}
      {tab === "holidays" && <HolidayPanel />}
      {tab === "rates"    && <RateTablePanel />}
      {tab === "data"     && <DataResetPanel />}
    </div>
  );
}
