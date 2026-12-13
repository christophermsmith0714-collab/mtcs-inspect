import type { Express } from "express";
import { z } from "zod/v4";
import { requireAuth } from "./middleware";
import { storage, db } from "./storage";
import { isFinding } from "@shared/findings";
import { isRecordType, visibleInspectionTemplates } from "@shared/operational-records";
import { siteKey } from "@shared/work";

const schedule = z
  .object({
    userId: z.number().int().positive(),
    templateId: z.number().int().positive(),
    facility: z.string().trim().min(1).max(200),
    firstDue: z.iso.date().refine((s) => s >= "1900-01-01" && s < "9999-01-01"),
    startsOn: z.iso.date().optional(),
    months: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(12)]),
  })
  .refine((s) => !s.startsOn || s.startsOn <= s.firstDue);
const closeout = z.object({ note: z.string().trim().min(1).max(1000).nullable() });

export function registerWorkRoutes(app: Express) {
  const sql = db.$client;
  sql.exec(`
    CREATE TABLE IF NOT EXISTS work_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, userId INTEGER NOT NULL REFERENCES users(id),
      templateId INTEGER NOT NULL REFERENCES inspection_templates(id) ON DELETE CASCADE,
      facility TEXT NOT NULL, normalized TEXT NOT NULL, firstDue TEXT NOT NULL, startsOn TEXT, months INTEGER NOT NULL,
      UNIQUE(userId, templateId, normalized, firstDue));
    CREATE TABLE IF NOT EXISTS finding_resolutions (
      inspectionId INTEGER NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
      questionId INTEGER NOT NULL REFERENCES inspection_questions(id) ON DELETE CASCADE,
      closedAt TEXT NOT NULL, note TEXT NOT NULL, closedBy TEXT NOT NULL,
      PRIMARY KEY (inspectionId, questionId));
    CREATE TRIGGER IF NOT EXISTS reopen_changed_finding AFTER UPDATE ON inspection_answers
      WHEN OLD.answer IS NOT NEW.answer OR OLD.comments IS NOT NEW.comments OR OLD.photo_urls IS NOT NEW.photo_urls
      BEGIN DELETE FROM finding_resolutions WHERE inspectionId=OLD.inspection_id AND questionId=OLD.question_id; END;
    CREATE TRIGGER IF NOT EXISTS remove_old_finding AFTER DELETE ON inspection_answers
      BEGIN DELETE FROM finding_resolutions WHERE inspectionId=OLD.inspection_id AND questionId=OLD.question_id; END;
  `);
  app.get("/api/work", requireAuth, (req, res) => {
    const owner = req.authUserRole === "admin" ? null : req.authUserId!;
    const schedules = sql
      .prepare(
        "SELECT id,userId,templateId,facility,firstDue,startsOn,months FROM work_schedules WHERE (? IS NULL OR userId=?) ORDER BY firstDue",
      )
      .all(owner, owner);
    const resolutions = sql
      .prepare(
        "SELECT f.* FROM finding_resolutions f JOIN inspections i ON i.id=f.inspectionId WHERE (? IS NULL OR i.user_id=?)",
      )
      .all(owner, owner);
    res.json({ schedules, resolutions });
  });
  app.post("/api/work/schedules", requireAuth, (req, res) => {
    const parsed = schedule.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Check the date, facility and checklist." });
    const { userId, templateId, facility, firstDue, months } = parsed.data;
    if (req.authUserRole !== "admin" && userId !== req.authUserId) return res.sendStatus(403);
    const user = storage.getUser(userId);
    const template = storage.getTemplate(templateId);
    if (!user || !template || (isRecordType(template.type) && template.type !== "american_concrete_quarterly"))
      return res.sendStatus(400);
    const available = visibleInspectionTemplates([template], {
      role: user.role,
      assignedTemplates: JSON.parse(user.assignedTemplates || "[]").map(Number),
    });
    if (!available.length) return res.status(400).json({ error: "Assign this checklist to the client first." });
    const result = sql
      .prepare(
        "INSERT OR IGNORE INTO work_schedules(userId,templateId,facility,normalized,firstDue,startsOn,months) VALUES(?,?,?,?,?,?,?)",
      )
      .run(userId, templateId, facility, siteKey(facility), firstDue, parsed.data.startsOn ?? null, months);
    if (!result.changes) return res.status(409).json({ error: "This due date is already scheduled." });
    return res.status(201).json({ ...parsed.data, id: result.lastInsertRowid });
  });
  app.delete("/api/work/schedules/:id", requireAuth, (req, res) => {
    const owner = req.authUserRole === "admin" ? null : req.authUserId!;
    const result = sql
      .prepare("DELETE FROM work_schedules WHERE id=? AND (? IS NULL OR userId=?)")
      .run(Number(req.params.id), owner, owner);
    res.sendStatus(result.changes ? 204 : 404);
  });
  app.put("/api/work/findings/:inspection/:question", requireAuth, (req, res) => {
    const visit = storage.getInspection(Number(req.params.inspection));
    if (!visit || (req.authUserRole !== "admin" && visit.userId !== req.authUserId)) return res.sendStatus(404);
    const id = Number(req.params.question);
    const question = storage.getQuestionsByTemplate(visit.templateId).find((q) => q.id === id);
    const answer = storage.getAnswersByInspection(visit.id).find((a) => a.questionId === id);
    if (!isFinding(question, answer?.answer, storage.getTemplate(visit.templateId)?.type))
      return res.sendStatus(409);
    const result = closeout.safeParse(req.body);
    if (!result.success) return res.sendStatus(400);
    if (result.data.note === null) {
      sql.prepare("DELETE FROM finding_resolutions WHERE inspectionId=? AND questionId=?").run(visit.id, id);
    } else {
      sql
        .prepare(
          "INSERT OR REPLACE INTO finding_resolutions(inspectionId,questionId,note,closedAt,closedBy) VALUES(?,?,?,?,?)",
        )
        .run(visit.id, id, result.data.note, new Date().toISOString(), storage.getUser(req.authUserId!)!.name);
    }
    res.sendStatus(204);
  });
}
