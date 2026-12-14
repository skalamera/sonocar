import { openDB, type IDBPDatabase } from "idb";
import {
  EMPTY_VEHICLE,
  formatVehicleDisplayName,
  type DiagnosticSession,
  type GeminiModelId,
  type VehicleProfile,
} from "@/lib/models";

const DB_NAME = "sonocar-db";
const DB_VERSION = 1;
const SESSIONS_STORE = "sessions";
const VIDEOS_STORE = "videos";

const KEY_DEFAULT_VEHICLE = "sonocar_default_vehicle";
const KEY_GARAGE_VEHICLES = "sonocar_garage_vehicles";
const KEY_ACTIVE_VEHICLE_ID = "sonocar_active_vehicle_id";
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

export function attachmentBlobKey(sessionId: string, attachmentId: string): string {
  return `${sessionId}::${attachmentId}`;
}

export async function saveAttachmentBlobs(
  sessionId: string,
  entries: Array<{ id: string; blob: Blob }>
): Promise<void> {
  if (typeof window === "undefined" || entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(VIDEOS_STORE, "readwrite");
  const store = tx.objectStore(VIDEOS_STORE);
  for (const { id, blob } of entries) {
    await store.put(blob, attachmentBlobKey(sessionId, id));
  }
  await tx.done;
}

export async function getSessionAttachmentBlobs(
  sessionId: string,
  attachmentIds: string[]
): Promise<Record<string, Blob>> {
  if (typeof window === "undefined" || attachmentIds.length === 0) return {};
  try {
    const db = await getDb();
    const out: Record<string, Blob> = {};
    for (const id of attachmentIds) {
      const blob = (await db.get(
        VIDEOS_STORE,
        attachmentBlobKey(sessionId, id)
      )) as Blob | undefined;
      if (blob) {
        out[id] = blob;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function deleteAttachmentBlob(
  sessionId: string,
  attachmentId: string
): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const db = await getDb();
    await db.delete(VIDEOS_STORE, attachmentBlobKey(sessionId, attachmentId));
  } catch {
    // Ignore cleanup errors
  }
}

export async function deleteSession(
  sessionId: string
): Promise<DiagnosticSession[]> {
  const db = await getDb();
  const tx = db.transaction([SESSIONS_STORE, VIDEOS_STORE], "readwrite");
  const sessionsStore = tx.objectStore(SESSIONS_STORE);
  const videosStore = tx.objectStore(VIDEOS_STORE);
  const existing = (await sessionsStore.get(sessionId)) as
    | DiagnosticSession
    | undefined;
  const attachmentIds = [
    ...(existing?.extraAttachments ?? []).map((a) => a.id),
    ...(existing?.chatMessages ?? []).flatMap((m) =>
      (m.attachments ?? []).map((a) => a.id)
    ),
  ];
  await sessionsStore.delete(sessionId);
  await videosStore.delete(sessionId);
  for (const attId of attachmentIds) {
    await videosStore.delete(attachmentBlobKey(sessionId, attId));
  }
  await tx.done;
  return loadSessions();
}

export function loadGarageVehicles(): VehicleProfile[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY_GARAGE_VEHICLES);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VehicleProfile>[];
      if (Array.isArray(parsed)) {
        return parsed.map((v) => ({ ...EMPTY_VEHICLE, ...v }));
      }
    }
    // Migrate legacy single default vehicle if present
    const legacyRaw = window.localStorage.getItem(KEY_DEFAULT_VEHICLE);
    if (legacyRaw) {
      const legacy = {
        ...EMPTY_VEHICLE,
        ...(JSON.parse(legacyRaw) as Partial<VehicleProfile>),
      };
      if (formatVehicleDisplayName(legacy) !== "Unspecified Vehicle") {
        const id = legacy.id || crypto.randomUUID();
        const migrated = [{ ...legacy, id }];
        saveGarageVehicles(migrated);
        saveActiveVehicleId(id);
        return migrated;
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function saveGarageVehicles(vehicles: VehicleProfile[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY_GARAGE_VEHICLES, JSON.stringify(vehicles));
}

export function loadActiveVehicleId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(KEY_ACTIVE_VEHICLE_ID);
}

export function saveActiveVehicleId(id: string | null): void {
  if (typeof window === "undefined") return;
  if (!id) {
    window.localStorage.removeItem(KEY_ACTIVE_VEHICLE_ID);
  } else {
    window.localStorage.setItem(KEY_ACTIVE_VEHICLE_ID, id);
  }
}

export function getActiveVehicle(): VehicleProfile {
  const list = loadGarageVehicles();
  if (list.length === 0) return EMPTY_VEHICLE;
  const activeId = loadActiveVehicleId();
  return list.find((v) => v.id === activeId) ?? list[0];
}

export function upsertGarageVehicle(
  vehicle: VehicleProfile,
  setActive = true
): VehicleProfile[] {
  const list = loadGarageVehicles();
  const normalizedId = vehicle.id || crypto.randomUUID();
  const normalized: VehicleProfile = {
    ...EMPTY_VEHICLE,
    ...vehicle,
    id: normalizedId,
  };
  const idx = list.findIndex((v) => v.id === normalizedId);
  if (idx >= 0) {
    list[idx] = normalized;
  } else {
    list.unshift(normalized);
  }
  saveGarageVehicles(list);
  if (setActive || !loadActiveVehicleId() || list.length === 1) {
    saveActiveVehicleId(normalizedId);
  }
  return list;
}

export function deleteGarageVehicle(vehicleId: string): VehicleProfile[] {
  const remaining = loadGarageVehicles().filter((v) => v.id !== vehicleId);
  saveGarageVehicles(remaining);
  const curActive = loadActiveVehicleId();
  if (curActive === vehicleId || !remaining.some((v) => v.id === curActive)) {
    saveActiveVehicleId(remaining[0]?.id ?? null);
  }
  return remaining;
}

export function selectActiveGarageVehicle(vehicleId: string): void {
  const list = loadGarageVehicles();
  if (!list.some((v) => v.id === vehicleId)) return;
  saveActiveVehicleId(vehicleId);
}

export function loadDefaultVehicle(): VehicleProfile {
  return getActiveVehicle();
}

export function saveDefaultVehicle(vehicle: VehicleProfile): void {
  upsertGarageVehicle(vehicle, true);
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
