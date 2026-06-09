// src/services/settings.service.ts
import {
  collection,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db, auth } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Client, Worker, AppUser, UserRole } from "@/types";

export function subscribeClients(cb: (clients: Client[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.CLIENTS), where("isActive", "==", true));
  return onSnapshot(q,
    (snap) => {
      const clients = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Client))
        .sort((a, b) => a.name.localeCompare(b.name, "ko"));
      cb(clients);
    },
    (err) => console.error("subscribeClients:", err)
  );
}

export function subscribeClientsForUser(user: AppUser | null, cb: (clients: Client[]) => void): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (user?.role === "worker") {
    const q = query(
      collection(db, COLLECTIONS.CLIENTS),
      where("assignedStaffIds", "array-contains", user.uid),
      where("isActive", "==", true),
    );
    return onSnapshot(q,
      (snap) => {
        const clients = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Client))
          .sort((a, b) => a.name.localeCompare(b.name, "ko"));
        cb(clients);
      },
      (err) => console.error("subscribeClientsForUser:", err)
    );
  }
  return subscribeClients(cb);
}

export function subscribeDashboardClientsForUser(user: AppUser | null, cb: (clients: Client[]) => void): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (user.role === "staff" || user.role === "worker") {
    const q = query(
      collection(db, COLLECTIONS.CLIENTS),
      where("assignedStaffIds", "array-contains", user.uid),
      where("isActive", "==", true),
    );
    return onSnapshot(q,
      (snap) => {
        const clients = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Client))
          .sort((a, b) => a.name.localeCompare(b.name, "ko"));
        cb(clients);
      },
      (err) => console.error("subscribeDashboardClientsForUser:", err),
    );
  }
  return subscribeClients(cb);
}

async function requestJson(path: string, init: RequestInit): Promise<Response> {
  const idToken = await getRequiredIdToken();
  return fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      ...init.headers,
    },
  });
}

async function assertOk(response: Response, fallback: string): Promise<void> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || fallback);
  }
}

export async function saveClient(
  data: Partial<Client>,
  id?: string,
  options?: { deleteFields?: string[] },
): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "POST",
    body: JSON.stringify({
      items: [{
        ...(id && { id }),
        data,
        ...(options?.deleteFields?.length && { deleteFields: options.deleteFields }),
      }],
    }),
  });
  await assertOk(response, "Failed to save client");
}

export async function saveClientsBatch(items: Array<{ data: Partial<Client>; id?: string }>): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
  await assertOk(response, "Failed to save clients");
}

export async function deleteClient(id: string): Promise<void> {
  const response = await requestJson("/api/clients", {
    method: "DELETE",
    body: JSON.stringify({ ids: [id] }),
  });
  await assertOk(response, "Failed to delete client");
}

// Returns all active non-admin users (지원인력 + 코치)
export function subscribeWorkers(cb: (workers: Worker[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("role", "in", ["worker", "coach"]),
    where("isActive", "==", true)
  );
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Worker))); },
    (err) => console.error("subscribeWorkers:", err)
  );
}

// Returns all active staff + worker + admin users (사회복지사 + 지원인력 + 관리자)
export function subscribeStaffAndWorkers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("role", "in", ["staff", "worker", "admin"]),
    where("isActive", "==", true)
  );
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => console.error("subscribeStaffAndWorkers:", err)
  );
}

export function subscribeAssignableWorkers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.USERS),
    where("role", "==", "worker"),
    where("isActive", "==", true),
  );
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => console.error("subscribeAssignableWorkers:", err),
  );
}

export function subscribeAllUsers(cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.USERS), orderBy("name"));
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser))); },
    (err) => console.error("subscribeAllUsers:", err)
  );
}

export async function createAccount(
  loginId: string,
  password: string,
  name: string,
  role: UserRole
): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch("/api/admin/accounts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ loginId, password, name, role }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to create account");
  }
}

export async function toggleUserActive(uid: string, isActive: boolean): Promise<void> {
  const idToken = await getRequiredIdToken();
  const response = await fetch(`/api/admin/users/${uid}/active`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ isActive }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to update account");
  }
}

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("User not authenticated");
  }
  return currentUser.getIdToken();
}

export async function resetAccountPassword(uid: string): Promise<string> {
  const idToken = await getRequiredIdToken();
  const response = await fetch("/api/admin/reset-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ uid }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to reset password");
  }

  const data = await response.json();
  return data.newPassword;
}
