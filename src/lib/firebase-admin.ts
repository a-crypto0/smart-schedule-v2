import { getApps, initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return cert(JSON.parse(serviceAccountKey));

  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) return cert({ projectId, clientEmail, privateKey });

  throw new Error(
    "Firebase Admin credentials are missing. Configure FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.",
  );
}

function getAdminApp() {
  if (getApps().length > 0) return getApps()[0];
  return initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

export function getAdminDb() {
  return getFirestore(getAdminApp());
}

export async function requireActiveUser(authorization: string | null): Promise<{ uid: string; name: string; role: string }> {
  if (!authorization?.startsWith("Bearer ")) throw new Error("missing-token");

  const adminAuth = getAdminAuth();
  const adminDb = getAdminDb();
  const decoded = await adminAuth.verifyIdToken(authorization.slice("Bearer ".length));
  const userDoc = await adminDb.collection("users").doc(decoded.uid).get();
  const user = userDoc.data();
  if (!user?.isActive) throw new Error("active-user-required");

  return { uid: decoded.uid, name: user.name ?? decoded.uid, role: user.role };
}

export async function requireAdmin(authorization: string | null): Promise<{ uid: string; name: string }> {
  const user = await requireActiveUser(authorization);
  if (user.role !== "admin") throw new Error("admin-required");
  return { uid: user.uid, name: user.name };
}

export async function requireScheduleEditor(authorization: string | null): Promise<{ uid: string; name: string; role: "admin" | "staff" }> {
  const user = await requireActiveUser(authorization);
  if (user.role !== "admin" && user.role !== "staff") throw new Error("editor-required");
  return { uid: user.uid, name: user.name, role: user.role };
}
