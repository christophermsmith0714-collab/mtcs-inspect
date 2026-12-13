import { checklistReport, type ChecklistPdfData } from "./checklist-pdf";
import { reportDate } from "./mtcs-pdf";

export const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function reportEmail(data: ChecklistPdfData, message = "") {
  const { draft, included, findings, omitted } = checklistReport(data);
  const open = findings.filter(item => !item.resolution).length;
  const status = draft ? "Draft" : "Completed";
  const date = reportDate(data.date);
  const fileSite = data.facility.replace(/[^a-z0-9_-]+/gi, "_").slice(0, 80);
  const caption = draft ? "This draft includes the answers recorded so far." : "The completed inspection is attached.";
  const subject = `${status} inspection report — ${data.facility} · ${date}`.replace(/[\r\n]/g, " ");
  const filename = `InspectionReport_${fileSite}${data.templateType === "tank" ? "_Tank" : ""}_${data.date}${draft ? "_DRAFT" : ""}.pdf`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#eff4fa;font-family:Arial,sans-serif;color:#20355b">
    <div style="max-width:600px;margin:24px auto;background:#fff">
      <div style="padding:22px 28px;background:#1e2d5e;color:white;border-bottom:4px solid #548dd4">
        <div style="font-size:13px;letter-spacing:1px">MTCS INSPECT</div>
        <h1 style="font-size:21px;margin:8px 0 0">${status} inspection report</h1>
      </div>
      <div style="padding:24px 28px;line-height:1.5">
        <h2 style="font-size:20px;margin:0">${escapeHtml(data.facility)}</h2>
        <p style="margin-top:5px">${escapeHtml(data.templateName || "Inspection checklist")}<br>
          ${escapeHtml(date)} &middot; ${escapeHtml(data.inspector)}</p>
        <p style="padding:14px;background:#eef4fc;font-weight:bold">
          ${included.length} of ${data.questions.length} answered &nbsp; | &nbsp;
          ${findings.length} finding${findings.length === 1 ? "" : "s"} (${open} open) &nbsp; | &nbsp; ${omitted.length} omitted</p>
        ${message.trim() ? "<p>" + escapeHtml(message).replace(/\r?\n/g, "<br>") + "</p>" : ""}
        <p>${caption} ${findings.length ? "See the findings and corrective actions in the attached PDF." : ""}</p>
        <p style="font-size:13px;color:#53657c;border-top:1px solid #dce5ef;padding-top:15px">
          Midwest Training and Consulting Services &middot; <a href="https://midwest-training.com">midwest-training.com</a></p>
      </div>
    </div>
  </body></html>`;
  return { subject, filename, html };
}
