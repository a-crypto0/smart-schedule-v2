// src/services/settings.service.ts
import {
  collection, doc, addDoc, updateDoc,
  onSnapshot, query, where, orderBy, Unsubscribe, setDoc,
} from "firebase/firestore";
import { createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import { initializeApp, deleteApp } from "firebase/app";
import { firebaseConfig } from "@/lib/firebase";
import { db, auth } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Client, Worker, AppUser, UserRole } from "@/types";

export function subscribeClients(cb: (clients: Client[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.CLIENTS), orderBy("name"));
  return onSnapshot(q,
    (snap) => {
      const clients = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as Client))
        .filter((c) => c.isActive !== false);
      cb(clients);
    },
    (err) => console.error("subscribeClients:", err)
  );
}

export async function saveClient(data: Partial<Client>, id?: string): Promise<void> {
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.CLIENTS, id), {
      ...data,
      updatedAt: new Date().toISOString(),
    });
  } else {
    await addDoc(collection(db, COLLECTIONS.CLIENTS), {
      ...data,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
  }
}

export async function deleteClient(id: string): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.CLIENTS, id), { isActive: false });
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
  const email = `${loginId}@center.local`;
  const secondaryApp = initializeApp(firebaseConfig, `secondary-${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    await setDoc(doc(db, COLLECTIONS.USERS, credential.user.uid), {
      uid: credential.user.uid,
      loginId,
      name,
      role,
      email,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
  } finally {
    await deleteApp(secondaryApp);
  }
}

export async function toggleUserActive(uid: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), { isActive });
}

export async function resetAccountPassword(uid: string): Promise<string> {
  // Get current user's ID token for authorization
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("User not authenticated");
  }

  const idToken = await currentUser.getIdToken();

  // Call API endpoint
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
