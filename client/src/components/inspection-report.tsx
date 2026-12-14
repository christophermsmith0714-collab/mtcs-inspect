import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Download, ExternalLink, Flag, Loader2, Mail, Share2 } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useStore, type Inspection } from "@/lib/store";
import type { Question, Template } from "@/lib/data";
import type { ChecklistSummary } from "@/lib/checklist";
import { apiRequest, getAuthToken } from "@/lib/queryClient";

export function useInspectionQuestions(templateId?: number) {
  const { currentUser, questionsByTemplate } = useStore();
  return useQuery<Question[]>({
    queryKey: ["/api/templates/" + templateId + "/questions"],
    enabled: !!templateId,
    networkMode: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // The workspace already fetched these rows at sign-in. After a cold
    // relaunch, show the local copy while revalidating in the background.
    placeholderData: templateId ? questionsByTemplate[templateId] : undefined,
    staleTime: currentUser?.role === "admin" ? 0 : 60_000,
    retry: false,
    queryFn: async ({ queryKey }) => {
      const response = await apiRequest("GET", String(queryKey[0]));
      if (!response.ok) throw new Error("Questions unavailable");
      return response.json();
    },
  });
}

export function ChecklistUnavailable({ loading = false }: { loading?: boolean }) {
  const [, navigate] = useLocation();
  const { offline } = useStore();
  if (loading) return <div className="flex items-center justify-center gap-2 py-16" role="status">
    <Loader2 className="h-5 w-5 animate-spin"/> Loading checklist…
  </div>;
  return <div className="grid justify-items-center gap-4 py-16 text-center">
    <h1 className="text-lg font-semibold">Checklist unavailable</h1>
    <p className="text-sm text-muted-foreground">{offline
      ? "Reconnect to download this checklist before working offline."
      : "Check your connection and make sure this inspection and its questions are still available."}</p>
    <Button variant="outline" onClick={() => navigate("/dashboard")}><ArrowLeft /> My inspections</Button>
  </div>;
}

export function ChecklistProgress({ summary }: { summary: ChecklistSummary }) {
  const count = summary.findings.length;
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
      <span><strong className="tabular-nums">{summary.answered} of {summary.items.length}</strong> answered</span>
      {count > 0 ? <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">
        <Flag size={14} /> {count} {count === 1 ? "finding" : "findings"}
      </span> : summary.answered > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
        <Check size={14}/> No findings recorded
      </span>}
    </div>
    <div className="flex h-2 overflow-hidden rounded-md bg-muted" aria-hidden="true">
      {summary.items.map(item => <span key={item.question.id} className={"min-w-0 flex-1 " +
        (summary.items.length < 38 ? "border-r-2 border-background last:border-0 " : "") +
        (item.finding ? "bg-amber-500" : item.included ? "bg-primary" : "bg-slate-200 dark:bg-slate-700")} />)}
    </div>
  </div>;
}

function download(file: File) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

type ReportProps = {
  record: Inspection;
  template: Template;
  summary: ChecklistSummary;
  disabled?: boolean;
};

