import { getApps, initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return cert(JSON.parse(serviceAccountKey));

  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) return cert({ projectId, clientEmail, privateKey });

  return applicationDefault();
}

function getAdminApp() {
  if (getApps().length > 0) return getApps()[0];
  return initializeApp({
    credential: buildCredential(),
    projectId: process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

export const adminAuth = getAuth(getAdminApp());
export const adminDb = getFirestore(getAdminApp());

export async function requireAdmin(authorization: string | null): Promise<{ uid: string; name: string }> {
  if (!authorization?.startsWith("Bearer ")) throw new Error("missing-token");

  const decoded = await adminAuth.verifyIdToken(authorization.slice("Bearer ".length));
  const userDoc = await adminDb.collection("users").doc(decoded.uid).get();
  const user = userDoc.data();
  if (!user?.isActive || user.role !== "admin") throw new Error("admin-required");

  return { uid: decoded.uid, name: user.name ?? decoded.uid };
}
