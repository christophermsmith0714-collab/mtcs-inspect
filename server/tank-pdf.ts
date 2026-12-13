import { generateChecklistPDF, type ChecklistPdfData } from "./checklist-pdf";

export type TankPdfData = ChecklistPdfData;

export function generateTankPDF(data: TankPdfData): Promise<Buffer> {
  return generateChecklistPDF({ ...data, templateType: "tank" }, {
    title: "Tank Inspection Checklist",
    eyebrow: "MTCS  /  INTEGRITY REPORT COMPANION",
  });
}
