import { beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer } from "node:http";
import request from "supertest";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { findingRule, isFinding } from "../shared/findings";
import { checklistReport } from "../server/checklist-pdf";
import { reportEmail } from "../server/report-email";

const send = vi.hoisted(() => vi.fn());
vi.mock("resend", () => ({ Resend: class { emails = { send }; } }));

let storage: typeof import("../server/storage").storage;
let app: express.Express, auth: string, other: string, admin: string;
let monthly: number, spcc: number;
const fields = { facility: "North Yard", date: "2026-12-12", inspector: "Taylor", templateName: "Monthly" };

beforeAll(async () => {
  process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), "mtcs-reports-")), "test.db");
  process.env.RESEND_API_KEY = "re_unit_test";
  process.env.ADMIN_INITIAL_PASSWORD = "";
  ({storage} = await import("../server/storage"));
  expect(storage.getAllUsers()).toHaveLength(0);
  async function createToken(name: string, role: "admin" | "client") {
    const user = await storage.createUser({ name, email: name+"@example.test", password: "example-only", role });
    return "Bearer " + storage.createToken(user.id, user.role).token;
  }
  auth = await createToken("owner", "client");
  other = await createToken("other", "client");
  admin = await createToken("admin", "admin");
  monthly = storage.getTemplates().find(t => t.type === "stormwater")!.id;
  spcc = storage.getTemplates().find(t => t.type === "spcc")!.id;
  app = express();
  app.use(express.json({limit: "50mb"}));
  app.use((await import("../server/middleware")).extractAuth);
  (app as any).__loginLimiter = (_req: unknown, _res: unknown, next: () => void) => next();
  const { registerRoutes } = await import("../server/routes");
  await registerRoutes(createServer(app), app);
}, 45000);

