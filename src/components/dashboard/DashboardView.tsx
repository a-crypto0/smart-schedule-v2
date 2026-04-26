"use client";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { subscribeClients } from "@/services/settings.service";
import { getAssignedClients } from "@/utils/permissions";
import { useAuth } from "@/lib/auth-context";
import { SERVICE_COLORS } from "@/constants";
import type { Client } from "@/types";

function ClientCard({ client }: { client: Client }) {
  const services = Object.keys(client.serviceLimits ?? {});
  return (
    <Link
      href={`/calendar?clients=${client.id}`}
      className="block bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all p-5"
    >
      <div className="text-lg font-bold text-gray-900 mb-3 truncate">{client.name}</div>
      {services.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {services.map((s) => (
            <span
              key={s}
              className="text-xs px-2 py-0.5 rounded-full text-white font-medium"
              style={{ backgroundColor: SERVICE_COLORS[s] ?? "#6B7280" }}
            >
              {s}
            </span>
          ))}
        </div>
      ) : (
        <span className="text-xs text-gray-400">서비스 미등록</span>
      )}
    </Link>
  );
}

export function DashboardView() {
  const { user } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);

  useEffect(() => {
    return subscribeClients(setClients);
  }, []);

  const assignedClients = useMemo(
    () => getAssignedClients(user, clients),
    [user, clients]
  );

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">안녕하세요, {user?.name}님</h1>
        <p className="text-gray-400 mt-1 text-sm">담당 대상자를 선택하면 일정을 볼 수 있습니다.</p>
      </div>

      {assignedClients.length === 0 ? (
        <p className="text-gray-400 text-sm">담당 대상자가 없습니다.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {assignedClients.map((client) => (
            <ClientCard key={client.id} client={client} />
          ))}
        </div>
      )}
    </div>
  );
}
