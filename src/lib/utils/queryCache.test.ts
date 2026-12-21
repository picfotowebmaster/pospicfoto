import { describe, it, expect, vi, beforeEach } from "vitest";
import { cachedQuery, invalidateQueryCache } from "./queryCache";

describe("queryCache", () => {
  beforeEach(() => {
    invalidateQueryCache();
  });

  it("deduplica peticiones concurrentes con la misma clave", async () => {
    const fetcher = vi.fn().mockResolvedValue(["ana"]);
    const [a, b] = await Promise.all([
      cachedQuery("clientes:ana", fetcher),
      cachedQuery("clientes:ana", fetcher),
    ]);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a).toEqual(["ana"]);
    expect(b).toEqual(["ana"]);
  });

  it("reutiliza el valor cacheado dentro del TTL", async () => {
    const fetcher = vi.fn().mockResolvedValue("valor");
    await cachedQuery("clave", fetcher, 60_000);
    const segundo = await cachedQuery("clave", fetcher, 60_000);

    expect(segundo).toBe("valor");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("invalida por prefijo", async () => {
    const fetcher = vi.fn().mockReturnValueOnce("uno").mockReturnValueOnce("dos");
    await cachedQuery("clientes:ana", fetcher, 60_000);
    invalidateQueryCache("clientes:");
    const valor = await cachedQuery("clientes:ana", fetcher, 60_000);
    expect(valor).toBe("dos");
  });
});
