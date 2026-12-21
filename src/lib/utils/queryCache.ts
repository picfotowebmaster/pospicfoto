const cache = new Map<string, { value: unknown; expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

const MAX_ENTRIES = 150;

export function invalidateQueryCache(prefix?: string) {
  if (!prefix) {
    cache.clear();
    inFlight.clear();
    return;
  }
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

/**
 * Caché compartida con deduplicación de peticiones en vuelo. Sirve para
 * búsquedas repetidas (clientes, datos fiscales) sin añadir dependencias.
 */
export function cachedQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 30_000,
): Promise<T> {
  const ahora = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > ahora) {
    return Promise.resolve(hit.value as T);
  }
  if (hit) cache.delete(key);

  const pendiente = inFlight.get(key);
  if (pendiente) return pendiente as Promise<T>;

  const promesa = (async () => {
    try {
      const value = await fetcher();
      cache.set(key, { value, expiresAt: Date.now() + ttlMs });
      if (cache.size > MAX_ENTRIES) {
        for (const [k, v] of cache) {
          if (v.expiresAt <= Date.now()) cache.delete(k);
        }
        if (cache.size > MAX_ENTRIES) {
          const primera = cache.keys().next().value;
          if (primera) cache.delete(primera);
        }
      }
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promesa);
  return promesa;
}
