import { findingRule, isFinding, type FindingQuestion } from "@shared/findings";
import { tankChecklistComplete } from "@shared/tank";
import { MtcsReport, reportColors, reportDate } from "./mtcs-pdf";

export type FindingResolution = { questionId: number; closedBy: string; closedAt: string; note: string };

export interface ChecklistPdfData {
  inspectionName?: string;
  facility: string;
  address?: string;
  inspector: string;
  date: string;
  generalComments?: string;
  templateType?: string;
  templateName?: string;
  draft?: boolean;
  completedAt?: string;
  resolutions?: FindingResolution[];
  questions: (FindingQuestion & { id: number; section: string; recommendResponse?: string | null })[];
  answers: { questionId: number; answer: string; comments?: string; photos?: string[] }[];
}

// The document and outgoing message always describe the same set of answered items.
export function checklistReport(data: ChecklistPdfData) {
  const byId = new Map(data.answers.map(a => [a.questionId, a]));
  const resolved = new Map(data.resolutions?.map(row => [row.questionId, row]));
  const all = data.questions.map((question, index) => {
    const response = byId.get(question.id);
    const answer = response?.answer;
    const finding = isFinding(question, answer, data.templateType);
    return {
      question, response, number: index + 1,
      included: answer === "yes" || answer === "no",
      finding,
      recommendation: finding ? question.recommendResponse?.trim() : undefined,
      resolution: resolved.get(question.id),
      neutral: findingRule(question, data.templateType) === "neutral",
      notes: response?.comments?.trim(),
      photos: response?.photos ?? [],
    };
  });
  const included = all.filter(item => item.included);
  const omitted = all.filter(item => !item.included);
  const findings = included.filter(item => item.finding);
  const draft = (data.draft ?? (!data.completedAt || omitted.length > 0)) || included.length === 0 ||
    (data.templateType === "tank" && !tankChecklistComplete(data.questions, data.answers)) ||
    omitted.some(item => item.notes || item.photos.length);
  return { included, omitted, findings, draft };
}

type Item = ReturnType<typeof checklistReport>["included"][number];

function printItem(report: MtcsReport, item: Item) {
  const { question, number, response, finding, notes, photos, resolution, recommendation } = item;
  const title = `Item ${number}   /   ${response!.answer.toUpperCase()}    ${question.questionText}`;
  const caption = (i: number) => `Item ${number}   /   Photo ${i + 1} of ${photos.length}`;
  const textSpace = report.measure(title, report.width, true, 10, 2) + 20 +
    (notes ? report.measure(notes) + 24 : 0) + (recommendation ? report.measure(recommendation) + 24 : 0);
  const firstBlock = textSpace + (photos.length ? 198 : 0);
  report.ensure(firstBlock < 600 ? firstBlock : Math.min(145, textSpace));
  report.paragraph(title, true, reportColors.navy, 10);
  if (notes) report.field("Inspector's note", notes);
  if (recommendation) report.field("Recommended action", recommendation);
  else if (finding && !resolution) report.paragraph("Follow-up needed. Record the corrective action when closing this finding.", false, reportColors.muted);
  if (finding && resolution) report.field("Closed by " + resolution.closedBy + " on " + reportDate(resolution.closedAt.slice(0, 10)) + " (UTC)", resolution.note);
  for (let i = 0; i < photos.length; i++) {
    report.ensure(196);
    report.paragraph(caption(i), true, reportColors.muted, 8);
    try {
      const image = photos[i];
      const bytes = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
      report.doc.image(bytes, report.x, report.y, { fit: [report.width, 164] });
      report.y += 174;
    } catch {
      report.paragraph("Photo could not be rendered. Review the original inspection record.");
    }
  }
  report.rule();
  report.y += 10;
}

export async function generateChecklistPDF(data: ChecklistPdfData, options: { title: string; eyebrow?: string }): Promise<Buffer> {
  const { included, omitted, findings, draft } = checklistReport(data);
  const report = new MtcsReport(data.inspectionName || options.title, draft);
  const open = findings.filter(item => !item.resolution).length;
  report.header(options.title, options.eyebrow);
  if (data.inspectionName && data.inspectionName !== options.title) report.paragraph(data.inspectionName, true);
  report.paragraph(data.facility + (data.address ? " | " + data.address : ""));
  report.paragraph("Inspector: " + data.inspector + "     Inspection date: " + reportDate(data.date), false, reportColors.muted);
  report.paragraph(draft ? "DRAFT REPORT" : "COMPLETED INSPECTION", true, draft ? "#98460b" : reportColors.navy, 9);
  report.summary([
    { label: "Answered", value: included.length + " / " + data.questions.length },
    { label: "Findings", value: String(findings.length), caution: open > 0 },
    { label: "Open actions", value: String(open), caution: open > 0 },
    { label: "Items omitted", value: String(omitted.length) },
    { label: "Photos", value: String(included.reduce((n, item) => n + item.photos.length, 0)) },
  ]);
  if (omitted.length) report.paragraph("Only YES and NO responses are included. Other items and their attachments are omitted.", false, reportColors.muted, 8);
  if (findings.length) {
    report.ensure(105);
    report.paragraph("Findings and corrective actions", true, reportColors.navy, 14);
    for (const item of findings) printItem(report, item);
  }
  if (data.generalComments?.trim()) report.field("General comments", data.generalComments);
  const sections = [...new Set(data.questions.map(q => q.section))];
  for (const [index, section] of sections.entries()) {
    const rows = included.filter(item => item.question.section === section);
    if (!rows.length) continue;
    report.rows(section, index + 1, rows.map(item => ({
      text: item.question.questionText + (item.finding ? "  [Finding]" : "") + (item.photos.length ? "  [Photo attached]" : ""),
      answer: item.response?.answer, number: item.number, finding: item.finding, neutral: item.neutral,
    })));
  }
  const extras = included.filter(item => !item.finding && (item.notes || item.photos.length));
  if (extras.length) {
    report.ensure(110);
    report.paragraph("Supporting notes and photos", true, reportColors.navy, 14);
    for (const item of extras) printItem(report, item);
  }
  return report.finish();
}