describe("Shared finding rules and reporting", () => {
  it("downloads only assigned question sets together at launch and preserves the template list API", async () => {
    const url = "/api/templates?includeQuestions=true";
    await request(app).get(url).expect(401);
    const owner = storage.getAllUsers().find(u => u.name === "owner")!;
    await storage.updateUser(owner.id, { assignedTemplates: JSON.stringify([monthly]) });
    const list = await request(app).get("/api/templates").set("Authorization", auth).expect(200);
    expect(Array.isArray(list.body)).toBe(true);
    const client = await request(app).get(url).set("Authorization", auth).expect(200);
    expect(client.body.templates).toEqual(list.body);
    expect(client.body.questions).toEqual([{ id: monthly, rows: storage.getQuestionsByTemplate(monthly) }]);
    const unassigned = await request(app).get(url).set("Authorization", other).expect(200);
    expect(unassigned.body.questions).toEqual([]);
    const all = await request(app).get(url).set("Authorization", admin).expect(200);
    expect(all.body.questions.map((q: { id: number }) => q.id)).toEqual(expect.arrayContaining([monthly, spcc]));
    expect(all.body.questions.some((q: { id: number }) => q.id === storage.getTemplates().find(t => t.type === "transfer_checklist")!.id)).toBe(false);
  });

  it("recognizes reverse-worded stock prompts, blanks, overrides and information-only items", () => {
    const sw = storage.getQuestionsByTemplate(monthly);
    const oil = storage.getQuestionsByTemplate(spcc);
    expect(sw.filter(q => isFinding(q, "yes", "stormwater")).map(q => q.order)).toEqual([3,11]);
    expect(oil.filter(q => isFinding(q, "yes", "spcc")).map(q => q.order)).toEqual([13]);
    expect(isFinding(sw[2], "no", "stormwater")).toBe(false);
    expect(findingRule({...sw[2], findingAnswer: "no"}, "stormwater")).toBe("no");
    expect(isFinding({...sw[2], findingAnswer: "neutral"}, "yes")).toBe(false);
    for (const answer of ["n/a", "", null]) expect(isFinding(sw[0], answer)).toBe(false);
  });

  it("uses each item's recommendation even after reordering or when database IDs coincide", () => {
    const q = { ...storage.getQuestionsByTemplate(spcc)[1], id: 2 };
    const findings = checklistReport({ ...fields, templateType:"spcc", questions:[q], answers:[{questionId:2, answer:"no"}] }).findings;
    expect(findings[0].recommendation).toBe(q.recommendResponse);
    expect(findings[0].recommendation).not.toMatch(/training/i);
    const changed = { ...q, questionText: "Damage observed?", recommendResponse: "Example action", findingAnswer: "yes" };
    expect(checklistReport({ ...fields, questions: [changed], answers: [{questionId:2, answer:"yes"}] }).findings[0].recommendation).toBe("Example action");
  });

  it("saves per-question rules and validates them before replacing anything", async () => {
    const template = storage.createTemplate({name:"Test", type:"custom"});
    const url = "/api/templates/"+template.id+"/questions";
    const created = await request(app).post(url).set("Authorization", admin)
      .send({ section:"Site", questionText:"Damage observed?", findingAnswer:"yes" }).expect(201);
    expect(created.body.findingAnswer).toBe("yes");
    await request(app).patch("/api/questions/"+created.body.id).set("Authorization", admin).send({findingAnswer:"neutral"}).expect(200);
    await request(app).post(url+"/bulk").set("Authorization", admin).send({replace:true,questions:[{findingAnswer:"invalid"}]}).expect(400);
    expect(storage.getQuestionsByTemplate(template.id)[0].findingAnswer).toBe("neutral");
  });

  it("labels drafts consistently and escapes user text in email, even on a resolved provider error", async () => {
    const questions = storage.getQuestionsByTemplate(monthly);
    const payload = { ...fields, templateType:"stormwater", questions, answers:[{ questionId:questions[2].id, answer:"yes" }], draft:true, emailMessage:"<example>", sendToEmail:"user@example.test" };
    const email = reportEmail(payload, payload.emailMessage);
    expect(email.subject).toContain("Draft");
    expect(email.filename).toContain("_DRAFT");
    expect(email.html).toContain("1 finding");
    expect(email.html).toContain("&lt;example&gt;");
    expect(reportEmail({ ...payload, templateType:"tank", draft:true }).subject).toContain("Draft");
    send.mockResolvedValueOnce({data:null,error:{message:"Provider declined"}});
    const response = await request(app).post("/api/generate-pdf").set("Authorization", auth).send(payload).expect(200);
    expect(response.body.emailSent).toBe(false);
    expect(response.body.emailError).toBe("Provider declined");
    expect(send).toHaveBeenCalledOnce();
    expect(Buffer.from(response.body.pdf,"base64").subarray(0,5).toString()).toBe("%PDF-");
  });

  it("keeps partial tank reports final and excludes skipped questions from the PDF and email counts", () => {
    const questions = storage.getQuestionsByTemplate(storage.getTemplates().find(t => t.type === "tank")!.id);
    const payload = { ...fields, templateType: "tank", questions, completedAt: "2026-12-12T14:00:00Z",
      answers: [{ questionId: questions[1].id, answer: "yes" }, { questionId: questions[3].id, answer: "", comments: "Saved only" }] };
    const report = checklistReport(payload);
    expect(report.draft).toBe(false);
    expect(report.included.map(q => q.number)).toEqual([2]);
    expect(report.findings).toEqual([]);
    expect(report.omitted).toHaveLength(questions.length - 1);
    const email = reportEmail({ ...payload, draft: false });
    expect(email.subject).toContain("Completed");
    expect(email.filename).not.toContain("_DRAFT");
    expect(email.html).toContain("1 of 32 answered");
    expect(checklistReport({ ...payload, draft: true }).draft).toBe(true);
    expect(checklistReport({ ...payload, answers: [], draft: false }).draft).toBe(true);
  });

  it("replays offline saves per account, retains closeouts on identical retries, and exports without status changes", async () => {
    const item = {templateId:monthly, clientKey:"device-key", inspectorName:"Taylor", facilityName:fields.facility, inspectionDate:fields.date};
    const create = (who: string) => request(app).post("/api/inspections").set("Authorization",who).send(item);
    const first = await create(auth).expect(201);
    const id = first.body.id;
    expect((await create(auth)).body.id).toBe(id);
    expect((await create(other)).body.id).not.toBe(id);
    expect(storage.getInspection(id)?.clientKey).toBe(item.clientKey);
    const url = "/api/inspections/"+id;
    const questions = storage.getQuestionsByTemplate(monthly);
    const questionId = questions[2].id;
    const answers = [{ questionId, answer:"yes", comments:"North gate", photos:[] }];
    const save = () => request(app).post(url+"/answers").set("Authorization",auth).send({answers});
    const finish = () => request(app).patch(url).set("Authorization",auth).send({status:"completed"});
    await finish().expect(400);
    const posted = await save().expect(200);
    expect(posted.body[0]).not.toHaveProperty("photoUrls");
    await finish().expect(200);
    const date = storage.getInspection(id)?.completedAt;
    await request(app).put("/api/work/findings/"+id+"/"+questionId).set("Authorization",auth).send({note:"Corrected"}).expect(204);
    await save().expect(200);
    const work = await request(app).get("/api/work").set("Authorization",auth).expect(200);
    expect(work.body.resolutions[0].note).toBe("Corrected");
    const payload = {...fields, templateType:"stormwater", inspectionId:id, questions, answers, draft:false};
    await request(app).post("/api/generate-pdf").set("Authorization",other).send(payload).expect(404);
    await request(app).post("/api/generate-pdf").set("Authorization",auth).send(payload).expect(200);
    expect(storage.getInspection(id)?.completedAt).toBe(date);
    expect(storage.getInspection(id)?.status).toBe("completed");
    answers.push({questionId: questions[1].id, answer:"", comments:"Photo notes", photos:[]});
    await save().expect(200);
    expect(storage.getInspection(id)?.status).toBe("in_progress");
    await finish().expect(200);
    expect(storage.getAnswersByInspection(id).find(a => a.questionId === questions[1].id)?.comments).toBe("Photo notes");
  });
});
