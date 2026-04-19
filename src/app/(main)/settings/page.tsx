"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ClientList } from "@/components/settings/ClientList";
import { AccountList } from "@/components/settings/AccountList";
import { DataResetPanel } from "@/components/settings/DataResetPanel";

export default function SettingsPage() {
  const { user, isAdmin } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user && !isAdmin()) router.replace("/calendar");
  }, [user, isAdmin, router]);

  if (!user || !isAdmin()) return null;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-10">
      <h1 className="text-lg font-bold text-gray-800">설정</h1>
      <ClientList />
      <AccountList />
      <DataResetPanel />
    </div>
  );
}
