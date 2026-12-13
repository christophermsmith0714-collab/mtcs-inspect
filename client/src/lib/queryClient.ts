import { QueryClient, QueryFunction } from "@tanstack/react-query";
import type { Question } from "./data";

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

// ── Token storage ─────────────────────────────────────────────────────────────
// Persisted to sessionStorage so a page reload doesn't log the user out.
// sessionStorage is per-tab and cleared when the browser tab closes (safe).
const TOKEN_KEY = "mtcs_auth_token";
const USER_KEY  = "mtcs_auth_user";

let _authToken: string | null = (() => {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
})();

export function setAuthToken(token: string | null) {
  _authToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else        sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export function getAuthToken(): string | null {
  return _authToken;
}

// Persist / restore the logged-in user object across reloads
export function saveUserToSession(user: object | null) {
  try {
    if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    else       sessionStorage.removeItem(USER_KEY);
  } catch {}
}

export function loadUserFromSession(): any | null {
  try {
    const s = sessionStorage.getItem(USER_KEY);
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}

// ── Build headers with auth token ────────────────────────────────────────────
function buildHeaders(hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasBody) headers["Content-Type"] = "application/json";
  if (_authToken) headers["Authorization"] = `Bearer ${_authToken}`;
  return headers;
}

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type QuestionCache = {
  read(id: number): Question[] | undefined;
  write(id: number, rows: Question[]): Promise<void>;
};
let questions: QuestionCache | null = null;
export function setQuestionCache(cache: QuestionCache | null) {
  questions = cache;
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    let reason: string;
    try { reason = JSON.parse(text).error || res.statusText; }
    catch { reason = res.statusText || "Request failed"; }
    throw new RequestError(res.status, `${res.status}: ${reason}`);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
  timeoutMs?: number,
): Promise<Response> {
  const match = method === "GET" && url.match(/^\/api\/templates\/(\d+)\/questions$/);
  const cache = match && questions;
  const templateId = match ? Number(match[1]) : 0;
  const controller = new AbortController();
  const timeout = timeoutMs ?? (cache ? 8000 : 0);
  const timer = timeout ? setTimeout(() => controller.abort(), timeout) : undefined;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${url}`, {
      method,
      headers: buildHeaders(data !== undefined),
      body: data ? JSON.stringify(data) : undefined,
      signal: controller.signal,
    });
    if (cache && res.ok) {
      const rows: Question[] = await res.clone().json();
      if (cache === questions && Array.isArray(rows)) await cache.write(templateId, rows);
    }
  } catch (error) {
    if (cache && cache === questions) {
      const cached = cache.read(templateId);
      if (cached) return new Response(JSON.stringify(cached), {headers: {"Content-Type": "application/json"}});
      throw new Error("This checklist is not available offline yet. Reconnect and open it once.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }

  // Don't throw on auth errors — let callers handle them
  if (res.status === 401 || res.status === 403) return res;

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await apiRequest("GET", queryKey[0] as string);

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      // Let the question reader return a saved checklist without a network.
      networkMode: "always",
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
