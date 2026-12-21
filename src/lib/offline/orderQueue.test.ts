import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  queueOrder,
  syncQueue,
  getQueueCount,
  listarPedidosFallidos,
  retryFailedOrders,
} from "./orderQueue";
import { crearPedido } from "@/lib/services/pedidos";

vi.mock("@/lib/services/pedidos", () => ({
  crearPedido: vi.fn(),
}));

vi.mock("./db", () => ({
  enqueuePedido: vi.fn(),
  getPendingPedidos: vi.fn(),
  getFailedPedidos: vi.fn(),
  getAllQueuedPedidos: vi.fn(),
  resetSyncingPedidos: vi.fn(),
  updatePedidoSyncStatus: vi.fn(),
  removeSyncedPedido: vi.fn(),
  saveFolioSincronizado: vi.fn(),
}));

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

const mockDraft = {
  cliente_nombre: "Test", cliente_telefono: "", fecha_entrega: "2026-01-01",
  hora_entrega: "10:00", requiere_correccion: false, lineas: [],
  subtotal: 0, anticipo: 0, total: 0, metodo_pago: "Efectivo" as const,
  ruta: "R1" as const, sucursal_id: "s1", marca_id: "m1",
};

describe("queueOrder", () => {
  it("encola un pedido offline con su vendedor", async () => {
    await queueOrder(mockDraft, "vendedor-1");
    expect(enqueuePedido).toHaveBeenCalledWith(
      expect.objectContaining({ cliente_nombre: "Test" }),
      "vendedor-1",
    );
  });
});

describe("syncQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 0 si no hay pendientes", async () => {
    vi.mocked(getPendingPedidos).mockResolvedValue([]);
    const result = await syncQueue("cajero-1");
    expect(result).toEqual({ synced: 0, failed: 0, folios: [] });
  });

  it("recupera pedidos atorados en syncing antes de sincronizar", async () => {
    vi.mocked(resetSyncingPedidos).mockResolvedValue(1);
    vi.mocked(getPendingPedidos).mockResolvedValue([
      { id: "off_1", draft: mockDraft, cajeroId: "vendedor-1", createdAt: Date.now(), syncStatus: "pending" },
    ]);
    vi.mocked(crearPedido).mockResolvedValue("PIC-PAL-00003");

    const result = await syncQueue("cajero-1");

    expect(resetSyncingPedidos).toHaveBeenCalledTimes(1);
    expect(crearPedido).toHaveBeenCalledTimes(1);
    expect(result.synced).toBe(1);
  });

  it("sincroniza pedidos pendientes exitosamente", async () => {
    vi.mocked(getPendingPedidos).mockResolvedValue([
      { id: "off_1", draft: mockDraft, cajeroId: "vendedor-1", createdAt: Date.now(), syncStatus: "pending" },
      { id: "off_2", draft: mockDraft, cajeroId: "vendedor-1", createdAt: Date.now(), syncStatus: "pending" },
    ]);
    vi.mocked(crearPedido).mockResolvedValue("PIC-PAL-00001");

    const result = await syncQueue("cajero-1");

    expect(crearPedido).toHaveBeenCalledTimes(2);
    expect(crearPedido).toHaveBeenNthCalledWith(1, expect.anything(), "vendedor-1");
    expect(crearPedido).toHaveBeenNthCalledWith(2, expect.anything(), "vendedor-1");
    expect(updatePedidoSyncStatus).toHaveBeenCalledWith("off_1", "syncing");
    expect(removeSyncedPedido).toHaveBeenCalledWith("off_1");
    expect(saveFolioSincronizado).toHaveBeenCalledWith(
      "off_1",
      "PIC-PAL-00001",
    );
    expect(result).toEqual({
      synced: 2,
      failed: 0,
      folios: [
        { queueId: "off_1", numeroPedido: "PIC-PAL-00001" },
        { queueId: "off_2", numeroPedido: "PIC-PAL-00001" },
      ],
    });
  });

  it("conserva el vendedor original sobre el usuario que sincroniza", async () => {
    vi.mocked(getPendingPedidos).mockResolvedValue([
      {
        id: "off_1",
        draft: mockDraft,
        cajeroId: "vendedor-original",
        createdAt: Date.now(),
        syncStatus: "pending",
      },
    ]);
    vi.mocked(crearPedido).mockResolvedValue("PIC-PAL-00001");

    await syncQueue("usuario-que-sincroniza");

    expect(crearPedido).toHaveBeenCalledWith(
      expect.anything(),
      "vendedor-original",
    );
  });

  it("maneja fallos individuales sin detener", async () => {
    vi.mocked(getPendingPedidos).mockResolvedValue([
      { id: "off_1", draft: mockDraft, cajeroId: "vendedor-1", createdAt: Date.now(), syncStatus: "pending" },
      { id: "off_2", draft: mockDraft, cajeroId: "vendedor-1", createdAt: Date.now(), syncStatus: "pending" },
    ]);
    vi.mocked(crearPedido)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce("PIC-PAL-00002");

    const result = await syncQueue("cajero-1");

    expect(updatePedidoSyncStatus).toHaveBeenCalledWith("off_1", "failed", "Network error");
    expect(removeSyncedPedido).toHaveBeenCalledWith("off_2");
    expect(result).toEqual({
      synced: 1,
      failed: 1,
      folios: [{ queueId: "off_2", numeroPedido: "PIC-PAL-00002" }],
    });
  });
});

describe("getQueueCount", () => {
  it("cuenta pendientes y fallidos", async () => {
    vi.mocked(getAllQueuedPedidos).mockResolvedValue([
      { id: "off_1", draft: {}, cajeroId: null, createdAt: Date.now(), syncStatus: "pending" },
      { id: "off_2", draft: {}, cajeroId: null, createdAt: Date.now(), syncStatus: "failed" },
    ]);
    expect(await getQueueCount()).toBe(2);
  });

  it("retorna 0 si no hay pedidos en cola", async () => {
    vi.mocked(getAllQueuedPedidos).mockResolvedValue([]);
    expect(await getQueueCount()).toBe(0);
  });
});

describe("pedidos fallidos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lista los pedidos fallidos", async () => {
    const fallido = {
      id: "off_9",
      draft: mockDraft,
      cajeroId: "vendedor-1",
      createdAt: Date.now(),
      syncStatus: "failed" as const,
      errorMessage: "Precio desactualizado",
    };
    vi.mocked(getFailedPedidos).mockResolvedValue([fallido]);
    expect(await listarPedidosFallidos()).toEqual([fallido]);
  });

  it("reintenta los fallidos pasándolos a pending y sincronizando", async () => {
    vi.mocked(getFailedPedidos).mockResolvedValue([
      {
        id: "off_9",
        draft: mockDraft,
        cajeroId: "vendedor-1",
        createdAt: Date.now(),
        syncStatus: "failed",
        errorMessage: "Error",
      },
    ]);
    vi.mocked(getPendingPedidos).mockResolvedValue([]);

    const result = await retryFailedOrders("cajero-1");

    expect(updatePedidoSyncStatus).toHaveBeenCalledWith("off_9", "pending");
    expect(getPendingPedidos).toHaveBeenCalled();
    expect(result).toEqual({ synced: 0, failed: 0, folios: [] });
  });

  it("no sincroniza si no hay fallidos", async () => {
    vi.mocked(getFailedPedidos).mockResolvedValue([]);
    const result = await retryFailedOrders("cajero-1");
    expect(result).toEqual({ synced: 0, failed: 0, folios: [] });
    expect(getPendingPedidos).not.toHaveBeenCalled();
  });
});
