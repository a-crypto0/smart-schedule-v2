// src/features/settings/SettingsPanel.tsx
"use client";

import dynamic from "next/dynamic";
import { SettingsOverview } from "@/features/settings/components/SettingsOverview";
import type { SettingsTabKey } from "@/features/settings/navigation";

const ClientList = dynamic(() => import("@/features/settings/components/ClientList").then((module) => module.ClientList), { ssr: false });
const AccountList = dynamic(() => import("@/features/settings/components/AccountList").then((module) => module.AccountList), { ssr: false });
const DataResetPanel = dynamic(() => import("@/features/settings/components/DataResetPanel").then((module) => module.DataResetPanel), { ssr: false });
const PatternList = dynamic(() => import("@/features/settings/components/PatternList").then((module) => module.PatternList), { ssr: false });
const HolidayPanel = dynamic(() => import("@/features/settings/components/HolidayPanel").then((module) => module.HolidayPanel), { ssr: false });
const RateTablePanel = dynamic(() => import("@/features/settings/components/RateTablePanel").then((module) => module.RateTablePanel), { ssr: false });
const AuditLogPanel = dynamic(() => import("@/features/settings/components/AuditLogPanel").then((module) => module.AuditLogPanel), { ssr: false });
const WorkerAvailabilityPanel = dynamic(() => import("@/features/settings/components/WorkerAvailabilityPanel").then((module) => module.WorkerAvailabilityPanel), { ssr: false });
const StaffAttendancePanel = dynamic(() => import("@/features/settings/components/StaffAttendancePanel").then((module) => module.StaffAttendancePanel), { ssr: false });
const HouseCoachRosterPanel = dynamic(() => import("@/features/settings/components/HouseCoachRosterPanel").then((module) => module.HouseCoachRosterPanel), { ssr: false });
const PayrollPanel = dynamic(() => import("@/features/settings/components/PayrollPanel").then((module) => module.PayrollPanel), { ssr: false });
const SelfPayPanel = dynamic(() => import("@/features/settings/components/SelfPayPanel").then((module) => module.SelfPayPanel), { ssr: false });

export function SettingsPanel({ tab, onNavigate }: { tab: SettingsTabKey; onNavigate: (tab: SettingsTabKey) => void }) {
  switch (tab) {
    case "overview": return <SettingsOverview onNavigate={(key) => onNavigate(key as SettingsTabKey)} />;
    case "clients": return <ClientList />;
    case "accounts": return <AccountList />;
    case "patterns": return <PatternList />;
    case "coach-roster": return <HouseCoachRosterPanel />;
    case "rates": return <RateTablePanel />;
    case "attendance": return <StaffAttendancePanel />;
    case "availability": return <WorkerAvailabilityPanel />;
    case "payroll": return <PayrollPanel />;
    case "selfpay": return <SelfPayPanel />;
    case "holidays": return <HolidayPanel />;
    case "data": return <DataResetPanel />;
    case "audit": return <AuditLogPanel />;
  }
}
