import {
  enqueuePedido,
  getPendingPedidos,
  getFailedPedidos,
  getAllQueuedPedidos,
  resetSyncingPedidos,
  updatePedidoSyncStatus,
  removeSyncedPedido,
  saveFolioSincronizado,
} from "./db";
import { crearPedido } from "@/lib/services/pedidos";
import type { PedidoDraft } from "@/lib/supabase/types";

let syncing = false;

export interface SincronizadoFolio {
  queueId: string;
  numeroPedido: string;
}

export async function queueOrder(
  draft: PedidoDraft,
  cajeroId: string | null,
): Promise<string> {
  return enqueuePedido(
    draft as unknown as Record<string, unknown>,
    cajeroId,
  );
}

export async function syncQueue(
  cajeroId: string,
): Promise<{ synced: number; failed: number; folios: SincronizadoFolio[] }> {
  if (syncing) return { synced: 0, failed: 0, folios: [] };
  syncing = true;

  let synced = 0;
  let failed = 0;
  const folios: SincronizadoFolio[] = [];

  try {
    // Si una sincronización anterior se interrumpió (cierre de la app,
    // recarga), los pedidos quedaron en "syncing" y nunca se reintentarían.
    await resetSyncingPedidos();
    const pending = await getPendingPedidos();
    for (const item of pending) {
      try {
        await updatePedidoSyncStatus(item.id, "syncing");
        const numeroPedido = await crearPedido(
          item.draft as unknown as PedidoDraft,
          item.cajeroId ?? cajeroId,
        );
        await saveFolioSincronizado(item.id, numeroPedido);
        folios.push({ queueId: item.id, numeroPedido });
        await removeSyncedPedido(item.id);
        synced++;
      } catch (err) {
        await updatePedidoSyncStatus(
          item.id,
          "failed",
          err instanceof Error ? err.message : "Unknown error",
        );
        failed++;
      }
    }
  } finally {
    syncing = false;
  }

  return { synced, failed, folios };
}

export async function getQueueCount(): Promise<number> {
  // Incluye pendientes y fallidos: un pedido con precio cambiado debe
  // seguir visible para revisión, no desaparecer del contador.
  const queued = await getAllQueuedPedidos();
  return queued.length;
}

export async function listarPedidosFallidos() {
  return getFailedPedidos();
}

export async function retryFailedOrders(cajeroId: string) {
  const failed = await getFailedPedidos();
  for (const item of failed) {
    await updatePedidoSyncStatus(item.id, "pending");
  }
  if (failed.length === 0) {
    return { synced: 0, failed: 0, folios: [] };
  }
  return syncQueue(cajeroId);
}
