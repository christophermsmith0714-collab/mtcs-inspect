import { useQuery } from "@tanstack/react-query";
import { useStore } from "./store";
import { accountKey } from "./offline-db";
import { apiRequest, queryClient, loadUserFromSession } from "./queryClient";
import { workQuery } from "./work-query";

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
  return useQuery({ ...workQuery(key, offline, pendingCount), enabled: !!currentUser });
}
export async function changeWork(method: "DELETE" | "POST" | "PUT", path: string, values?: unknown) {
  const res = await apiRequest(method, "/api/work/" + path, values);
  if (!res.ok) throw new Error("Check your sign-in and try again.");
  await queryClient.invalidateQueries({ queryKey: ["work"] });
}
