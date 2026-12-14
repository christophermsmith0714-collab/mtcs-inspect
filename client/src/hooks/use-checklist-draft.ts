import { useCallback, useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/data";
import { blankAnswer } from "@/lib/checklist";
import { useStore, type Inspection } from "@/lib/store";
import { operationalRecordSchema, type OperationalRecord } from "@shared/operational-records";

export type SiteFields = Pick<Inspection,
  "inspectionName" | "facilityName" | "facilityAddress" | "inspectorName" | "inspectionDate" | "generalComments">;

/**
 * Serialize writes even if a note is changed while its previous value is being saved.
 * A successful save means the current snapshot is durable on this device; the store
 * tracks network delivery separately. Never reopen a completed record on mount.
 */
export function useChecklistDraft(initial: Inspection) {
  const { saveInspection } = useStore();
  const save = useRef(saveInspection);
  save.current = saveInspection;
  const [record, setRecord] = useState(initial);
  const persistedId = useRef(initial.id);
  const [state, setState] = useState<"saved" | "pending" | "failed">("saved");
  const latest = useRef(initial);
  const saved = useRef(initial);
  const running = useRef<Promise<void> | null>(null);
  const timer = useRef<number>();
  const mounted = useRef(true);

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    if (running.current) return running.current;
    if (latest.current === saved.current) return Promise.resolve();
    if (mounted.current) setState("pending");
    const drain = async () => {
      while (latest.current !== saved.current) {
        const snapshot = latest.current;
        const { createdAt, ...payload } = snapshot;
        if (!payload.inspectorName.trim() || !payload.inspectionDate)
          throw new Error("Enter the inspector and date to save.");
        if (payload.recordData && !operationalRecordSchema.safeParse(payload.recordData).success)
          throw new Error("Check the dates and quantities in the record.");
        const result = await save.current({ ...payload, id: persistedId.current || null });
        persistedId.current = result.id;
        saved.current = snapshot;
      }
    };
    running.current = drain().then(() => {
      running.current = null;
      if (latest.current !== saved.current) return flush();
      if (mounted.current) setState("saved");
    }, error => {
      running.current = null;
      if (mounted.current) setState("failed");
      throw error;
    });
    return running.current;
  }, []);

  useEffect(() => {
    mounted.current = true;
    const persist = () => { void flush().catch(() => {}); };
    const hide = () => { if (document.hidden) persist(); };
    const leave = (event: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) {
        persist();
        event.preventDefault();
        event.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", persist);
    window.addEventListener("beforeunload", leave);
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", hide);
      persist();
    };
  }, [flush]);

  const update = useCallback((patch: Partial<SiteFields> | Pick<Inspection, "answers"> | Pick<Inspection, "recordData">, typing = false) => {
    const next = { ...latest.current, ...patch, status: "in_progress" as const, completedAt: null };
    latest.current = next;
    setRecord(next);
    setState("pending");
    window.clearTimeout(timer.current);
    if (typing) timer.current = window.setTimeout(() => void flush().catch(() => {}), 250);
    else void flush().catch(() => {});
  }, [flush]);

  const changeCheck = useCallback((index: number, patch: Partial<OperationalRecord["checks"][number]>) => {
    const recordData = latest.current.recordData;
    if (!recordData) return;
    const checks = recordData.checks.slice();
    checks[index] = { ...checks[index], ...patch };
    update({ recordData: { ...recordData, checks } }, true);
  }, [update]);

  function changeResponse(questionId: number, patch: Partial<Omit<Answer, "questionId">>) {
    const answers = latest.current.answers.slice();
    const index = answers.findIndex(a => a.questionId === questionId);
    const previous = answers[index] ?? blankAnswer(questionId);
    const next = { ...previous, ...patch };
    if (index < 0) answers.push(next);
    else answers[index] = next;
    update({ answers }, patch.comments !== undefined);
  }

  async function finish() {
    await flush();
    const { createdAt, ...payload } = latest.current;
    return save.current({ ...payload, id: persistedId.current || null, status: "completed", completedAt: new Date().toISOString() });
  }
  return { record, state, flush, finish, update, changeResponse, changeCheck, persistedId };
}
