import { useQuery } from "@tanstack/react-query";
import { useStore } from "./store";
import { accountKey, OfflineDatabase } from "./offline-db";
import { apiRequest, queryClient, loadUserFromSession } from "./queryClient";
import type { Work } from "@shared/work";

let start: { templateId: number; site: string; owner?: number } | undefined;
export function startAt(templateId: number, site = "") {
  start = { templateId, site, owner: loadUserFromSession()?.id };
}
export function scheduledFacility(templateId: number) {
  return start?.templateId === templateId && start.owner === loadUserFromSession()?.id ? start.site : "";
}
export function useWork() {
  const { currentUser, offline, pendingCount } = useStore();
  const key = currentUser ? accountKey(currentUser) : "";
  return useQuery<Work>({
    queryKey: ["work", key, offline, pendingCount === 0],
    enabled: !!currentUser,
    networkMode: "always",
    refetchOnMount: "always",
    staleTime: 5000,
    retry: false,
    queryFn: async () => {
      const db = new OfflineDatabase(key);
      if (!offline) {
        const res = await apiRequest("GET", "/api/work");
        if (!res.ok) throw new Error("Sign in again to see due dates.");
        const data = (await res.json()) as Work;
        await db.put("cache:work", data).catch(() => {});
        return data;
      }
      const saved = await db.read<Work>("cache:work");
      if (!saved) throw new Error("Connect to load schedules and closeouts.");
      return saved;
    },
  });
}
export async function changeWork(method: "DELETE" | "POST" | "PUT", path: string, values?: unknown) {
  const res = await apiRequest(method, "/api/work/" + path, values);
  if (!res.ok) throw new Error("Check your sign-in and try again.");
  await queryClient.invalidateQueries({ queryKey: ["work"] });
}
