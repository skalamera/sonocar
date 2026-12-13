import { openDB, type IDBPDatabase } from "idb";
import {
  EMPTY_VEHICLE,
  type DiagnosticSession,
  type GeminiModelId,
  type VehicleProfile,
} from "@/lib/models";

const DB_NAME = "sonocar-db";
const DB_VERSION = 1;
const SESSIONS_STORE = "sessions";
const VIDEOS_STORE = "videos";

const KEY_DEFAULT_VEHICLE = "sonocar_default_vehicle";
const KEY_SELECTED_MODEL = "sonocar_selected_model";

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
          db.createObjectStore(SESSIONS_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(VIDEOS_STORE)) {
          db.createObjectStore(VIDEOS_STORE);
        }
      },
    });
  }
  return dbPromise;
}

export async function loadSessions(): Promise<DiagnosticSession[]> {
  if (typeof window === "undefined") return [];
  try {
    const db = await getDb();
    const all = (await db.getAll(SESSIONS_STORE)) as DiagnosticSession[];
    return all.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function saveSession(
  session: DiagnosticSession,
  videoBlob?: Blob
): Promise<DiagnosticSession[]> {
  const db = await getDb();
  const tx = db.transaction([SESSIONS_STORE, VIDEOS_STORE], "readwrite");
  await tx.objectStore(SESSIONS_STORE).put(session);
  if (videoBlob) {
    await tx.objectStore(VIDEOS_STORE).put(videoBlob, session.id);
  }
  await tx.done;
  return loadSessions();
}

export async function getVideoBlob(sessionId: string): Promise<Blob | null> {
  if (typeof window === "undefined") return null;
  try {
    const db = await getDb();
    return ((await db.get(VIDEOS_STORE, sessionId)) as Blob | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function deleteSession(
  sessionId: string
): Promise<DiagnosticSession[]> {
  const db = await getDb();
  const tx = db.transaction([SESSIONS_STORE, VIDEOS_STORE], "readwrite");
  await tx.objectStore(SESSIONS_STORE).delete(sessionId);
  await tx.objectStore(VIDEOS_STORE).delete(sessionId);
  await tx.done;
  return loadSessions();
}

export function loadDefaultVehicle(): VehicleProfile {
  if (typeof window === "undefined") return EMPTY_VEHICLE;
  try {
    const raw = window.localStorage.getItem(KEY_DEFAULT_VEHICLE);
    if (!raw) return EMPTY_VEHICLE;
    return { ...EMPTY_VEHICLE, ...(JSON.parse(raw) as Partial<VehicleProfile>) };
  } catch {
    return EMPTY_VEHICLE;
  }
}

export function saveDefaultVehicle(vehicle: VehicleProfile): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY_DEFAULT_VEHICLE, JSON.stringify(vehicle));
}

export function loadSelectedModel(): GeminiModelId {
  if (typeof window === "undefined") return "gemini-4-hydrogen";
  const val = window.localStorage.getItem(KEY_SELECTED_MODEL);
  return val === "gemini-4-neon" ? "gemini-4-neon" : "gemini-4-hydrogen";
}

export function saveSelectedModel(model: GeminiModelId): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY_SELECTED_MODEL, model);
}
