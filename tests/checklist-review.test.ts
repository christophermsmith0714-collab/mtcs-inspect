import { describe, expect, it } from "vitest";
import { summarizeChecklist, blankAnswer } from "../client/src/lib/checklist";
import type { Question } from "../client/src/lib/data";

const questions: Question[] = [
  { id: 531, templateId: 2, section: "BMPs", order: 1, questionText: "Are controls intact?", recommendResponse: "" },
  { id: 74, templateId: 2, section: "BMPs", order: 2, questionText: "Have any BMPs been damaged and require repair?", recommendResponse: "" },
  { id: 24, templateId: 2, section: "Outfalls", order: 3, questionText: "Was the area visited?", recommendResponse: "", findingAnswer: "neutral" },
];

describe("inspection review", () => {
  it("keeps findings independent from Yes/No totals and ignores unrelated historical answers", () => {
    const result = summarizeChecklist(questions, [
      { ...blankAnswer(74), answer: "yes" },
      { ...blankAnswer(999), answer: "no" },
      { ...blankAnswer(24), answer: "no" },
      { ...blankAnswer(531), answer: "yes" },
    ], "stormwater");
    expect(result.answered).toBe(3);
    expect(result.findings.map(item => item.number)).toEqual([2]);
    expect(result.sections.map(s => s.answered)).toEqual([2, 1]);
    expect(result.canComplete).toBe(true);
  });
  it("only permits intentional omissions on non-tank checklists with at least one response", () => {
    const one = [{ ...blankAnswer(531), answer: "no" as const }];
    expect(summarizeChecklist(questions, [], "stormwater").canComplete).toBe(false);
    expect(summarizeChecklist(questions, one, "stormwater").canComplete).toBe(true);
    expect(summarizeChecklist(questions, one, "tank").canComplete).toBe(false);
  });
  it("identifies the exact question with a note or photo excluded from the PDF", () => {
    const result = summarizeChecklist(questions, [
      { ...blankAnswer(531), answer: "yes" },
      { ...blankAnswer(74), comments: "Check north gate" },
      { ...blankAnswer(24), answer: "n/a", photos: ["image"] },
    ], "stormwater");
    expect(result.omittedEvidence.map(item => item.number)).toEqual([2, 3]);
    expect(result.canComplete).toBe(false);
  });
});
