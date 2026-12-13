import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { format } from "date-fns";
import {
  ArrowLeft, ArrowRight, Camera, Check, ChevronDown, ChevronRight, CheckCircle, Flag,
  Loader2, MessageSquare, Pencil, Save, Trash2,
} from "lucide-react";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ChecklistProgress, ChecklistUnavailable, ReportActions, useInspectionQuestions } from "@/components/inspection-report";
import { useToast } from "@/hooks/use-toast";
import { useStore, type Inspection } from "@/lib/store";
import { useChecklistDraft, type SiteFields } from "@/hooks/use-checklist-draft";
import { compressPhoto, summarizeChecklist, type ChecklistItem, type ChecklistSummary } from "@/lib/checklist";
import { scheduledFacility } from "@/lib/work";
import type { Answer, Question, Template } from "@/lib/data";
import { findingRule } from "@shared/findings";

const panel = "overflow-hidden rounded-xl border border-border bg-card";
const link = "inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline";
const outline = "min-h-11 rounded-lg border-border bg-card px-3 text-primary hover:bg-accent";
const numberLabel = (n: number) => String(n).padStart(2, "0");

function SiteForm({ initial, onSubmit, busy, creating = false }: {
  initial: SiteFields;
  onSubmit: (fields: SiteFields) => void;
  busy: boolean;
  creating?: boolean;
}) {
  const [values, setValues] = useState<SiteFields>(() => ({
    facilityName: initial.facilityName, facilityAddress: initial.facilityAddress || "",
    inspectionName: initial.inspectionName || "", inspectorName: initial.inspectorName,
    inspectionDate: initial.inspectionDate, generalComments: initial.generalComments || "",
  }));
  const input = (key: keyof SiteFields, label: string, maxLength: number, placeholder = "", required = true) =>
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <Input
        className="h-11 min-w-0 bg-card text-base font-normal md:text-base"
        id={key === "facilityName" ? "facility" : key}
        data-testid={key === "facilityName" ? "input-facility" : undefined}
        type={key === "inspectionDate" ? "date" : "text"}
        value={values[key] || ""} placeholder={placeholder} required={required} maxLength={maxLength}
        onChange={event => setValues({ ...values, [key]: event.target.value })}
      />
    </label>;
  return <form className="grid min-w-0 gap-4" onSubmit={event => {
    event.preventDefault();
    onSubmit({
      ...values, facilityName: values.facilityName.trim(), inspectorName: values.inspectorName.trim(),
      inspectionName: values.inspectionName?.trim() ?? "", facilityAddress: values.facilityAddress?.trim() ?? "",
    });
  }}>
    {input("facilityName", "Facility name", 200, "Facility or site")}
    {input("inspectionName", "Inspection name (optional)", 300, "e.g. December walkthrough", false)}
    {input("facilityAddress", "Facility address (optional)", 500, "Street, city, state", false)}
    <div className="grid gap-4 sm:grid-cols-2">
      {input("inspectorName", "Inspector", 100)}
      {input("inspectionDate", "Inspection date", 10)}
    </div>
    <label className="grid gap-1.5 text-sm font-medium">
      General comments (optional)
      <Textarea id="comments" rows={3} maxLength={5000} value={values.generalComments || ""}
        className="bg-card text-base font-normal md:text-base" placeholder="Site conditions, weather or other notes"
        onChange={e => setValues({ ...values, generalComments: e.target.value })}/>
    </label>
    <Button data-testid={creating ? "button-start" : "button-details-save"} className="min-h-12 rounded-lg" disabled={
      busy || !values.facilityName.trim() || !values.inspectorName.trim() || !values.inspectionDate
    }>{busy && <Loader2 className="animate-spin"/>}{creating ? "Start inspection" : "Save details"}<ArrowRight /></Button>
  </form>;
}

