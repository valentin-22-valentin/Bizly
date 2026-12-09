/** A problem the server told us about; `code` is one of its err_ codes. */
export class ApiError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("network");
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.status === 401) {
    location.replace("/"); // not logged in any more
    return new Promise<T>(() => {});
  }
  if (!res.ok) throw new ApiError((data as { error?: string } | null)?.error ?? "unknown");
  return data as T;
}
