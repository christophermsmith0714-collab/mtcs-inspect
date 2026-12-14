import { QuarterlyChecks } from "@/components/quarterly-checks";
import { quarterlyGuidance } from "@shared/quarterly-stormwater";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { format } from "date-fns";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { ChecklistHeading, checklistAnswerClass } from "@/components/checklist-style";
import { useStore, type Inspection } from "@/lib/store";
import { useDeferredRows } from "@/hooks/use-deferred-rows";
import { useChecklistDraft } from "@/hooks/use-checklist-draft";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  blankRecord, blankRow, dispositionColumns, recordCompletionErrors, recordSections,
  recordTemplates, recordCategory, recordFacilityName, quarterlySummary, transferChecks, transferColumns, ullageGuidance,
  type OperationalRecord, type RecordField, type RecordType,
} from "@shared/operational-records";

function Field({ field, value, onChange, disabled, prefix }: {
  field: RecordField; value: string; onChange: (value: string) => void; disabled: boolean; prefix: string;
}) {
  const id = `${prefix}-${field.key}`;
  return <div className={field.type === "textarea" ? "sm:col-span-2" : ""}>
    <label id={`${id}-label`} htmlFor={id} className="text-sm font-medium">{field.label}{field.required && " *"}</label>
    {field.type === "yesno" ? <div role="group" aria-labelledby={`${id}-label`} className="flex gap-2 mt-2">
      {(["yes", "no"] as const).map(answer => <Button key={answer} type="button" variant="outline" disabled={disabled}
        aria-pressed={value === answer} className={"min-h-12 flex-1 " + (value === answer ? checklistAnswerClass(answer, true) : "")}
        onClick={() => onChange(value === answer ? "" : answer)}>{answer.toUpperCase()}</Button>)}
    </div> : field.type === "textarea" ? <Textarea id={id} value={value} maxLength={2000} rows={2} disabled={disabled}
      onChange={event => onChange(event.target.value)} className="mt-1" /> :
      <Input id={id} type={field.type || "text"} value={value} disabled={disabled} maxLength={field.type === "number" ? 30 : 2000}
        min={field.type === "number" && !field.signed ? 0 : undefined} step={field.type === "number" ? "any" : undefined}
        onChange={event => onChange(event.target.value)} className="mt-1" />}
  </div>;
}

