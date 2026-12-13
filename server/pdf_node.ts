import { generateTankPDF } from "./tank-pdf";
import { generateChecklistPDF, type ChecklistPdfData } from "./checklist-pdf";

export function generatePDF(data: ChecklistPdfData): Promise<Buffer> {
  if (data.templateType === "tank") return generateTankPDF(data);
  return generateChecklistPDF(data, { title: data.templateName || "Inspection Checklist" });
}