/** Download and email use the reviewed snapshot. Neither action persists nor completes an inspection. */
export function ReportActions({ record, template, summary, disabled }: ReportProps) {
  const { currentUser, offline, syncNow, isPending, resolveInspectionId } = useStore();
  const { toast } = useToast();
  const [busy, setBusy] = useState<"download" | "email" | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const draft = record.status !== "completed" || !summary.canComplete;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const generate = async (mode: "download" | "email") => {
    if (busy || offline || disabled || !currentUser) return;
    setBusy(mode);
    setError("");
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 180000);
    try {
      if (isPending(record.id)) await syncNow();
      const id = resolveInspectionId(record.id);
      const token = getAuthToken();
      const response = await fetch("/api/generate-pdf", {
        method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        signal: abort.signal,
        body: JSON.stringify({
          facility: record.facilityName, address: record.facilityAddress ?? "", inspector: record.inspectorName,
          date: record.inspectionDate, generalComments: record.generalComments ?? "",
          inspectionName: record.inspectionName?.trim() || template.name,
          templateName: template.name, templateType: template.type, draft, inspectionId: id > 0 ? id : undefined,
          questions: summary.items.map(({ question: q }) => ({
            id: q.id, questionText: q.questionText, section: q.section,
            recommendResponse: q.recommendResponse ?? "", findingAnswer: q.findingAnswer ?? undefined,
          })),
          answers: summary.items.map(item => item.response),
          clientName: currentUser.name, clientEmail: currentUser.email,
          sendToEmail: mode === "email" ? to.trim() : "",
          emailCc: mode === "email" ? cc.trim() || undefined : undefined,
          emailMessage: mode === "email" ? message.trim() : "",
          completedAt: draft ? "" : record.completedAt ?? "", mtcsContact: "info@midwest-training.com",
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Report unavailable. Please try again.");
      if (mode === "email") {
        if (!result.emailSent) throw new Error(result.emailError || "Unable to send the report.");
        toast({ title: draft ? "Draft report sent" : "Report sent", description: to.trim() });
        setEmailOpen(false);
        setTo(""); setCc(""); setMessage("");
      } else {
        if (!result.pdf) throw new Error("The server returned no PDF.");
        const bytes = Uint8Array.from(atob(result.pdf), char => char.charCodeAt(0));
        const filename = [draft ? "DRAFT" : "InspectionReport", record.facilityName.replace(/[^a-zA-Z0-9_-]+/g, "_"),
          ...(template.type === "tank" ? ["Tank"] : []), record.inspectionDate].join("_") + ".pdf";
        const attachment = new File([bytes], filename, { type: "application/pdf" });
        setFile(attachment);
        download(attachment);
      }
    } catch (e) {
      const reason = abort.signal.aborted
        ? (mode === "email" ? "Connection timed out. Confirm delivery before retrying." : "Download timed out.")
        : e instanceof Error ? e.message : "Check the connection and try again.";
      setError(reason);
    } finally {
      clearTimeout(timeout);
      setBusy(null);
    }
  };
  const locked = disabled || !!busy || offline;
  return <div className="space-y-3">
    {offline && <p className="text-sm text-muted-foreground">Reconnect to download or email this report.</p>}
    {!!summary.omittedEvidence.length && <p className="text-sm text-amber-900 dark:text-amber-300">
      The PDF excludes notes and photos on questions without a Yes or No response.
    </p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" data-testid="button-download" className="min-h-11 bg-card" disabled={locked} onClick={() => generate("download")}>
        {busy === "download" ? <Loader2 className="animate-spin"/> : <Download/>}
        {draft ? "Download draft PDF" : "Download PDF"}
      </Button>
      <Button variant="outline" className="min-h-11 bg-card" disabled={locked} onClick={() => { setError(""); setEmailOpen(true); }}>
        <Mail/>{draft ? "Email draft" : "Email report"}
      </Button>
    </div>
    {error && !emailOpen && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Dialog open={emailOpen} onOpenChange={open => { if (!busy) { setEmailOpen(open); setError(""); } }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-xl bg-card">
        <DialogTitle>{draft ? "Email draft report" : "Email inspection report"}</DialogTitle>
        <DialogDescription>{record.facilityName} · {template.name} · {record.inspectionDate}. The {draft ? "draft " : ""}PDF will be attached.</DialogDescription>
        <form className="grid gap-4" onSubmit={ev => { ev.preventDefault(); void generate("email"); }}>
          <label className="grid gap-1 text-sm font-medium">Send to
            <Input autoFocus id="report-email-to" type="email" value={to} onChange={e => setTo(e.target.value)} required maxLength={254} placeholder="client@company.com"/>
          </label>
          <Button type="button" variant="outline" data-testid="button-send-to-self" disabled={!currentUser?.email || !!busy}
            onClick={() => setTo(currentUser?.email ?? "")}><Mail/> Use my email address</Button>
          <label className="grid gap-1 text-sm font-medium">CC (optional)
            <Input type="email" multiple value={cc} onChange={e => setCc(e.target.value)} maxLength={1000} placeholder="Separate email addresses with commas"/>
          </label>
          <label className="grid gap-1 text-sm font-medium">Message (optional)
            <Textarea value={message} onChange={e => setMessage(e.target.value)} maxLength={2000} rows={3}/>
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="min-h-11" disabled={locked || !to.trim()}>
            {busy ? <Loader2 className="animate-spin"/> : <Mail/>}{draft ? "Send draft" : "Send report"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={!!file} onOpenChange={open => { if (!open) { setFile(null); setPreview(""); } }}>
      <DialogContent className="rounded-xl bg-card">
        <DialogTitle>{draft ? "Draft PDF ready" : "PDF ready"}</DialogTitle>
        <DialogDescription className="break-all">{file?.name}</DialogDescription>
        {file && preview && <>
          <Button asChild><a href={preview} target="_blank" rel="noopener noreferrer"><ExternalLink/> Preview PDF</a></Button>
          <Button variant="outline" onClick={() => download(file)}><Download/> Download again</Button>
          {navigator.canShare?.({ files: [file] }) && <Button variant="outline" onClick={async () => {
            try { await navigator.share({ files: [file], title: file.name }); }
            catch (e) { if ((e as Error).name !== "AbortError") toast({ title: "Sharing failed", variant: "destructive" }); }
          }}><Share2/> Share PDF</Button>}
          <Button variant="outline" disabled={locked} onClick={() => { setFile(null); setPreview(""); setEmailOpen(true); }}><Mail/> Email {draft ? "draft" : "report"}</Button>
          <Button variant="ghost" onClick={() => { setFile(null); setPreview(""); }}>Done</Button>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}
