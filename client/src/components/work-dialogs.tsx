import { useState } from "react";
import { format } from "date-fns";
import { useLocation } from "wouter";
import { ClipboardCheck, Droplets, Cylinder, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog";
import { Button } from "./ui/button";
import { useStore } from "@/lib/store";
import { isRecordType, visibleInspectionTemplates } from "@shared/operational-records";
import { changeWork, startAt } from "@/lib/work";
import { useToast } from "@/hooks/use-toast";

export function templateIcon(type?: string) {
  if (type === "tank" || type === "transfer_log") return Cylinder;
  if (type === "stormwater" || type === "american_concrete_quarterly") return Droplets;
  return ClipboardCheck;
}
const input = "w-full rounded-lg border border-input bg-card px-3 h-11 mt-1 text-base font-normal";
export function WorkDialog({ schedule, onClose }: { schedule: boolean; onClose: () => void }) {
  const { templates, currentUser, users, inspections } = useStore();
  const [owner, setOwner] = useState(currentUser!.id);
  const [id, setId] = useState(0);
  const [site, setSite] = useState("");
  const [due, setDue] = useState(format(new Date(), "yyyy-MM-dd"));
  const [months, setMonths] = useState(1);
  const [start, setStart] = useState(due);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const user = users.find((u) => u.id === owner) ?? currentUser!;
  const choices = visibleInspectionTemplates(templates, user);
  const quarterly = choices.find((t) => t.id === id)?.type === "american_concrete_quarterly";
  async function save() {
    setBusy(true);
    setError("");
    try {
      await changeWork("POST", "schedules", {
        userId: owner,
        templateId: id,
        firstDue: due,
        startsOn: months ? undefined : start,
        months,
        facility: quarterly ? "American Concrete" : site.trim(),
      });
      toast({ title: "Inspection scheduled" });
      onClose();
    } catch (e) {
      setError(
        (e as Error).message.includes("409")
          ? "This due date is already scheduled."
          : "Could not save this schedule. Check your connection and checklist assignment.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-h-[92dvh] w-[94vw] rounded-2xl overflow-auto bg-card">
        <DialogTitle>{schedule ? "Schedule an inspection" : "New inspection"}</DialogTitle>
        <DialogDescription>
          {schedule
            ? "Only completed reports for the same client, facility and checklist count toward a deadline."
            : "Choose a checklist to get started."}
        </DialogDescription>
        {schedule ? (
          <form
            className="space-y-3 text-sm font-medium"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {currentUser!.role === "admin" && (
              <label className="block">
                Assign to
                <select
                  className={input}
                  value={owner}
                  onChange={(e) => {
                    setOwner(+e.target.value);
                    setId(0);
                    setSite("");
                  }}
                >
                  <option value={currentUser!.id}>My account</option>
                  {users
                    .filter((u) => u.role === "client")
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.company || u.name} · {u.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="block">
              Checklist
              <select
                className={input}
                required
                value={id || ""}
                onChange={(e) => {
                  setId(+e.target.value);
                  if (choices.find((t) => t.id === +e.target.value)?.type === "american_concrete_quarterly")
                    setMonths(3);
                }}
              >
                <option value="">Select a checklist</option>
                {choices
                  .filter((t) => !isRecordType(t.type) || t.type === "american_concrete_quarterly")
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              Facility
              <input
                className={input}
                list="sites"
                required
                readOnly={quarterly}
                maxLength={200}
                value={quarterly ? "American Concrete" : site}
                onChange={(e) => setSite(e.target.value)}
              />
              <datalist id="sites">
                {[
                  ...new Set(
                    inspections.filter((i) => i.userId === owner && i.facilityName).map((i) => i.facilityName),
                  ),
                ].map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label className="block">
              First due date
              <input
                className={input}
                type="date"
                required
                value={due}
                onChange={(e) => {
                  const value = e.target.value;
                  setDue(value);
                  if (value && value < start) setStart(value);
                }}
              />
            </label>
            <label className="block">
              Repeat
              <select className={input} value={months} onChange={(e) => setMonths(+e.target.value)}>
                <option value="0">Once</option>
                <option value="1">Monthly</option>
                <option value="3">Quarterly</option>
                <option value="12">Annually</option>
              </select>
            </label>
            {!months && (
              <label className="block">
                Count inspections from
                <input
                  className={input}
                  type="date"
                  required
                  max={due}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
            )}
            <p className="font-normal text-muted-foreground">
              {months
                ? "One report per period, beginning the day after the previous deadline. Late reports clear the oldest outstanding period."
                : "A matching report dated on or after the start date clears this deadline."}
            </p>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button className="w-full" disabled={busy || (!quarterly && !site.trim())}>
              {busy ? "Saving…" : "Save schedule"}
            </Button>
          </form>
        ) : (
          <div className="divide-y">
            {choices.map((t) => {
              const Icon = templateIcon(t.type);
              return (
                <button
                  key={t.id}
                  className="flex w-full items-center gap-3 text-left py-3 hover:bg-accent rounded-md px-2"
                  onClick={() => {
                    startAt(t.id);
                    navigate("/inspection/new/" + t.id);
                  }}
                >
                  <Icon size={20} className="text-primary shrink-0" />
                  <span className="text-sm font-medium flex-1">{t.name}</span>
                  <ChevronRight size={16} />
                </button>
              );
            })}
            <button
              className="flex items-center w-full text-left gap-3 px-2 py-3 text-sm font-medium hover:bg-accent"
              onClick={() => navigate("/stormwater")}
            >
              <Droplets className="text-primary" size={20} />
              Annual stormwater evaluation
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
