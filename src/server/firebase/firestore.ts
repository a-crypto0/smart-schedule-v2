/** Route Handler가 Firebase Admin SDK를 직접 참조하지 않도록 제공하는 서버 전용 경계. */
export { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
export type {
  DocumentData,
  DocumentReference,
  Firestore,
  Transaction,
  WriteBatch,
} from "firebase-admin/firestore";
