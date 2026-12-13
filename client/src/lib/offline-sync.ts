import type { Inspection } from "./store";

export type NewDraft = Omit<Inspection, "id" | "createdAt"> & { id?: number | null };
export type Pending = {
  revision: string;
  record: Inspection;
  sendAnswers: boolean;
  patch: Partial<Inspection>;
};

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,"0")).join("");
}

export function stage(
  before: Inspection | undefined,
  changes: Partial<Inspection>,
  previous?: Pending,
): Pending {
  const revision = randomKey();
  // Negative integers are safe in hash routes and cannot collide with SQLite IDs.
  const id = before?.id ?? -(parseInt(revision.slice(0, 13), 16) || 1);
  const record = {
    createdAt: new Date().toISOString(),
    answers: [],
    ...before,
    ...changes,
    id,
    clientKey: before?.clientKey ?? (id < 0 ? revision : undefined),
  } as Inspection;
  const { answers, id: ignored, clientKey, createdAt, userId, templateId, ...fields } = changes;
  return {
    revision, record,
    sendAnswers: !!(answers || previous?.sendAnswers),
    patch: { ...previous?.patch, ...fields },
  };
}

export function withPending(records: Inspection[], outbox: Pending[]) {
  const dirty = new Set(outbox.map(p => p.record.id));
  const keys = new Set(outbox.map(p => p.record.clientKey).filter(Boolean));
  return [
    ...outbox.map(p => p.record),
    ...records.filter(r => !dirty.has(r.id) && (!r.clientKey || !keys.has(r.clientKey))),
  ];
}

type Send = (method: string, url: string, body: unknown) => Promise<Response>;

// Retry from any point. clientKey makes creation idempotent, answers are
// upserted by question, and final status is applied only after the last answer.
export async function upload(entry: Pending, send: Send): Promise<Inspection> {
  const { answers, id: original, ...fields } = entry.record;
  let id = original;
  const root = "/api/inspections";
  if (id < 0) {
    const response = await send("POST", root, { ...fields, status: "in_progress", completedAt: null });
    id = (await response.json()).id;
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("No inspection number returned.");
  }
  if (entry.sendAnswers && !fields.recordData && answers.length) {
    const values = answers.map(({ questionId, comments, answer, photos }) => ({ questionId, comments, answer, photos }));
    await send("POST", root + "/" + id + "/answers", { answers: values });
  }
  const patch = { ...entry.patch };
  if (entry.sendAnswers) {
    patch.status = fields.status;
    patch.completedAt = fields.completedAt ?? null;
  }
  const saved = Object.keys(patch).length
    ? await (await send("PATCH", root + "/" + id, patch)).json()
    : {};
  return { ...fields, ...saved, id, answers };
}