function NewChecklist({ template }: { template: Template }) {
  const { currentUser, saveInspection } = useStore();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const create = async (fields: SiteFields) => {
    if (!currentUser || creating) return;
    setCreating(true);
    try {
      const saved = await saveInspection({
        ...fields, userId: currentUser.id, templateId: template.id, answers: [], status: "in_progress",
      });
      navigate("/inspection/" + saved.id + "/edit", { replace: true });
    } catch {
      toast({ title: "Could not start inspection", description: "Check device storage and try again.", variant: "destructive" });
      setCreating(false);
    }
  };
  return <div className="mx-auto max-w-xl space-y-4 pb-6">
    <button className={link} disabled={creating} onClick={() => navigate("/dashboard")}><ArrowLeft size={16}/> My inspections</button>
    <div><h1 className="text-2xl font-bold tracking-tight">New inspection</h1><p className="mt-1 text-muted-foreground">{template.name}</p></div>
    <div className={panel + " p-5"}>
      <SiteForm creating initial={{
        facilityName: scheduledFacility(template.id), facilityAddress: "", inspectionName: "",
        inspectionDate: format(new Date(), "yyyy-MM-dd"), inspectorName: currentUser?.name ?? "", generalComments: "",
      }} onSubmit={create} busy={creating}/>
    </div>
  </div>;
}

function QuestionRow({ item, type, onChange, photoBusy, onPhoto }: {
  item: ChecklistItem;
  type: string;
  onChange: (patch: Partial<Omit<Answer, "questionId">>) => void;
  photoBusy: boolean;
  onPhoto: (files: File[]) => void;
}) {
  const { question, response, finding, number } = item;
  const [note, setNote] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const rule = findingRule(question, type);
  const neutral = rule === "neutral";
  const open = note || finding || !!response.comments;
  const label = "question-" + question.id;
  return <article id={label} data-testid={label} className="scroll-mt-24 space-y-3 p-4 sm:p-5">
    <p id={label + "-text"} className="flex items-start gap-3 text-base font-medium leading-snug">
      <span className="mt-0.5 shrink-0 text-sm tabular-nums text-muted-foreground">{numberLabel(number)}</span>{question.questionText}
    </p>
    <div className="flex items-center gap-1.5 sm:gap-2">
      <div role="group" aria-labelledby={label + "-text"} className="flex min-w-0 flex-1 gap-1.5 sm:gap-2">
        {(["yes", "no"] as const).map(option => {
          const selected = option === response.answer;
          const color = !selected ? "border-input hover:bg-accent" :
            neutral ? "border-primary bg-accent text-primary" :
            finding ? "border-amber-700 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100" :
            "border-emerald-700 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100";
          return <button key={option} aria-pressed={selected} data-testid={"answer-" + question.id + "-" + option}
            className={"inline-flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border text-base font-semibold " + color}
            onClick={() => onChange({ answer: selected ? "" : option })}>
            {selected && (finding ? <Flag size={15}/> : <Check size={15}/>)}{option === "yes" ? "Yes" : "No"}
          </button>;
        })}
      </div>
      <Button variant="outline" className={outline + " w-11 shrink-0 px-0 text-muted-foreground sm:w-auto sm:px-3"}
        aria-label={"Add note to item " + number} aria-expanded={open}
        onClick={() => { setNote(true); requestAnimationFrame(() => noteInput.current?.focus()); }}>
        <MessageSquare/><span className="hidden sm:inline">Note</span>
      </Button>
      <Button variant="outline" className={outline + " w-11 shrink-0 px-0 text-muted-foreground sm:w-auto sm:px-3"}
        disabled={photoBusy || response.photos.length >= 10} aria-label={"Add photo to item " + number}
        onClick={() => fileInput.current?.click()}><Camera/><span className="hidden sm:inline">Photo</span>
      </Button>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label={"Select photos for item " + number}
        onChange={e => { onPhoto(Array.from(e.target.files || [])); e.target.value = ""; }}/>
    </div>
    {open && <div className="space-y-2">
      {finding && <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">
        <Flag size={14}/> Needs follow-up
      </span>}
      <Textarea ref={noteInput} aria-label={"Item " + number + " note"} data-testid={"comments-" + question.id}
        className="min-h-16 bg-card text-base md:text-base" rows={2} maxLength={2000}
        value={response.comments} placeholder={finding ? "Describe the finding and location" : "Add a note"}
        onChange={e => onChange({ comments: e.target.value })}/>
    </div>}
    {!!response.photos.length && <div className="flex flex-wrap gap-3">
      {response.photos.map((src, i) => (
        <div key={i} className="grid justify-items-center">
          <img src={src} alt={"Item " + number + ", photo " + (i + 1)} className="h-24 w-24 rounded-lg object-cover"/>
          <button className="flex min-h-11 items-center gap-1.5 text-sm text-destructive"
            disabled={photoBusy} aria-label={"Remove photo " + (i + 1) + " from item " + number}
            onClick={() => onChange({ photos: response.photos.filter((_, index) => index !== i) })}>
            <Trash2 size={15}/>Remove
          </button>
        </div>
      ))}
    </div>}
  </article>;
}

