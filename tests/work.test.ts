import { beforeAll, describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { nextDue, type Schedule } from "../shared/work";

const schedule: Schedule = {
  id: 1,
  userId: 2,
  facility: "North Yard",
  templateId: 2,
  months: 1,
  firstDue: "2026-01-31",
};
const visit = {
  userId: 2,
  templateId: 2,
  status: "completed",
  facilityName: " NORTH   YARD ",
  inspectionDate: "2026-01-20",
};
describe("Inspection deadlines", () => {
  it("does not count drafts, other sites, other accounts or future visits", () => {
    const mismatches = [
      { status: "in_progress" },
      { userId: 1 },
      { templateId: 3 },
      { facilityName: "Other" },
      { inspectionDate: "2026-02-01" },
      { inspectionDate: "2025-12-31" },
    ];
    expect(
      nextDue(
        schedule,
        mismatches.map((v) => ({ ...visit, ...v })),
        "2026-01-31",
      ),
    ).toBe("2026-01-31");
  });
  it("counts a single period per visit and preserves the calendar day after February", () => {
    expect(nextDue(schedule, [visit, visit], "2026-02-02")).toBe("2026-02-28");
    expect(nextDue(schedule, [{ ...visit, inspectionDate: "2026-03-05" }, visit], "2026-03-09")).toBe(
      "2026-03-31",
    );
    expect(nextDue({ ...schedule, months: 3 }, [visit], "2026-03-09")).toBe("2026-04-30");
    expect(nextDue({ ...schedule, months: 0 }, [visit], "2026-02-02")).toBe(schedule.firstDue);
    expect(nextDue({ ...schedule, months: 0, startsOn: "2026-01-15" }, [visit], "2026-02-02")).toBeNull();
    expect(
      nextDue({ ...schedule, months: 0 }, [{ ...visit, inspectionDate: schedule.firstDue }], "2026-02-02"),
    ).toBeNull();
  });
});

describe("Client dashboard data", () => {
  const app = express();
  let ownerId: number, owner: string, other: string, admin: string, templateId: number, findPath: string;
  let storage: typeof import("../server/storage").storage;
  let answer: { id: number; questionId: number; inspectionId: number };
  beforeAll(async () => {
    process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), "work-test-")), "work.db");
    delete process.env.ADMIN_INITIAL_PASSWORD;
    ({ storage } = await import("../server/storage"));
    const { registerWorkRoutes } = await import("../server/work-routes");
    const { extractAuth } = await import("../server/middleware");
    app.use(express.json());
    app.use(extractAuth);
    registerWorkRoutes(app);
    const template = storage.getTemplates().find((t) => t.type === "stormwater")!;
    templateId = template.id;
    for (const name of ["owner", "other", "admin"]) {
      const role = name === "admin" ? "admin" : "client";
      const user = await storage.createUser({
        name,
        email: name + "@example.test",
        password: "local-test",
        role,
        assignedTemplates: JSON.stringify([templateId]),
      });
      const key = "Bearer " + storage.createToken(user.id, role).token;
      if (name === "owner") {
        ownerId = user.id;
        owner = key;
      } else if (name === "other") other = key;
      else admin = key;
    }
    const row = storage.createInspection({
      ...visit,
      userId: ownerId,
      templateId,
      status: "in_progress",
      inspectorName: "Demo",
      createdAt: new Date().toISOString(),
    });
    const questionId = storage.getQuestionsByTemplate(templateId)[2].id;
    answer = storage.upsertAnswer({
      questionId,
      inspectionId: row.id,
      answer: "yes",
      comments: "Damaged",
      photoUrls: "[]",
    });
    findPath = "/api/work/findings/" + row.id + "/" + questionId;
  }, 45000);
  it("limits scheduling by account and respects admin assignment", async () => {
    const data = { ...schedule, userId: ownerId, templateId };
    const url = "/api/work/schedules";
    await request(app).get("/api/work").expect(401);
    await request(app).post(url).set("Authorization", other).send(data).expect(403);
    await request(app)
      .post(url)
      .set("Authorization", owner)
      .send({ ...data, firstDue: "2026-02-31" })
      .expect(400);
    const r = await request(app).post(url).set("Authorization", admin).send(data).expect(201);
    await request(app).post(url).set("Authorization", owner).send(data).expect(409);
    expect((await request(app).get("/api/work").set("Authorization", other)).body.schedules).toHaveLength(0);
    expect((await request(app).get("/api/work").set("Authorization", owner)).body.schedules).toHaveLength(1);
    await request(app)
      .delete(url + "/" + r.body.id)
      .set("Authorization", other)
      .expect(404);
    await request(app)
      .delete(url + "/" + r.body.id)
      .set("Authorization", owner)
      .expect(204);
  });
  it("requires closeout evidence and reopens findings after answer edits", async () => {
    const close = { note: "Repair confirmed" };
    await request(app).put(findPath).set("Authorization", other).send(close).expect(404);
    await request(app).put(findPath).set("Authorization", owner).send({ note: " " }).expect(400);
    await request(app).put(findPath).set("Authorization", owner).send(close).expect(204);
    const list = async (key: string) =>
      (await request(app).get("/api/work").set("Authorization", key)).body.resolutions;
    expect(await list(other)).toHaveLength(0);
    expect(await list(admin)).toHaveLength(1);
    expect((await list(owner))[0].note).toBe(close.note);
    storage.upsertAnswer({
      questionId: answer.questionId,
      inspectionId: answer.inspectionId,
      answer: "yes",
      comments: "New damage",
      photoUrls: "[]",
    });
    expect(await list(owner)).toHaveLength(0);
  });
});
