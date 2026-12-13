import { describe, it, expect } from "vitest";
import { accountKey } from "../client/src/lib/offline-db";
import { stage, upload, withPending, type NewDraft } from "../client/src/lib/offline-sync";

const note = { questionId: 101, answer: "yes" as const, comments: "North gate", photos: ["data:image/jpeg;base64,AA=="] };
const draft: NewDraft = {
  facilityName: "Offline site", inspectorName: "Sample inspector", inspectionDate: "2026-12-12",
  userId: 23, templateId: 4, facilityAddress: "", generalComments: "",
  status: "in_progress", answers: [note],
};

describe("offline inspection outbox", () => {
  it("partitions storage by account and role", () => {
    const user = { id: 23, role: "client", email: "Client@example.test" };
    expect(accountKey(user)).not.toEqual(accountKey({ ...user, id: 32 }));
    expect(accountKey(user)).not.toEqual(accountKey({ ...user, role: "admin" }));
    expect(accountKey(user)).toEqual(accountKey({ ...user, email: "client@example.test" }));
  });

  it("retains the local ID, latest edit and creation key through repeated offline saves", () => {
    const first = stage(undefined, { ...draft, id: undefined });
    const latest = stage(first.record, { facilityName: "Gate A" }, first);
    expect(first.record.id).toBeLessThan(0);
    expect(latest.record.id).toEqual(first.record.id);
    expect(latest.record.clientKey).toBe(first.record.clientKey);
    expect(latest.revision).not.toBe(first.revision);
    expect(latest.sendAnswers).toBe(true);
    expect(latest.record.answers).toEqual([note]);
    expect(latest.patch).not.toHaveProperty("answers");
    const serverCopy = { ...first.record, id: 5 };
    expect(withPending([serverCopy], [latest])).toEqual([latest.record]);
  });

  it("retries with the same key and sends tank answers before marking complete", async () => {
    const record = stage(undefined, { ...draft, id: undefined, status: "completed" });
    const calls: Array<{url:string; body:any}> = [];
    const send = async (_method: string, url: string, body: unknown) => {
      calls.push({url, body});
      if (calls.length === 1) throw new TypeError("Connection dropped after creation");
      return Response.json({ id: 42 });
    };
    await expect(upload(record, send)).rejects.toThrow("Connection dropped");
    const result = await upload(record, send);
    expect(calls[0].body.clientKey).toBeTruthy();
    expect(calls[1].body.clientKey).toBe(calls[0].body.clientKey);
    expect(calls[1].body.status).toBe("in_progress");
    expect(calls[2]).toEqual({ url: "/api/inspections/42/answers", body: { answers: [note] } });
    expect(calls[3].body.status).toBe("completed");
    expect(result.id).toBe(42);
    expect(result.answers).toEqual([note]);
  });

  it("never overwrites an existing record's answers on a date-only edit", async () => {
    const entry = stage({ ...draft, id: 42, createdAt: "2026-12-12" }, { inspectionDate: "2026-12-13" });
    const calls: unknown[] = [];
    await upload(entry, async (method, url, body) => {
      calls.push({method, url, body});
      return Response.json({ id: 42 });
    });
    expect(calls).toEqual([{method: "PATCH", url: "/api/inspections/42", body: { inspectionDate: "2026-12-13" }}]);
  });

  it("does not mark a record complete when photo upload fails", async () => {
    const entry = stage(undefined, { ...draft, id: undefined, status: "completed" });
    const calls: string[] = [];
    await expect(upload(entry, async (method, url) => {
      calls.push(method);
      if (url.endsWith("/answers")) throw new Error("Too many photos");
      return Response.json({id: 19});
    })).rejects.toThrow("Too many photos");
    expect(calls).toEqual(["POST", "POST"]);
  });
});
