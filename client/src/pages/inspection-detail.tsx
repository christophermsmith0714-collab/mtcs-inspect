import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, CalendarDays, CheckCheck, Flag, Pencil } from "lucide-react";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useStore, type Inspection } from "@/lib/store";
import { summarizeChecklist } from "@/lib/checklist";
import { ChecklistProgress, ChecklistUnavailable, ReportActions, useInspectionQuestions } from "@/components/inspection-report";
import { FindingCloseout } from "@/components/finding-closeout";
import { useToast } from "@/hooks/use-toast";

function InspectionDate({ record }: { record: Inspection }) {
  const { saveInspection } = useStore();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(record.inspectionDate);
  const [busy, setBusy] = useState(false);
  if (!editing) return <button className="flex min-h-11 items-center gap-2 text-primary" aria-label={"Change date " + record.inspectionDate}
    onClick={() => { setDate(record.inspectionDate); setEditing(true); }}>
    <CalendarDays size={16} /> {new Date(record.inspectionDate + "T12:00:00").toLocaleDateString("en-US", { dateStyle: "medium" })}<Pencil size={14} />
  </button>;
  return <form className="flex flex-wrap gap-2" onSubmit={async e => {
    e.preventDefault();
    setBusy(true);
    try {
      if (date !== record.inspectionDate) {
        const { createdAt, ...values } = record;
        await saveInspection({ ...values, inspectionDate: date });
      }
      setEditing(false);
    } catch {
      toast({ title: "Date could not be saved", variant: "destructive" });
    } finally { setBusy(false); }
  }}>
    <input className="min-w-0 rounded-md border bg-card px-2 py-1 text-base" aria-label="Inspection date" autoFocus type="date" value={date} required onChange={e => setDate(e.target.value)} />
    <Button disabled={busy || !date}>Save</Button>
    <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
  </form>;
}

export default function InspectionDetailPage({ inspectionId }: { inspectionId: number }) {
  const [, navigate] = useLocation();
  const { getInspection, templates } = useStore();
  const inspection = getInspection(inspectionId);
  const template = templates.find(t => t.id === inspection?.templateId);
  const { data: questions, isLoading } = useInspectionQuestions(template?.id);
  const [findingsOnly, setFindingsOnly] = useState(false);
  const [photo, setPhoto] = useState<{ src: string; caption: string } | null>(null);
  if (!inspection || !template || !questions?.length) return <Layout>
    <ChecklistUnavailable loading={isLoading || !templates.length} />
  </Layout>;

  const summary = summarizeChecklist(questions, inspection.answers, template.type);
  const completed = inspection.status === "completed";
  const filtered = findingsOnly && summary.findings.length > 0;
  return <Layout>
    <div className="mx-auto max-w-5xl space-y-5 pb-8 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button className="flex min-h-11 items-center gap-2 text-sm font-medium text-primary" onClick={() => navigate("/dashboard")}><ArrowLeft size={16} /> My inspections</button>
        <span className={"rounded-md px-2 py-1 text-xs font-semibold " + (completed ? "status-completed" : "status-in_progress")}>
          {completed ? "Completed" : "Draft"}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{inspection.facilityName}</h1>
          {!!inspection.facilityAddress && <p className="text-sm text-muted-foreground">{inspection.facilityAddress}</p>}
        </div>
        <Button variant="outline" className="min-h-11 bg-card" onClick={() => navigate("/inspection/" + inspection.id + "/edit")}><Pencil /> {completed ? "Edit inspection" : "Resume"}</Button>
      </div>
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 md:p-5">
        <div>
          <h2 className="text-lg font-semibold">{inspection.inspectionName || template.name}</h2>
          {inspection.inspectionName && inspection.inspectionName !== template.name && <p className="text-sm text-muted-foreground">{template.name}</p>}
          <div className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
            <InspectionDate record={inspection} /><span>{inspection.inspectorName}</span>
          </div>
        </div>
        <ChecklistProgress summary={summary}/>
        {summary.missing.length > 0 && <p className="text-sm text-muted-foreground">
          {summary.missing.length} {completed ? "skipped" : "unanswered"}. Only questions answered Yes or No appear in the PDF.
        </p>}
        {inspection.generalComments && <p className="whitespace-pre-wrap border-t pt-3 text-sm">{inspection.generalComments}</p>}
        <ReportActions record={inspection} summary={summary} template={template} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{filtered ? "Inspection findings" : "Inspection checklist"}</h2>
        {!!summary.findings.length && <Button variant="outline" aria-pressed={filtered} className="min-h-11 bg-card" onClick={() => setFindingsOnly(!filtered)}>
          {filtered ? <><CheckCheck/> All items</> : <><Flag/> Findings only ({summary.findings.length})</>}
        </Button>}
      </div>
      {summary.sections.map(({ name, rows }, section) => {
        const visible = rows.filter(row => !filtered || row.finding);
        if (!visible.length) return null;
        return <section key={name} className="overflow-hidden rounded-xl border border-border bg-card [content-visibility:auto]"
          style={{ containIntrinsicBlockSize: `auto ${visible.length * 110 + 48}px` }}>
          <h3 className="bg-blue-50 px-4 py-3 font-semibold text-primary dark:bg-blue-950/40">
            {String(section + 1).padStart(2, "0")} &nbsp; {name}
          </h3>
          <div className="divide-y divide-border">
            {visible.map(({ question, response, number, finding }) => (
              <article key={question.id} className="space-y-2 p-4 md:p-5">
                <p className="flex gap-3 font-medium"><span className="mt-0.5 text-sm text-muted-foreground">{String(number).padStart(2, "0")}</span>{question.questionText}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-md bg-muted px-2 py-1 font-semibold">{response.answer.toUpperCase() || (completed ? "Skipped" : "Unanswered")}</span>
                  {finding && <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 font-medium text-amber-900"><Flag size={14}/> Finding</span>}
                </div>
                {response.comments && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{response.comments}</p>}
                {!!response.photos.length && <div className="flex flex-wrap gap-2">{response.photos.map((src, i) => {
                  const caption = "Item " + number + " · Photo " + (i + 1);
                  return <button key={i} onClick={() => setPhoto({ src, caption })}>
                    <img loading="lazy" decoding="async" className="h-20 w-20 rounded-lg object-cover" src={src} alt={caption}/>
                  </button>;
                })}</div>}
                {finding && <FindingCloseout inspectionId={inspection.id} questionId={question.id}/>}
              </article>
            ))}
          </div>
        </section>;
      })}
    </div>
    <Dialog open={!!photo} onOpenChange={open => { if (!open) setPhoto(null); }}>
      <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
        <DialogTitle>{photo?.caption}</DialogTitle>
        <DialogDescription>{inspection.facilityName}</DialogDescription>
        {photo && <img className="mx-auto max-h-[70dvh] object-contain" src={photo.src} alt={photo.caption}/>}
      </DialogContent>
    </Dialog>
  </Layout>;
}
