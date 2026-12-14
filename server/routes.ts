import "dotenv/config";
import type { Express } from "express";
import { type Server } from "http";
import express from "express";
import { Resend } from "resend";
import { z } from "zod/v4";
import { db, storage } from "./storage";
import { findingAnswers, isChecklistAnswer } from "@shared/findings";
import { insertInspectionSchema, type InspectionAnswer } from "@shared/schema";
import { isRecordType, recordFacilityName, operationalRecordSchema, recordCompletionErrors, visibleInspectionTemplates } from "@shared/operational-records";
import { generateOperationalPDF } from "./operational-pdf";
import { requireAuth, requireAdmin } from "./middleware";
import { generatePDF } from "./pdf_node";
import type { FindingResolution } from "./checklist-pdf";
import { escapeHtml, reportEmail } from "./report-email";
import { generateStormwaterPDF } from "./stormwater-pdf";
import { registerWorkRoutes } from "./work-routes";
import fs from "fs";
import path from "path";

// ── Resend from env — never hardcoded ────────────────────────────────────────
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : undefined;
const findingAnswerSchema = z.enum(findingAnswers).nullish();

function presentAnswer({ photoUrls, ...rest }: InspectionAnswer) {
  try {
    const photos = JSON.parse(photoUrls || "[]");
    return { ...rest, photos: Array.isArray(photos) ? photos : [] };
  } catch {
    return { ...rest, photos: [] };
  }
}

// ── Health check (used by Railway) ───────────────────────────────────────────
export function registerHealthCheck(app: Express) {
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });


  // ── Database backup download (admin only) ──────────────────────────────────
  app.get("/api/admin/backup", requireAuth, requireAdmin, (_req, res) => {
    const dbPath = process.env.DB_PATH || "/data/spcc.db";
    if (!fs.existsSync(dbPath)) {
      return res.status(404).json({ error: "Database file not found" });
    }
    const filename = `mtcs-backup-${new Date().toISOString().split("T")[0]}.db`;
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/octet-stream");
    const stat = fs.statSync(dbPath);
    res.setHeader("Content-Length", stat.size);
    fs.createReadStream(dbPath).pipe(res);
  });
}

// Re-export to satisfy import in index.ts
export {};

// ── Helper: normalize assignedTemplates from DB → number[] ──────────────────
function parseTemplates(raw: string | number[] | null | undefined): number[] {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : (raw ?? []);
    return parsed.map((id: any) => Number(id)).filter((id: number) => !isNaN(id));
  } catch { return []; }
}

// ── Helper: safe user object (no password) ───────────────────────────────────
function safeUser(user: any) {
  const { password, ...rest } = user;
  return { ...rest, assignedTemplates: parseTemplates(rest.assignedTemplates) };
}