function ReviewChecklist({ summary, template, record, jump, complete, busy }: {
  summary: ChecklistSummary;
  template: Template;
  record: Inspection;
  jump: (item: ChecklistItem) => void;
  complete: () => void;
  busy: boolean;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const done = record.status === "completed";
  const first = summary.missing[0];
  const linkToItem = ({ question, response, number, ...rest }: ChecklistItem) =>
    <button key={question.id} onClick={() => jump({ question, response, number, ...rest })}
      className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-accent">
      <span className="grid min-w-0 gap-1">
        <span className="font-medium">{numberLabel(number)} &nbsp; {question.questionText}</span>
        <span className="whitespace-pre-wrap text-sm text-muted-foreground">
          {response.answer.toUpperCase() || "No response"}
          {response.comments && " · " + response.comments}
          {!!response.photos.length && " · " + response.photos.length + (response.photos.length === 1 ? " photo" : " photos")}
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-primary"/>
    </button>;
  return <div className="space-y-5">
    {!!summary.findings.length && <div className="space-y-2">
      <h2 className="text-base font-semibold">Findings to review</h2>
      <div className={panel + " divide-y divide-border"}>{summary.findings.map(linkToItem)}</div>
    </div>}
    {!!summary.omittedEvidence.length && <div role="alert" className="space-y-2">
      <h2 className="text-base font-semibold">Notes or photos without a Yes or No response</h2>
      <p className="text-sm text-muted-foreground">Review each item before completing the inspection. Select an answer or move the information to an included item.</p>
      <div className={panel + " divide-y divide-border"}>{summary.omittedEvidence.map(linkToItem)}</div>
    </div>}
    {first && <div className={panel + " space-y-2 p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="font-semibold">{summary.missing.length} {template.type === "tank" ? "not checked" : "unanswered"}</h2>
        <button className={link} onClick={() => jump(first)}>Go to first unanswered <ArrowRight size={16}/></button>
      </div>
      <p className="text-sm text-muted-foreground">{template.type === "tank" ? "Every tank item needs a Yes or No response for completion." :
        !summary.answered ? "Answer at least one item to complete this inspection." : "Only items with a Yes or No response appear in the report."}</p>
      {summary.canComplete && !done && <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)}/>
        I reviewed the unanswered items and want to omit them from the final report.
      </label>}
    </div>}
    {!!record.generalComments && <div className={panel + " space-y-1 p-4"}><h2 className="font-semibold">General comments</h2>
      <p className="whitespace-pre-wrap text-sm">{record.generalComments}</p>
    </div>}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <ReportActions record={record} template={template} summary={summary} disabled={busy}/>
      {!done && <Button className="min-h-11 rounded-lg" data-testid="button-complete" disabled={busy || !summary.canComplete || (!!first && !acknowledged)} onClick={complete}>
        {busy ? <Loader2 className="animate-spin"/> : <Check/>} Complete inspection
      </Button>}
    </div>
  </div>;
}

