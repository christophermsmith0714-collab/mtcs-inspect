import { isFinding } from "@shared/findings";
import { tankChecklistComplete } from "@shared/tank";
import type { Answer, Question } from "./data";

export const blankAnswer = (questionId: number): Answer => ({ questionId, answer: "", comments: "", photos: [] });

/** One interpretation of each response for the editor, review, and saved report. */
export function summarizeChecklist(questions: Question[], answers: Answer[], type: string) {
  const byId = new Map(answers.map(a => [a.questionId, a]));
  const items = questions.map((question, index) => {
    const saved = byId.get(question.id);
    const response: Answer = {
      questionId: question.id, answer: saved?.answer ?? "",
      comments: saved?.comments ?? "", photos: saved?.photos ?? [],
    };
    return {
      question, response, number: index + 1,
      included: response.answer === "yes" || response.answer === "no",
      finding: isFinding(question, response.answer, type),
    };
  });
  const missing = items.filter(item => !item.included);
  const findings = items.filter(item => item.finding);
  const omittedEvidence = missing.filter(({ response }) => response.comments.trim() || response.photos.length);
  const sections = [...new Set(questions.map(q => q.section))].map(name => {
    const rows = items.filter(item => item.question.section === name);
    return { name, rows, answered: rows.filter(item => item.included).length };
  });
  const answered = items.length - missing.length;
  const canComplete = answered > 0 && omittedEvidence.length === 0 &&
    (type !== "tank" || tankChecklistComplete(questions, answers));
  return { items, answered, sections, missing, findings, omittedEvidence, canComplete };
}

export type ChecklistSummary = ReturnType<typeof summarizeChecklist>;
export type ChecklistItem = ChecklistSummary["items"][number];

export async function compressPhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot process image on this device.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Respect the report endpoint's encoded-image limit even for detailed photos.
    for (const quality of [0.78, 0.6, 0.45, 0.3]) {
      const encoded = canvas.toDataURL("image/jpeg", quality);
      if (encoded.length <= 200000 && encoded.startsWith("data:image/jpeg")) return encoded;
    }
    throw new Error("Image too large to include in a report.");
  } finally { URL.revokeObjectURL(url); }
}
