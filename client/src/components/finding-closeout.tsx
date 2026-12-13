import { useState } from "react";
import { CheckCircle2, Flag } from "lucide-react";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { useStore } from "@/lib/store";
import { changeWork, useWork } from "@/lib/work";
import { useToast } from "@/hooks/use-toast";

export function FindingCloseout({ inspectionId, questionId }: { inspectionId: number; questionId: number }) {
  const { data } = useWork();
  const { offline, pendingCount, resolveInspectionId } = useStore();
  const id = resolveInspectionId(inspectionId);
  const closed = data?.resolutions.find((r) => r.inspectionId === id && r.questionId === questionId);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  async function submit() {
    if (closed && !confirm("Reopen this finding and remove its closeout note?")) return;
    setBusy(true);
    try {
      await changeWork("PUT", "findings/" + id + "/" + questionId, { note: closed ? null : note.trim() });
      setOpen(false);
      setNote("");
    } catch {
      toast({
        title: "Could not update finding",
        description: "Sync this inspection and try again.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }
  const unavailable = offline || id < 1 || !!pendingCount || !data;
  return (
    <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {closed ? (
          <span className="flex items-center gap-1 text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 size={16} />
            Closed by {closed.closedBy} · {new Date(closed.closedAt).toLocaleDateString()}
          </span>
        ) : (
          <span className="flex items-center gap-1 font-medium">
            <Flag size={16} />
            {data ? "Open finding" : "Closeout status unavailable"}
          </span>
        )}
        <Button
          variant="outline"
          disabled={busy || unavailable}
          onClick={() => (closed ? submit() : setOpen(!open))}
        >
          {closed ? "Reopen" : open ? "Cancel" : "Close finding"}
        </Button>
      </div>
      {unavailable && (
        <p className="text-xs text-muted-foreground">Connect and sync before changing closeout status.</p>
      )}
      {closed ? (
        <p className="whitespace-pre-wrap break-words mt-1">{closed.note}</p>
      ) : (
        open && (
          <div className="mt-2 space-y-2">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Corrective action taken"
              placeholder="What was corrected?"
              maxLength={1000}
            />
            <Button disabled={unavailable || busy || !note.trim()} onClick={submit}>
              Confirm closeout
            </Button>
          </div>
        )
      )}
    </div>
  );
}