export default function OperationalRecordPage({ templateId, inspectionId, kind, readOnly = false }: {
  templateId: number; inspectionId: number | null; kind: RecordType; readOnly?: boolean;
}) {

  const { currentUser, getInspection, isPending, offline, syncNow, resolveInspectionId } = useStore();
  // A refresh of a newly started form should reopen its saved draft. Attach only
  // the ID to this history entry so starting another record gets a clean form.
  const restored = !inspectionId && history.state?.draftOwner === currentUser?.id
    ? getInspection(history.state.draftId) : undefined;
  const existing = inspectionId ? getInspection(inspectionId)
    : restored?.templateId === templateId && restored.recordData?.kind === kind ? restored : undefined;
  const title = recordTemplates.find(template => template.type === kind)!.name;
  const [initial] = useState<Inspection>(() => existing || {
    id: 0, templateId, userId: currentUser!.id, facilityName: recordFacilityName(kind), facilityAddress: "",
    inspectorName: currentUser?.name || "", inspectionDate: format(new Date(), "yyyy-MM-dd"), inspectionName: "",
    status: "in_progress", generalComments: "", answers: [], recordData: blankRecord(kind), createdAt: "",
  });
  const draft = useChecklistDraft(initial);
  const snapshot = readOnly && existing ? existing : draft.record;
  const record = snapshot.recordData!;
  const { inspectionName: name, inspectorName: inspector, inspectionDate: date, status } = snapshot;
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const disabled = readOnly || busy;
  const quarterly = kind === "american_concrete_quarterly";
  const [allSections, revealSections] = useDeferredRows(quarterly);
  const summary = quarterlySummary(record);
  const answered = record.checks.filter(check => check.answer).length;
  const recordId = draft.persistedId.current;
  const pending = !!recordId && isPending(recordId);
  useEffect(() => {
    if (inspectionId || !recordId || history.state?.draftId === recordId) return;
    history.replaceState({ ...history.state, draftOwner: currentUser?.id, draftId: recordId }, "");
  }, [currentUser?.id, inspectionId, recordId]);
  const setRecord = (transform: (previous: OperationalRecord) => OperationalRecord) =>
    draft.update({ recordData: transform(record) }, true);
  const updateField = (key: string, value: string) => setRecord(previous => ({ ...previous, fields: { ...previous.fields, [key]: value } }));
  const setName = (value: string) => draft.update({ inspectionName: value }, true);
  const setInspector = (value: string) => draft.update({ inspectorName: value }, true);
  const setDate = (value: string) => draft.update({ inspectionDate: value }, true);
  const jump = (id: string) => {
    const scroll = () => document.getElementById(id)?.scrollIntoView({ block: "start" });
    if (allSections) return scroll();
    revealSections();
    requestAnimationFrame(scroll);
  };

  async function action(mode: "save" | "complete" | "pdf" | "back") {
    if (busy) return;
    setBusy(true);
    try {
      if (mode === "back") {
        if (!readOnly) await draft.flush();
        navigate("/dashboard");
        return;
      }
      if (mode === "complete") {
        const missing = [!inspector.trim() ? "Completed by" : "", !date ? "Date" : "", ...recordCompletionErrors(record)].filter(Boolean);
        setErrors(missing);
        if (missing.length) {
          requestAnimationFrame(() => jump("record-errors"));
          return;
        }
        const saved = await draft.finish();
        toast({ title: "Record completed", description: offline ? "Saved on this device. It will sync when online." : undefined });
        navigate("/inspection/" + resolveInspectionId(saved.id), { replace: true });
        return;
      }

      // A PDF only reads the saved record. Never downgrade an unchanged, completed
      // record or silently create one merely because its download button was used.
      if (mode === "save" && !recordId && draft.state === "saved") draft.update({ recordData: record });
      if (!readOnly) await draft.flush();
      const localId = draft.persistedId.current;
      if (!localId) throw new Error("Save the draft first.");
      if (mode === "save") {
        setErrors([]);
        toast({ title: "Draft saved", description: isPending(localId) ? "Saved on this device. Sync pending." : undefined });
        if (!inspectionId) navigate("/inspection/" + resolveInspectionId(localId) + "/edit", { replace: true });
        return;
      }
      if (isPending(localId)) await syncNow();
      const id = resolveInspectionId(localId);
      if (id < 1 || isPending(id)) throw new Error("Reconnect and finish syncing before downloading.");
      const response = await apiRequest("GET", "/api/inspections/" + id + "/record-pdf");
      if (!response.ok) throw new Error("Could not generate the PDF.");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = (status === "completed" ? "" : "DRAFT_") + kind + "_" + date + ".pdf";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast({ title: "PDF downloaded" });
    } catch (error) {
      toast({ title: "Unable to finish", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally { setBusy(false); }
  }
  const section = (index: number) => {
    const item = recordSections[kind][index];
    return <Card key={item.title}><CardContent className="p-4">
      <h2 className="text-base font-semibold mb-3">{item.title}</h2>
      <>{item.description && <p className="text-sm text-muted-foreground mb-4">{item.description}</p>}</>
      <div className="grid sm:grid-cols-2 gap-4">{item.fields.map(field => <Field key={field.key} field={field} prefix={kind}
        value={record.fields[field.key] || ""} disabled={disabled} onChange={value => updateField(field.key, value)} />)}</div>
    </CardContent></Card>;
  };

  const rowEditor = (columns: RecordField[], label: string) => <Card><CardContent className="p-4 space-y-4">
    <h2 className="font-semibold">{label}</h2>
    {record.rows.length === 0 && <p className="text-sm text-muted-foreground">No entries recorded.</p>}
    {record.rows.map((row, index) => <fieldset key={index} className="border border-border rounded-lg p-4">
      <legend className="px-2 text-sm font-semibold">Entry {index + 1}</legend>
      <div className="grid sm:grid-cols-2 gap-4">{columns.map(field => <Field key={field.key} field={field} prefix={`row-${index}`}
        disabled={disabled} value={row[field.key] || ""} onChange={value => setRecord(previous => ({ ...previous,
          rows: previous.rows.map((entry, i) => i === index ? { ...entry, [field.key]: value } : entry),
        }))} />)}</div>
      {!readOnly && <Button variant="ghost" className="mt-3" disabled={busy} aria-label={`Remove entry ${index + 1}`}
        onClick={() => setRecord(previous => ({ ...previous, rows: previous.rows.filter((_, i) => i !== index) }))}>Remove entry</Button>}
    </fieldset>)}
    {!readOnly && <Button variant="outline" disabled={busy || record.rows.length >= 100}
      onClick={() => setRecord(previous => ({ ...previous, rows: [...previous.rows, blankRow(columns)] }))}>Add entry</Button>}
  </CardContent></Card>;


  return <Layout>
    <div className="mx-auto max-w-4xl space-y-4 pb-40">
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span className="text-muted-foreground">{recordCategory(kind)}</span>
        {!readOnly && <span role="status" className="text-muted-foreground">
          {draft.state === "failed" ? "Not saved" : draft.state === "pending" ? "Saving…" :
            pending ? "Saved on device" : recordId ? "Saved" : "Automatically saves as you work"}
        </span>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <span className={"rounded-md px-2 py-1 text-xs font-semibold " + (status === "completed" ? "status-completed" : "status-in_progress")}>
          {status === "completed" ? "Completed" : "Draft"}
        </span>
      </div>
      {!readOnly && status === "completed" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        Changing a response or detail will reopen this record as a draft.
      </p>}
      {draft.state === "failed" && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
        Could not save. Check the inspector, date, quantities and device storage. Retry with Save draft.
      </p>}
      {!readOnly && <p className="text-sm text-muted-foreground">{quarterly
        ? "Use N/A or skip inapplicable questions. Complete required fields and describe each deficiency and corrective action. Leave closeout dates blank for open work."
        : "Complete the fields marked *."}</p>}
      {quarterly && <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <strong>{answered} of {record.checks.length} answered</strong>
          <span>{summary.openNumbers.length} open · {summary.count - summary.openNumbers.length} closed</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="h-full bg-primary" style={{ width: (answered / record.checks.length) * 100 + "%" }}/>
        </div>
        {!!summary.openNumbers.length && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-1 font-medium">Open findings</span>
          {summary.openNumbers.map(number => <button key={number} className="min-h-11 rounded-lg bg-amber-100 px-3 font-semibold text-amber-900"
            onClick={() => jump("quarterly-check-" + number)}>Check {number}</button>)}
        </div>}
        {answered < record.checks.length && <button className="min-h-11 text-sm font-semibold text-primary"
          onClick={() => jump("quarterly-check-" + (record.checks.findIndex(c => !c.answer) + 1))}>Go to first unanswered</button>}
      </section>}
      {errors.length > 0 && <div role="alert" id="record-errors" className="scroll-mt-24 border border-red-300 rounded-lg p-4 text-sm">
        <p className="font-semibold">Complete the following fields</p><ul className="list-disc pl-5">{errors.map(error => <li key={error}>{error}</li>)}</ul>
      </div>}
      <Card><CardContent className="p-4">
        <ChecklistHeading number={1}>Record details</ChecklistHeading>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2"><label htmlFor="record-name" className="text-sm font-medium">Record name</label>
            <Input id="record-name" value={name || ""} placeholder={title} maxLength={300} disabled={disabled} onChange={event => setName(event.target.value)} className="mt-1" /></div>
          <div><label htmlFor="record-inspector" className="text-sm font-medium">{kind === "controlled_drainage" ? "Completed by" : "Inspector"} *</label>
            <Input id="record-inspector" value={inspector} maxLength={100} disabled={disabled} onChange={event => setInspector(event.target.value)} className="mt-1" /></div>
          <div><label htmlFor="record-date" className="text-sm font-medium">{kind === "controlled_drainage" ? "Discharge date" : "Date"} *</label>
            <Input id="record-date" type="date" value={date} disabled={disabled} onChange={event => setDate(event.target.value)} className="mt-1" /></div>
        </div>
      </CardContent></Card>
      {quarterly && <>
        <p className="rounded-lg bg-blue-50 dark:bg-blue-950/30 p-4 text-sm leading-relaxed">{quarterlyGuidance}</p>
        <QuarterlyChecks allSections={allSections} checks={record.checks} disabled={disabled} onChange={draft.changeCheck} />
        <Card><CardContent className="p-4 space-y-2 text-sm">
          <h2 className="font-semibold">Quarterly closeout summary</h2>
          <p>{summary.count} deficiencies recorded</p>
          <p>{summary.count === 0 ? "No deficiencies recorded." : summary.allClosed ? "All deficiencies have a corrective action and closeout date." : `Checks ${summary.openNumbers.join(", ")} remain open.`}</p>
          <p className="text-muted-foreground">{record.checks.filter(check => check.answer === "n/a").length} marked N/A · {record.checks.filter(check => !check.answer).length} skipped / unanswered</p>
        </CardContent></Card>
        {section(0)}{section(1)}{section(2)}
      </>}
      {kind === "transfer_log" && <><p className="rounded-lg bg-blue-50 dark:bg-blue-950/30 p-4 text-sm leading-relaxed">{ullageGuidance}</p>{rowEditor(transferColumns, "Transfer entries")}</>}
      {kind === "transfer_checklist" && <>
        {section(0)}
        <Card><CardContent className="p-4"><ChecklistHeading number={2}>Transfer procedure checks</ChecklistHeading>
          {!readOnly && <p className="text-sm text-muted-foreground">Answer at least one check. Leave a check blank to skip it or select N/A if it does not apply.</p>}
          <div className="divide-y divide-border">{transferChecks.map((question, index) => <fieldset key={question} className="py-4">
            <legend className="text-sm font-medium pt-3">{index + 1}. {question}</legend>
            <div className="flex flex-wrap gap-2 my-3">{(["yes", "no", "n/a"] as const).map(answer => <Button key={answer} type="button" variant="outline"
              disabled={disabled} aria-pressed={record.checks[index].answer === answer} className={"min-h-12 flex-1 " + (record.checks[index].answer === answer ? checklistAnswerClass(answer, true) : "")}
              onClick={() => setRecord(previous => ({ ...previous, checks: previous.checks.map((check, i) => i === index ? { ...check, answer: check.answer === answer ? "" : answer } : check) }))}>{answer.toUpperCase()}</Button>)}</div>
            {status === "completed" && !record.checks[index].answer && <p className="text-sm text-muted-foreground">Skipped</p>}
            <label htmlFor={`check-${index}-comment`} className="text-xs font-medium">Comments / correction</label>
            <Textarea id={`check-${index}-comment`} value={record.checks[index].comments} disabled={disabled} maxLength={2000} rows={2} className="mt-1"
              onChange={event => setRecord(previous => ({ ...previous, checks: previous.checks.map((check, i) => i === index ? { ...check, comments: event.target.value } : check) }))} />
          </fieldset>)}</div>
        </CardContent></Card>
        {section(1)}
      </>}
      {kind === "controlled_drainage" && <>{section(0)}{section(1)}{rowEditor(dispositionColumns, "Contaminated water disposition")}{section(2)}{section(3)}</>}
    </div>

    <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-card border-t border-border p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] flex flex-wrap justify-center gap-2 z-30">
      <Button className="min-h-11" variant="ghost" disabled={busy} onClick={() => action("back")}>Back</Button>
      {readOnly ? <Button className="min-h-11" variant="outline" disabled={busy} onClick={() => navigate("/inspection/" + resolveInspectionId(recordId) + "/edit")}>Edit record</Button> :
        status !== "completed" && <Button className="min-h-11" variant="outline" disabled={busy} onClick={() => action("save")}>Save draft</Button>}
      <Button className="min-h-11" variant="outline" disabled={busy || offline || !recordId || draft.state !== "saved"} onClick={() => action("pdf")}>
        {status === "completed" ? "Download PDF" : "Draft PDF"}
      </Button>
      {!readOnly && status !== "completed" && <Button className="min-h-11" disabled={busy} onClick={() => action("complete")}>{busy ? "Saving…" : "Complete record"}</Button>}
    </div>
  </Layout>;
}