function ChecklistEditor({ initial, template, questions }: {
  initial: Inspection;
  template: Template;
  questions: Question[];
}) {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { isPending, offline, resolveInspectionId } = useStore();
  const { record, state, flush, finish, update, changeResponse } = useChecklistDraft(initial);
  const [section, setSection] = useState(0);
  const [review, setReview] = useState(false);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const summary = summarizeChecklist(questions, record.answers, template.type);
  const active = summary.sections[section] ?? summary.sections[0];
  const completed = record.status === "completed";
  const pending = isPending(record.id);

  useEffect(() => {
    if (!photoBusy) return;
    const prevent = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [photoBusy]);

  const scroll = (item?: ChecklistItem) => requestAnimationFrame(() => {
    const element = item ? document.getElementById("question-" + item.question.id) : top.current;
    element?.scrollIntoView({ block: "start" });
    if (item) element?.querySelector("button")?.focus({ preventScroll: true });
  });

  const changeSection = (index: number, item?: ChecklistItem) => {
    setSection(index);
    setReview(false);
    scroll(item);
  };

  const addPhotos = async (item: ChecklistItem, files: File[]) => {
    if (photoBusy || !files.length) return;
    const photos = [...item.response.photos];
    const available = 10 - photos.length;
    if (files.length > available) toast({ title: "10 photos per item", description: "Only the first " + available + " selected photos will be added." });
    setPhotoBusy(true);
    try {
      for (const file of files.slice(0, available)) {
        try {
          photos.push(await compressPhoto(file));
          changeResponse(item.question.id, { photos: [...photos] });
        } catch {
          toast({ title: "Could not add " + file.name, description: "Try a smaller JPEG or PNG image.", variant: "destructive" });
        }
      }
    } finally { setPhotoBusy(false); }
  };

  const action = async (mode: "save" | "review" | "finish" | "leave") => {
    if (photoBusy || busy) return;
    setBusy(true);
    try {
      if (mode === "finish") {
        const saved = await finish();
        toast({ title: "Inspection completed", description: offline ? "Saved on this device. It will sync when online." : undefined });
        navigate("/inspection/" + resolveInspectionId(saved.id), { replace: true });
      } else {
        await flush();
        if (mode === "leave") navigate("/dashboard");
        if (mode === "review") { setReview(true); scroll(); }
        if (mode === "save") toast({ title: "Draft saved", description: isPending(record.id) ? "Saved on this device. Sync pending." : undefined });
      }
    } catch {
      toast({ title: "Save failed", description: "Keep this screen open. Check device storage and retry.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  const savedLabel = photoBusy ? "Preparing photos…" : state === "pending" ? "Saving…" :
    state === "failed" ? "Save failed" : pending ? "Saved on device" : "Saved";
  const reviewButton = <Button className="min-h-11 rounded-lg px-3" data-testid="button-review" disabled={photoBusy || busy}
    onClick={() => action("review")}>Review report <ArrowRight /></Button>;
  const editDetails = <button className={link} onClick={() => setDetails(true)} disabled={busy || photoBusy}>
    <Pencil size={14}/> Details
  </button>;
  return <div ref={top} className="mx-auto max-w-6xl scroll-mt-24 space-y-4 pb-6 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <button className={link} onClick={() => action("leave")} disabled={busy || photoBusy}>
        <ArrowLeft size={16}/> My inspections
      </button>
      {state === "failed" ?
        <button role="alert" className="min-h-11 text-sm font-medium text-destructive" onClick={() => action("save")}>Save failed · Retry</button> :
        <span role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {state === "pending" || photoBusy ? <Loader2 size={16} className="animate-spin"/> :
            pending ? <Save size={16}/> : <CheckCircle size={16}/>}
          {savedLabel}
        </span>}
    </div>
    {review && <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-bold tracking-tight">Review report</h1>
      <Button variant="outline" className={outline} onClick={() => setReview(false)} disabled={busy}><Pencil/> Edit inspection</Button>
    </div>}
    <div className={review ? panel + " space-y-4 p-4 md:p-5" : "space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          {review ? <h2 className="text-xl font-semibold">{record.facilityName}</h2> :
            <h1 className="text-2xl font-bold tracking-tight">{record.facilityName}</h1>}
          <p className="mt-0.5 text-sm text-muted-foreground">{template.name}</p>
        </div>
        {review ? <span className={"rounded-md px-2 py-1 text-xs font-semibold " + (completed ? "status-completed" : "status-in_progress")}>
          {completed ? "Completed" : "Draft report"}</span> : reviewButton}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
        {record.inspectionName && record.inspectionName !== template.name && <span className="font-medium text-foreground">{record.inspectionName}</span>}
        <span>{record.inspectorName}</span><span>{new Date(record.inspectionDate + "T12:00:00").toLocaleDateString("en-US", { dateStyle: "medium" })}</span>
        {!review && editDetails}
      </div>
      <ChecklistProgress summary={summary}/>
    </div>
    <Dialog open={details} onOpenChange={setDetails}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-xl bg-card">
        <DialogTitle>Inspection details</DialogTitle>
        <DialogDescription>{template.name}</DialogDescription>
        <SiteForm initial={record} busy={busy} onSubmit={fields => {
          if (Object.entries(fields).some(([key, value]) => (record[key as keyof SiteFields] ?? "") !== value)) update(fields);
          setDetails(false);
        }}/>
      </DialogContent>
    </Dialog>
    {review ? <ReviewChecklist summary={summary} template={template} record={record} busy={busy}
      jump={item => changeSection(summary.sections.findIndex(s => s.name === item.question.section), item)}
      complete={() => action("finish")}/> : <>
      {completed && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        This inspection is complete. Changing a response or detail will reopen it as a draft.
      </p>}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_235px]">
        <div className="min-w-0 space-y-4">
          <section className={panel}>
            <div className="relative flex min-h-12 items-center gap-3 bg-blue-50 px-4 py-3 text-primary focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary dark:bg-blue-950/40 md:px-5">
              <h2 className="min-w-0 flex-1 text-sm font-semibold sm:text-base">{numberLabel(section + 1)} &nbsp; {active.name}</h2>
              <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{active.answered}/{active.rows.length}</span>
              {summary.sections.length > 1 && <>
                <ChevronDown size={18} className="shrink-0 lg:hidden"/>
                <select value={section} aria-label="Inspection section" onChange={e => changeSection(Number(e.target.value))}
                  className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 lg:hidden">
                  {summary.sections.map((s, index) => <option key={s.name} value={index}>
                    {numberLabel(index + 1)} · {s.name} ({s.answered}/{s.rows.length})
                  </option>)}
                </select>
              </>}
            </div>
            <div className="divide-y divide-border">
              {active.rows.map(item => <QuestionRow key={item.question.id} item={item} type={template.type}
                onChange={patch => changeResponse(item.question.id, patch)} photoBusy={photoBusy}
                onPhoto={files => addPhotos(item, files)}/>)}
            </div>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!completed && <Button className={outline} variant="outline" data-testid="button-save" disabled={busy || photoBusy} onClick={() => action("save")}>
              <Save/> Save draft
            </Button>}
            {section < summary.sections.length - 1 ? <Button className="min-h-11 rounded-lg px-3" onClick={() => changeSection(section + 1)}>
              Next section <ArrowRight/>
            </Button> : reviewButton}
          </div>
        </div>
        <nav className={panel + " sticky top-3 hidden max-h-[80dvh] overflow-y-auto p-2 lg:block"} aria-label="Checklist sections">
          {summary.sections.map((s, index) => <button key={s.name} aria-current={section === index ? "step" : undefined}
            onClick={() => changeSection(index)}
            className={"flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-accent " +
              (section === index ? "bg-blue-50 text-primary dark:bg-blue-950/40" : "text-muted-foreground")}>
            <span>{s.name}</span><span className="shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums">{s.answered}/{s.rows.length}</span>
          </button>)}
        </nav>
      </div>
    </>}
  </div>;
}

export default function InspectionFormPage({ templateId, inspectionId }: {
  templateId: number | null;
  inspectionId: number | null;
}) {
  const { templates, getInspection } = useStore();
  const existing = inspectionId !== null ? getInspection(inspectionId) : undefined;
  const template = templates.find(t => t.id === (existing?.templateId ?? templateId));
  const { data: questions, isLoading } = useInspectionQuestions(template?.id);
  if (!template || !questions?.length || (inspectionId !== null && !existing)) {
    return <Layout><ChecklistUnavailable loading={isLoading || !templates.length}/></Layout>;
  }
  return <Layout>{existing
    ? <ChecklistEditor initial={existing} template={template} questions={questions} />
    : <NewChecklist template={template}/>}
  </Layout>;
}