// ── Email format validation ──────────────────────────────────────────────────
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  registerWorkRoutes(app);
  const loginLimiter = (app as any).__loginLimiter;

  // ═══════════════════════════════════════════════════════════════════════════
  // AUTH — public routes (no requireAuth)
  // ═══════════════════════════════════════════════════════════════════════════

  // POST /api/auth/login — returns Bearer token (stored client-side in React state)
  app.post("/api/auth/login", loginLimiter, async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password required" });
    if (!emailRegex.test(email)) return res.status(400).json({ error: "Invalid email format" });

    const user = storage.getUserByEmail(email);
    if (!user) return res.status(401).json({ error: "Invalid email or password" });

    const passwordMatch = await storage.verifyPassword(password, user.password);
    if (!passwordMatch) return res.status(401).json({ error: "Invalid email or password" });

    if (user.role !== "admin" && user.subscriptionStatus === "inactive") {
      return res.status(403).json({ error: "Account is inactive. Contact Midwest Training and Consulting Services." });
    }

    // Create token in DB — client stores it in React state, sends as Bearer header
    const tokenRecord = storage.createToken(user.id, user.role);

    // Clean up any expired tokens periodically
    try { storage.cleanExpiredTokens(); } catch {}

    return res.json({ user: safeUser(user), token: tokenRecord.token });
  });

  // POST /api/auth/logout — revoke the token
  app.post("/api/auth/logout", (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      try { storage.deleteToken(token); } catch {}
    }
    res.json({ success: true });
  });

  // GET /api/auth/me — returns logged-in user's own record
  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = storage.getUser(req.authUserId!);
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(safeUser(user));
  });

  // POST /api/auth/change-password — any logged-in user can change their own password
  app.post("/api/auth/change-password", requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: "Invalid request" });
    }
    const user = storage.getUser(req.authUserId!);
    if (!user) return res.status(404).json({ error: "User not found" });
    const valid = await storage.verifyPassword(currentPassword, user.password);
    if (!valid) return res.status(401).json({ error: "Current password is incorrect" });
    await storage.updateUser(user.id, { password: newPassword });
    return res.json({ success: true });
  });

  // NOTE: /api/auth/register endpoint REMOVED — only admin can create clients

  // ═══════════════════════════════════════════════════════════════════════════
  // USERS — admin only
  // ═══════════════════════════════════════════════════════════════════════════

  app.get("/api/users", requireAuth, requireAdmin, (_req, res) => {
    const all = storage.getAllUsers().map(safeUser);
    res.json(all);
  });

  app.patch("/api/users/:id", requireAuth, requireAdmin, async (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid user ID" });

    const { name, email, company, subscriptionStatus, assignedTemplates } = req.body;
    const updates: any = {};
    if (name !== undefined) updates.name = String(name).substring(0, 150);
    if (email !== undefined) {
      if (!emailRegex.test(email)) return res.status(400).json({ error: "Invalid email format" });
      updates.email = email;
    }
    if (company !== undefined) updates.company = String(company).substring(0, 200);
    if (subscriptionStatus !== undefined && ["active", "inactive"].includes(subscriptionStatus)) {
      updates.subscriptionStatus = subscriptionStatus;
    }
    if (assignedTemplates !== undefined) {
      updates.assignedTemplates = JSON.stringify(assignedTemplates);
    }

    const user = await storage.updateUser(id, updates);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(safeUser(user));
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // CLIENTS — admin only
  // ═══════════════════════════════════════════════════════════════════════════

  app.post("/api/clients", requireAuth, requireAdmin, async (req, res) => {
    const { name, email, password, company, assignedTemplates } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: "Name, email, and password are required" });
    }
    if (!emailRegex.test(email)) return res.status(400).json({ error: "Invalid email format" });
    if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });

    const existing = storage.getUserByEmail(email);
    if (existing) return res.status(409).json({ error: "Email already in use" });

    const user = await storage.createUser({
      name: String(name).substring(0, 150),
      email,
      password,
      company: company ? String(company).substring(0, 200) : "",
      role: "client",
      subscriptionStatus: "active",
      subscriptionStartDate: new Date().toISOString(),
      assignedTemplates: JSON.stringify(assignedTemplates || []),
    });

    // Welcome email
    let welcomeEmailSent = false;
    try {
      if (!resend) throw new Error("Email is not configured");
      const receipt = await resend.emails.send({
        from: "Midwest Training and Consulting Services <onboarding@resend.dev>",
        to: ["chris@midwest-training.com"],
        replyTo: email,
        subject: `Welcome to MTCS Inspections — Account Created for ${name}`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
            <div style="background:#15803d;padding:24px 32px;border-radius:8px 8px 0 0;">
              <h1 style="color:white;margin:0;font-size:20px;">Midwest Training and Consulting Services</h1>
              <p style="color:#bbf7d0;margin:4px 0 0;">Client Portal Access</p>
            </div>
            <div style="padding:24px 32px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 8px 8px;">
              <p style="color:#374151;">Hi ${escapeHtml(user.name)},</p>
              <p style="color:#374151;">Your account has been set up for the Midwest Training and Consulting Services inspection portal.</p>
              <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#f9fafb;border-radius:6px;">
                <tr><td style="padding:10px 16px;color:#6b7280;width:100px;">Login URL</td><td style="padding:10px 16px;color:#111827;font-weight:600;"><a href="https://mtcs-inspect-production-0ed1.up.railway.app" style="color:#15803d;">Click here to open the app</a></td></tr>
                <tr><td style="padding:10px 16px;color:#6b7280;">Email</td><td style="padding:10px 16px;color:#111827;font-weight:600;">${escapeHtml(user.email)}</td></tr>
                ${user.company ? `<tr><td style="padding:10px 16px;color:#6b7280;">Company</td><td style="padding:10px 16px;color:#111827;font-weight:600;">${escapeHtml(user.company)}</td></tr>` : ""}
              </table>
              <p style="color:#374151;"><strong>Your login credentials were provided separately by your MTCS contact.</strong> Please do not share your password with anyone.</p>
              <p style="color:#374151;">You can add the app to your home screen on your iPad or phone for easy access.</p>
              <p style="color:#374151;">If you have any questions, reply to this email or contact us at <a href="mailto:info@midwest-training.com" style="color:#15803d;">info@midwest-training.com</a>.</p>
              <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />
              <p style="color:#6b7280;font-size:13px;">Sent by Midwest Training and Consulting Services · <a href="https://midwest-training.com" style="color:#15803d;">midwest-training.com</a></p>
            </div>
          </div>
        `,
      });
      welcomeEmailSent = !receipt.error && Boolean(receipt.data?.id);
    } catch (err) {
      console.error("Welcome email failed:", err);
    }

    res.status(201).json({ user: safeUser(user), welcomeEmailSent });
  });

  app.patch("/api/clients/:id", requireAuth, requireAdmin, async (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid client ID" });

    const { name, email, password, company, assignedTemplates, subscriptionStatus } = req.body;
    const updates: any = {};
    if (name !== undefined) updates.name = String(name).substring(0, 150);
    if (email !== undefined) {
      if (!emailRegex.test(email)) return res.status(400).json({ error: "Invalid email format" });
      updates.email = email;
    }
    if (password !== undefined) {
      if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
      updates.password = password;
    }
    if (company !== undefined) updates.company = String(company).substring(0, 200);
    if (assignedTemplates !== undefined) updates.assignedTemplates = JSON.stringify(assignedTemplates);
    if (subscriptionStatus !== undefined && ["active", "inactive"].includes(subscriptionStatus)) {
      updates.subscriptionStatus = subscriptionStatus;
    }

    const user = await storage.updateUser(id, updates);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(safeUser(user));
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // TEMPLATES — authenticated users (read-only)
  // ═══════════════════════════════════════════════════════════════════════════

  app.get("/api/templates", requireAuth, (req, res) => {
    const templates = storage.getTemplates();
    if (req.query.includeQuestions !== "true") return res.json(templates);

    // One authenticated download prepares the assigned checklists for offline use.
    const user = storage.getUser(req.authUserId!);
    if (!user) return res.status(404).json({ error: "User not found" });
    const assigned = visibleInspectionTemplates(templates, safeUser(user));
    const questions = assigned.filter(t => !isRecordType(t.type))
      .map(t => ({ id: t.id, rows: storage.getQuestionsByTemplate(t.id) }));
    res.json({ templates, questions });
  });

  app.get("/api/templates/:id/questions", requireAuth, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid template ID" });
    res.json(storage.getQuestionsByTemplate(id));
  });

  // POST /api/templates — admin creates a new checklist
  app.post("/api/templates", requireAuth, requireAdmin, (req, res) => {
    const { name, type, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Name is required" });
    const tmpl = storage.createTemplate({
      name: String(name).trim().substring(0, 200),
      type: String(type || "custom").substring(0, 50),
      description: description ? String(description).trim().substring(0, 500) : "",
    });
    res.status(201).json(tmpl);
  });

  // PATCH /api/templates/:id — admin updates template
  app.patch("/api/templates/:id", requireAuth, requireAdmin, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid template ID" });
    const { name, type, description } = req.body;
    const updates: any = {};
    if (name !== undefined) updates.name = String(name).trim().substring(0, 200);
    if (type !== undefined) updates.type = String(type).substring(0, 50);
    if (description !== undefined) updates.description = String(description).trim().substring(0, 500);
    const tmpl = storage.updateTemplate(id, updates);
    if (!tmpl) return res.status(404).json({ error: "Template not found" });
    res.json(tmpl);
  });

  // DELETE /api/templates/:id — admin deletes template and all its questions
  app.delete("/api/templates/:id", requireAuth, requireAdmin, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid template ID" });
    storage.deleteQuestionsByTemplate(id);
    storage.deleteTemplate(id);
    res.json({ success: true });
  });

  // POST /api/templates/:id/questions — admin adds a question
  app.post("/api/templates/:id/questions", requireAuth, requireAdmin, (req, res) => {
    const templateId = parseInt(String(req.params.id), 10);
    if (isNaN(templateId)) return res.status(400).json({ error: "Invalid template ID" });
    const { section, questionText, recommendResponse, order } = req.body;
    const finding = findingAnswerSchema.safeParse(req.body.findingAnswer);
    if (!finding.success) return res.status(400).json({ error: "Invalid finding rule" });
    if (!section?.trim() || !questionText?.trim()) {
      return res.status(400).json({ error: "Section and question text are required" });
    }
    const existing = storage.getQuestionsByTemplate(templateId);
    const nextOrder = order !== undefined ? Number(order) : (existing.length > 0 ? Math.max(...existing.map((q: any) => q.order)) + 1 : 1);
    const q = storage.createQuestion({
      templateId,
      section: String(section).trim().substring(0, 200),
      questionText: String(questionText).trim().substring(0, 1000),
      recommendResponse: recommendResponse ? String(recommendResponse).trim().substring(0, 2000) : "",
      findingAnswer: finding.data,
      order: nextOrder,
      required: true,
    });
    res.status(201).json(q);
  });

  // POST /api/templates/:id/questions/bulk — import many questions at once (Excel import)
  app.post("/api/templates/:id/questions/bulk", requireAuth, requireAdmin, (req, res) => {
    const templateId = parseInt(String(req.params.id), 10);
    if (isNaN(templateId)) return res.status(400).json({ error: "Invalid template ID" });
    const { questions, replace } = req.body as { questions: any[]; replace?: boolean };
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: "questions array is required" });
    }
    if (questions.some(row => !row || !findingAnswerSchema.safeParse(row.findingAnswer).success)) {
      return res.status(400).json({ error: "Invalid finding rule" });
    }
    // Optionally wipe existing questions first
    if (replace) {
      const existing = storage.getQuestionsByTemplate(templateId);
      for (const q of existing) storage.deleteQuestion(q.id);
    }
    const existing = storage.getQuestionsByTemplate(templateId);
    let nextOrder = existing.length > 0 ? Math.max(...existing.map((q: any) => q.order)) + 1 : 1;
    const created: any[] = [];
    for (const row of questions) {
      const section = String(row.section || "").trim().substring(0, 200);
      const questionText = String(row.questionText || "").trim().substring(0, 1000);
      const recommendResponse = String(row.recommendResponse || "").trim().substring(0, 2000);
      if (!section || !questionText) continue; // skip empty rows
      created.push(storage.createQuestion({
        templateId,
        section,
        questionText,
        recommendResponse,
        findingAnswer: row.findingAnswer,
        order: nextOrder++,
        required: true,
      }));
    }
    res.status(201).json({ imported: created.length, questions: created });
  });

  // PATCH /api/questions/:id — admin edits a question
  app.patch("/api/questions/:id", requireAuth, requireAdmin, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid question ID" });
    const { section, questionText, recommendResponse, order } = req.body;
    const updates: any = {};
    const finding = findingAnswerSchema.safeParse(req.body.findingAnswer);
    if (!finding.success) return res.status(400).json({ error: "Invalid finding rule" });
    if (finding.data !== undefined) updates.findingAnswer = finding.data;
    if (section !== undefined) updates.section = String(section).trim().substring(0, 200);
    if (questionText !== undefined) updates.questionText = String(questionText).trim().substring(0, 1000);
    if (recommendResponse !== undefined) updates.recommendResponse = String(recommendResponse).trim().substring(0, 2000);
    if (order !== undefined) updates.order = Number(order);
    const q = storage.updateQuestion(id, updates);
    if (!q) return res.status(404).json({ error: "Question not found" });
    res.json(q);
  });

  // DELETE /api/questions/:id — admin removes a question
  app.delete("/api/questions/:id", requireAuth, requireAdmin, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid question ID" });
    storage.deleteQuestion(id);
    res.json({ success: true });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // INSPECTIONS — authenticated, ownership enforced
  // ═══════════════════════════════════════════════════════════════════════════

  app.get("/api/inspections", requireAuth, (req, res) => {
    const includeAnswers = req.query.includeAnswers === "true";
    const raw = req.authUserRole === "admin"
      ? storage.getAllInspections()
      : storage.getInspections(req.authUserId!);

    if (!includeAnswers) return res.json(raw);

    // Decode photos once and avoid returning a duplicate JSON string for every image.
    const withAnswers = raw.map(insp => {
      const rawAnswers = storage.getAnswersByInspection(insp.id);
      const answers = rawAnswers.map(presentAnswer);
      return { ...insp, answers };
    });
    return res.json(withAnswers);
  });

  app.get("/api/inspections/:id", requireAuth, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid inspection ID" });
    const inspection = storage.getInspection(id);
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    res.json(inspection);
  });

  app.post("/api/inspections", requireAuth, (req, res) => {
    try {
      const body = { ...req.body, createdAt: req.body.createdAt || new Date().toISOString() };
      if (req.authUserRole !== "admin") {
        body.userId = req.authUserId;
      }
      const template = storage.getTemplate(body.templateId);
      if (!template) return res.status(400).json({ error: "Unknown inspection template" });
      const structured = isRecordType(template.type);
      if (structured) { body.facilityName = recordFacilityName(template.type as Parameters<typeof recordFacilityName>[0]); body.facilityAddress = ""; }
      const data = (structured ? insertInspectionSchema.extend({ facilityName: z.string().max(200) }) : insertInspectionSchema).parse(body);
      if (data.clientKey) {
        // If the response was lost, retrying the offline create must not duplicate the inspection.
        const existing = storage.getByClientKey(data.userId, data.clientKey);
        if (existing && existing.templateId !== data.templateId) return res.status(409).json({ error: "This draft belongs to another template" });
        if (existing) return res.json(existing);
      }
      if (structured) {
        const parsed = operationalRecordSchema.safeParse(data.recordData);
        if (!parsed.success || parsed.data.kind !== template.type) return res.status(400).json({ error: "Invalid record data" });
        if (data.status === "completed" && recordCompletionErrors(parsed.data).length) return res.status(400).json({ error: "Fill in the required fields and checks before completing this record" });
        data.completedAt = data.status === "completed" ? new Date().toISOString() : null;
      }
      if (!structured) {
        data.status = "in_progress";
        data.completedAt = null;
      }
      res.status(201).json(storage.createInspection(data));
    } catch (e: any) {
      const isDev = process.env.NODE_ENV !== "production";
      res.status(400).json({ error: isDev ? e.message : "Invalid inspection data" });
    }
  });

  app.patch("/api/inspections/:id", requireAuth, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid inspection ID" });
    const inspection = storage.getInspection(id);
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const updates = { ...req.body };
    // Identity fields are fixed when an inspection is created.
    for (const key of ["id", "userId", "templateId", "clientKey", "createdAt"]) delete updates[key];
    const recordType = storage.getTemplate(inspection.templateId)?.type;
    if (isRecordType(recordType)) {
      const parsed = operationalRecordSchema.safeParse(updates.recordData ?? inspection.recordData);
      if (!parsed.success || parsed.data.kind !== recordType) return res.status(400).json({ error: "Invalid record data" });
      const result = insertInspectionSchema.extend({ facilityName: z.string().max(200) }).safeParse({
        ...inspection, ...updates, id: inspection.id, userId: inspection.userId, templateId: inspection.templateId,
        facilityName: recordFacilityName(recordType), facilityAddress: "", recordData: parsed.data,
        status: updates.status ?? (updates.recordData && JSON.stringify(parsed.data) !== JSON.stringify(inspection.recordData) ? "in_progress" : inspection.status),
      });
      if (!result.success) return res.status(400).json({ error: "Invalid record details" });
      if (result.data.status === "completed" && recordCompletionErrors(parsed.data).length) return res.status(400).json({ error: "Fill in the required fields and checks before completing this record" });
      result.data.completedAt = result.data.status === "completed" ? (inspection.completedAt || new Date().toISOString()) : null;
      return res.json(storage.updateInspection(id, result.data));
    }
    if (updates.status === "completed") {
      const questions = storage.getQuestionsByTemplate(inspection.templateId);
      const answers = storage.getAnswersByInspection(id);
      const ids = new Set(questions.map(q => q.id));
      if (!answers.some(a => ids.has(a.questionId) && isChecklistAnswer(a.answer))) {
        return res.status(400).json({ error: "Answer at least one item before completing the inspection" });
      }
      updates.completedAt = inspection.completedAt || updates.completedAt || new Date().toISOString();
    } else if (updates.status === "in_progress") {
      updates.completedAt = null;
    }
    const valid = insertInspectionSchema.safeParse({ ...inspection, ...updates });
    if (!valid.success) return res.status(400).json({ error: "Invalid inspection details" });
    const updated = storage.updateInspection(id, valid.data);
    res.json(updated);
  });

  app.get("/api/inspections/:id/record-pdf", requireAuth, async (req, res) => {
    const inspection = storage.getInspection(Number(req.params.id));
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) return res.status(403).json({ error: "Forbidden" });
    const parsed = operationalRecordSchema.safeParse(inspection.recordData);
    if (!parsed.success) return res.status(400).json({ error: "This inspection does not contain a structured record" });
    try {
      const pdf = await generateOperationalPDF({ ...inspection, recordData: parsed.data });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${parsed.data.kind}_${inspection.inspectionDate}.pdf"`);
      res.send(pdf);
    } catch (error) {
      console.error("Record PDF generation failed", error);
      res.status(500).json({ error: "Could not generate the record PDF" });
    }
  });

  app.delete("/api/inspections/:id", requireAuth, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid inspection ID" });
    const inspection = storage.getInspection(id);
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    storage.deleteAnswersByInspection(id);
    storage.deleteInspection(id);
    res.json({ success: true });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ANSWERS — authenticated, ownership enforced
  // ═══════════════════════════════════════════════════════════════════════════

  app.get("/api/inspections/:id/answers", requireAuth, (req, res) => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) return res.status(400).json({ error: "Invalid inspection ID" });
    const inspection = storage.getInspection(id);
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const raw = storage.getAnswersByInspection(id);
    const mapped = raw.map(presentAnswer);
    res.json(mapped);
  });

  app.post("/api/inspections/:id/answers",
    requireAuth,
    express.json({ limit: "50mb" }),
    (req, res) => {
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) return res.status(400).json({ error: "Invalid inspection ID" });
      const inspection = storage.getInspection(id);
      if (!inspection) return res.status(404).json({ error: "Not found" });
      if (req.authUserRole !== "admin" && inspection.userId !== req.authUserId) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const answers = req.body.answers;
      if (!Array.isArray(answers) || answers.length > 200) {
        return res.status(400).json({ error: "Invalid answers payload" });
      }
      for (const a of answers) {
        if (!a || !Number.isInteger(a.questionId) || !["yes", "no", "n/a", ""].includes(a.answer ?? "")) {
          return res.status(400).json({ error: "Invalid question or response" });
        }
        if (Array.isArray(a.photos) && a.photos.length > 10) {
          return res.status(400).json({ error: "Maximum 10 photos per question" });
        }
      }

      try {
        const previous = new Map(storage.getAnswersByInspection(id).map(a => [a.questionId, a]));
        const validQuestions = new Set(storage.getQuestionsByTemplate(inspection.templateId).map(q => q.id));
        if (answers.some(a => !validQuestions.has(a.questionId))) {
          return res.status(409).json({ error: "This checklist has changed. Review the saved draft before syncing." });
        }
        const results = db.transaction(() => {
          let changed = false;
          const rows = answers.map(a => {
            const photoUrls = JSON.stringify(a.photos ?? (typeof a.photoUrls === "string" ? JSON.parse(a.photoUrls) : a.photoUrls) ?? []);
            const before = previous.get(a.questionId);
            if (before && (before.answer ?? "") === (a.answer ?? "") && (before.comments ?? "") === (a.comments ?? "") &&
                (before.photoUrls ?? "[]") === photoUrls) return before;
            if (before || a.answer || a.comments || photoUrls !== "[]") changed = true;
            return storage.upsertAnswer({ inspectionId: id, questionId: a.questionId, answer: a.answer ?? "", comments: a.comments ?? "", photoUrls });
          });
          if (changed && inspection.status === "completed") {
            storage.updateInspection(id, { status: "in_progress", completedAt: null });
          }
          return rows;
        });
        res.json(results.map(presentAnswer));
      } catch (e: any) {
        const isDev = process.env.NODE_ENV !== "production";
        res.status(400).json({ error: isDev ? e.message : "Failed to save answers" });
      }
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PDF GENERATION + EMAIL — authenticated, validated
  // ═══════════════════════════════════════════════════════════════════════════

  const pdfSchema = z.object({
    inspectionId: z.number().int().positive().optional(),
    draft: z.boolean().optional(),
    inspectionName: z.string().max(300).optional(),
    facility: z.string().min(1).max(200),
    address: z.string().max(500).optional(),
    inspector: z.string().min(1).max(100),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    generalComments: z.string().max(5000).optional(),
    templateName: z.string().max(200),
    templateType: z.string().max(50),
    sendToEmail: z.string().max(254).optional(),
    emailCc: z.string().max(1000).optional(),
    emailMessage: z.string().max(2000).optional(),
    clientName: z.string().max(150).optional(),
    clientEmail: z.string().email().max(254).optional(),
    completedAt: z.string().optional(),
    mtcsContact: z.string().optional(),
    questions: z.array(z.object({
      id: z.number(),
      questionText: z.string().max(1000),
      section: z.string().max(200),
      recommendResponse: z.string().max(2000).nullish(),
      findingAnswer: findingAnswerSchema,
    })).max(200),
    answers: z.array(z.object({
      questionId: z.number(),
      answer: z.string().max(10),
      comments: z.string().max(2000).optional(),
      photos: z.array(z.string().max(200000)).max(10).optional(), // ~150KB per photo after resize
    })).max(200),
  });

  app.post("/api/generate-pdf",
    requireAuth,
    express.json({ limit: "50mb" }),
    async (req, res) => {
      req.setTimeout(120000); // 2 min timeout for large reports with many photos
      res.setTimeout(120000);
      const validation = pdfSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({ error: "Invalid PDF request data" });
      }
      const safeData = validation.data;

      try {
        let resolutions: FindingResolution[] = [];
        if (safeData.inspectionId) {
          const visit = storage.getInspection(safeData.inspectionId);
          if (!visit || (req.authUserRole !== "admin" && visit.userId !== req.authUserId)) {
            return res.status(404).json({ error: "Inspection unavailable" });
          }
          if (visit.status !== "completed") safeData.draft = true;
          resolutions = db.$client.prepare("SELECT questionId, note, closedBy, closedAt FROM finding_resolutions WHERE inspectionId = ?")
            .all(visit.id) as FindingResolution[];
        }
        const report = { ...safeData, resolutions };
        const pdfBuffer = await generatePDF(report);
        const base64 = pdfBuffer.toString("base64");
        const sendTo = safeData.sendToEmail?.trim();
        let emailSent = false;
        let emailError = "";
        if (sendTo) try {
          if (!resend) throw new Error("Email is not configured. Download the report or contact MTCS.");
          const cc = safeData.emailCc?.split(",").map(e => e.trim()).filter(Boolean);
          if (![sendTo, ...(cc ?? [])].every(address => z.string().email().safeParse(address).success)) {
            throw new Error("Check the recipient and CC addresses.");
          }
          const { subject, html, filename } = reportEmail(report, safeData.emailMessage);
          const receipt = await resend.emails.send({
            from: "Midwest Training and Consulting Services <reports@midwest-training.com>",
            to: [sendTo], cc: cc?.length ? cc : undefined,
            replyTo: "reports@midwest-training.com",
            subject, html,
            attachments: [{ filename, content: base64 }],
          });
          if (receipt.error || !receipt.data?.id) throw new Error(receipt.error?.message || "Message not accepted.");
          emailSent = true;
        } catch (err: any) {
          console.error("Report email failed:", err?.message || err);
          emailError = err?.message || "Email delivery failed";
        }

        res.json({ pdf: base64, emailSent, emailError: emailError || null });
      } catch (err: any) {
        console.error("PDF generation error:", err);
        res.status(500).json({ error: "PDF generation failed: " + err.message });
      }
    }
  );

  // ── Stormwater Comprehensive Site Compliance Evaluation PDF ──────────────
  app.post("/api/stormwater-pdf", requireAuth, async (req, res) => {
    try {
      const pdfBuffer = await generateStormwaterPDF(req.body);
      const base64 = pdfBuffer.toString("base64");
      res.json({ pdf: base64 });
    } catch (err: any) {
      console.error("Stormwater PDF error:", err);
      res.status(500).json({ error: "PDF generation failed: " + err.message });
    }
  });

  return httpServer;
}
