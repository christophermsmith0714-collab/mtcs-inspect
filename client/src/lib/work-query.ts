import { queryOptions } from "@tanstack/react-query";
import type { Work } from "@shared/work";
import { OfflineDatabase } from "./offline-db";
import { apiRequest } from "./queryClient";

export function workQuery(key: string, offline: boolean, pendingCount: number) {
  return queryOptions({
    queryKey: ["work", key, offline, pendingCount === 0],
    networkMode: "always",
    staleTime: 5000,
    retry: false,
    queryFn: async ({ signal }): Promise<Work> => {
      const db = new OfflineDatabase(key);
      if (!offline) {
        const res = await apiRequest("GET", "/api/work");
        if (!res.ok) throw new Error("Sign in again to see due dates.");
        const data = (await res.json()) as Work;
        if (!signal.aborted) await db.put("cache:work", data).catch(() => {});
        return data;
      }
      const saved = await db.read<Work>("cache:work");
      if (!saved) throw new Error("Connect to load schedules and closeouts.");
      return saved;
    },
  });
}
