import { openDB, type IDBPDatabase } from "idb";

const DB_NAME = "picphoto-offline";
const DB_VERSION = 2;

export interface CatalogoCache {
  key: string;
  data: unknown;
  updatedAt: number;
}

export interface PedidoEnCola {
  id: string;
  draft: Record<string, unknown>;
  cajeroId: string | null;
  createdAt: number;
  syncStatus: "pending" | "syncing" | "failed";
  errorMessage?: string;
}

export interface PedidoDraftCache {
  id: "current_draft";
  data: Record<string, unknown>;
  updatedAt: number;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("catalogo")) {
          db.createObjectStore("catalogo", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("pedidosQueue")) {
          const store = db.createObjectStore("pedidosQueue", { keyPath: "id" });
          store.createIndex("syncStatus", "syncStatus");
          store.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("pedidoDraft")) {
          db.createObjectStore("pedidoDraft", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("pedidoFolios")) {
          db.createObjectStore("pedidoFolios", { keyPath: "queueId" });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveCatalogo(key: string, data: unknown): Promise<void> {
  const db = await getDB();
  await db.put("catalogo", { key, data, updatedAt: Date.now() });
}

export async function getCatalogo<T = unknown>(key: string): Promise<T | null> {
  const db = await getDB();
  const entry = await db.get("catalogo", key);
  if (!entry) return null;
  return entry.data as T;
}

export async function hasCatalogo(key: string): Promise<boolean> {
  const entry = await getCatalogo(key);
  return entry !== null;
}

export async function catalogoStaleMs(key: string): Promise<number | null> {
  const db = await getDB();
  const entry = await db.get("catalogo", key);
  if (!entry) return null;
  return Date.now() - entry.updatedAt;
}

export async function enqueuePedido(
  draft: Record<string, unknown>,
  cajeroId: string | null,
): Promise<string> {
  const db = await getDB();
  const id = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await db.put("pedidosQueue", {
    id,
    draft,
    cajeroId,
    createdAt: Date.now(),
    syncStatus: "pending",
  });
  return id;
}

export async function getPendingPedidos(): Promise<PedidoEnCola[]> {
  const db = await getDB();
  return db.getAllFromIndex("pedidosQueue", "syncStatus", "pending");
}

export async function getFailedPedidos(): Promise<PedidoEnCola[]> {
  const db = await getDB();
  return db.getAllFromIndex("pedidosQueue", "syncStatus", "failed");
}

export async function getAllQueuedPedidos(): Promise<PedidoEnCola[]> {
  const db = await getDB();
  return db.getAll("pedidosQueue");
}

export async function resetSyncingPedidos(): Promise<number> {
  const db = await getDB();
  const todos = (await db.getAll("pedidosQueue")) as PedidoEnCola[];
  const atorados = todos.filter((pedido) => pedido.syncStatus === "syncing");
  await Promise.all(
    atorados.map((pedido) =>
      db.put("pedidosQueue", { ...pedido, syncStatus: "pending" }),
    ),
  );
  return atorados.length;
}

export async function updatePedidoSyncStatus(
  id: string,
  syncStatus: PedidoEnCola["syncStatus"],
  errorMessage?: string,
): Promise<void> {
  const db = await getDB();
  const entry = await db.get("pedidosQueue", id) as PedidoEnCola | undefined;
  if (!entry) return;
  const actualizado: PedidoEnCola = { ...entry, syncStatus };
  if (errorMessage !== undefined) {
    actualizado.errorMessage = errorMessage;
  } else {
    delete actualizado.errorMessage;
  }
  await db.put("pedidosQueue", actualizado);
}

export async function removeSyncedPedido(id: string): Promise<void> {
  const db = await getDB();
  await db.delete("pedidosQueue", id);
}

export async function savePedidoDraft(data: Record<string, unknown>): Promise<void> {
  const db = await getDB();
  await db.put("pedidoDraft", { id: "current_draft", data, updatedAt: Date.now() });
}

export async function getPedidoDraft(): Promise<Record<string, unknown> | null> {
  const db = await getDB();
  const entry = await db.get("pedidoDraft", "current_draft");
  if (!entry) return null;
  return entry.data;
}

export async function clearPedidoDraft(): Promise<void> {
  const db = await getDB();
  await db.delete("pedidoDraft", "current_draft");
}

export interface FolioSincronizado {
  queueId: string;
  numeroPedido: string;
  sincronizadoEn: number;
}

export async function saveFolioSincronizado(
  queueId: string,
  numeroPedido: string,
): Promise<void> {
  const db = await getDB();
  await db.put("pedidoFolios", {
    queueId,
    numeroPedido,
    sincronizadoEn: Date.now(),
  });
}

export async function getFolioSincronizado(
  queueId: string,
): Promise<FolioSincronizado | null> {
  const db = await getDB();
  const entry = await db.get("pedidoFolios", queueId);
  return (entry as FolioSincronizado | undefined) ?? null;
}

export async function getAllFoliosSincronizados(
  limite = 20,
): Promise<FolioSincronizado[]> {
  const db = await getDB();
  const todos = (await db.getAll("pedidoFolios")) as FolioSincronizado[];
  return todos
    .sort((a, b) => b.sincronizadoEn - a.sincronizadoEn)
    .slice(0, limite);
}
