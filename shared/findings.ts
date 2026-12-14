export const findingAnswers = ["yes", "no", "neutral"] as const;
export type FindingAnswer = typeof findingAnswers[number];
export type FindingQuestion = { questionText: string; findingAnswer?: string | null };

// Unconfigured legacy prompts are matched by wording, never database ID or array position.
// Other wording keeps the original NO rule until the checklist administrator sets a rule.
const stockYesFindings = new Map([
  ["Have any BMPs been damaged and require repair?", "stormwater"],
  ["Is there any evidence of pollutants (oil sheen, discoloration, foam, odor) at outfalls?", "stormwater"],
  ["Do containers have localized dry/dead vegetation? 40 CFR 112.8(c)", "spcc"],
]);

export function findingRule(question?: FindingQuestion | null, templateType?: string): FindingAnswer {
  if (!question) return "neutral";
  const override = question.findingAnswer;
  if (override === "yes" || override === "no" || override === "neutral") return override;
  const source = stockYesFindings.get(question.questionText.trim());
  return source && (!templateType || source === templateType) ? "yes" : "no";
}

// A skipped item never counts as a response or a finding.
export function isChecklistAnswer(answer?: string | null) {
  return answer === "yes" || answer === "no";
}

export function isFinding(question?: FindingQuestion | null, answer?: string | null, templateType?: string) {
  return isChecklistAnswer(answer) && answer === findingRule(question, templateType);
}
