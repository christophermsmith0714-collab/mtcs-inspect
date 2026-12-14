import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { useLocation } from "wouter";
import {
  Plus,
  Search,
  CalendarClock,
  CircleCheck,
  Flag,
  Clock3,
  ChevronRight,
  ArrowRight,
  Trash2,
  CalendarPlus,
  ClipboardList,
  X,
} from "lucide-react";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useStore } from "@/lib/store";
import { useDeferredRows } from "@/hooks/use-deferred-rows";
import { useToast } from "@/hooks/use-toast";
import { changeWork, startAt, useWork } from "@/lib/work";
import { WorkDialog, templateIcon } from "@/components/work-dialogs";
import { quarterlySummary, visibleInspectionTemplates } from "@shared/operational-records";
import { isFinding } from "@shared/findings";
import { nextDue, siteKey } from "@shared/work";

const panel = "bg-card rounded-2xl border border-border shadow-sm";
const label = "inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md";
const blue = label + " text-blue-800 bg-blue-50 dark:bg-blue-950 dark:text-blue-100";
const amber = label + " bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200";
const red = label + " bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200";
const green = label + " bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
function date(value: string) {
  const day = new Date((value || "").slice(0, 10) + "T12:00:00");
  return isNaN(day.getTime()) ? value : format(day, "MMM d, yyyy");
}
type Tab = "All" | "Overdue" | "In progress" | "Completed" | "Open findings" | "Schedule";

export default function DashboardPage() {
  const {
    currentUser,
    users,
    inspections,
    templates,
    questionsByTemplate,
    offline,
    deleteInspection,
    isPending,
    resolveInspectionId,
  } = useStore();
  const { data: work, isError } = useWork();
  const [allRows] = useDeferredRows(inspections.length > 8);
  const [filter, setFilter] = useState<Tab>("All");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"schedule" | "new" | null>(null);
  const [today, setToday] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [client, setClient] = useState(0);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  useEffect(() => {
    const timer = setInterval(() => setToday(format(new Date(), "yyyy-MM-dd")), 60000);
    return () => clearInterval(timer);
  }, []);
  const admin = currentUser?.role === "admin";
  const ownerFilter = admin ? client : currentUser?.id;
  const rows = useMemo(() => {
    const resolved = new Set(work?.resolutions.map((r) => r.inspectionId + ":" + r.questionId));
    const byTemplate = new Map(templates.map((t) => [t.id, t]));
    return inspections
      .filter((i) => !ownerFilter || i.userId === ownerFilter)
      .sort(
        (a, b) =>
          (b.inspectionDate || "").localeCompare(a.inspectionDate || "") ||
          (b.createdAt || "").localeCompare(a.createdAt || ""),
      )
      .map((i) => {
        const template = byTemplate.get(i.templateId);
        const name =
          i.inspectionName?.trim() || i.facilityName?.trim() || template?.name?.trim() || "Inspection";
        const type = template?.name || "Checklist";
        const labels = [name, type, i.facilityName].map((value) => value?.trim()).filter(Boolean);
        const subtitle = [...new Set(labels)].slice(1).join(" · ");
        const record = i.recordData;
        const answers = new Map(i.answers.map((a) => [a.questionId, a.answer]));
        const inspectionId = resolveInspectionId(i.id);
        const markers = record
          ? record.checks.map((c) => (!c.answer ? 0 : 1))
          : (questionsByTemplate[i.templateId] || []).map((q) => {
              const answer = answers.get(q.id);
              if (!answer) return 0;
              if (!isFinding(q, answer, template?.type)) return 1;
              return resolved.has(inspectionId + ":" + q.id) ? 1 : 2;
            });
        const quarterly = record?.kind === "american_concrete_quarterly" ? quarterlySummary(record) : null;
        quarterly?.openNumbers.forEach((n) => (markers[n - 1] = 2));
        const open = markers.filter((m) => m === 2).length;
        const complete = i.status === "completed";
        return {
          i,
          name,
          type,
          subtitle,
          markers,
          open,
          complete,
          displayDate: date(i.inspectionDate),
          Icon: templateIcon(template?.type),
        };
      });
  }, [inspections, templates, questionsByTemplate, work?.resolutions, resolveInspectionId, ownerFilter]);
  const schedules = useMemo(
    () =>
      (work?.schedules || [])
        .filter((s) => !ownerFilter || s.userId === ownerFilter)
        .map((s) => ({ ...s, due: nextDue(s, inspections, today) }))
        .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")),
    [work?.schedules, inspections, today, ownerFilter],
  );
  if (!currentUser) return null;
  const myTemplates = visibleInspectionTemplates(templates, currentUser);
  const owner = (id: number) => {
    const user = users.find((u) => u.id === id);
    return user?.company || user?.name || "";
  };
  const overdue = schedules.filter((s) => s.due && s.due < today);
  const drafts = rows.filter((r) => !r.complete);
  const open = rows.reduce((sum, r) => sum + r.open, 0);
  const incomplete = rows.some(
    (r) => !r.i.recordData && r.i.answers.length && !questionsByTemplate[r.i.templateId],
  );
  const tabs = [
    {
      name: "Overdue",
      count: work ? overdue.length : "–",
      icon: CalendarClock,
      tone: "text-red-700 bg-red-50",
    },
    { name: "In progress", count: drafts.length, icon: Clock3, tone: "text-blue-700 bg-blue-50" },
    {
      name: "Completed",
      count: rows.length - drafts.length,
      icon: CircleCheck,
      tone: "text-emerald-700 bg-emerald-50",
    },
    {
      name: "Open findings",
      count: !work || incomplete ? "–" : open,
      icon: Flag,
      tone: "text-amber-800 bg-amber-50",
    },
  ] as const;
  function choose(tab: Tab) {
    setFilter(tab === filter ? "All" : tab);
    setSearch("");
  }
  const matches = (...v: (string | undefined)[]) =>
    v.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const list = rows.filter(
    ({ i, name, type, complete, open, displayDate }) =>
      (filter === "All" ||
        (filter === "In progress" && !complete) ||
        (filter === "Completed" && complete) ||
        (filter === "Open findings" && open)) &&
      (!search ||
        matches(name, type, i.facilityName, i.inspectorName, i.inspectionDate, displayDate, owner(i.userId))),
  );
  const featured = filter === "All" && !search ? drafts[0] : null;
  const showSchedule = filter === "Overdue" || filter === "Schedule";
  const dueItems = (filter === "Overdue" ? overdue : schedules).filter((s) =>
    matches(s.facility, templates.find((t) => t.id === s.templateId)?.name, owner(s.userId), s.due || ""),
  );
  const shown = list.filter((r) => r !== featured);
  const details = (id: number, edit = false) => navigate("/inspection/" + id + (edit ? "/edit" : ""));
  // Keep the confirmation tied to the selected record if a refresh reorders the drafts.
  const target = deleteId === null ? undefined : rows.find(({ i }) => i.id === deleteId);
  const deleteDisabled = (id: number) => offline || isPending(id) || deleting;
  async function remove() {
    if (!target || deleteDisabled(target.i.id)) return;
    setDeleting(true);
    try {
      await deleteInspection(target.i.id);
      toast({ title: "Inspection deleted", description: target.name + " · " + target.displayDate });
    } catch {
      toast({ title: "Could not delete inspection", description: "Check your connection and try again.", variant: "destructive" });
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  }
  return (
    <Layout>
      <div className="space-y-2 min-[360px]:space-y-3 sm:space-y-5 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl min-[400px]:text-2xl sm:text-3xl font-bold tracking-tight">
              {admin ? "Inspections" : "My inspections"}
            </h1>
            {!admin && currentUser.company && (
              <p className="text-muted-foreground text-sm mt-0.5">{currentUser.company}</p>
            )}
          </div>
          <div className="flex min-w-0 gap-2 items-center flex-wrap">
            {admin && (
              <select
                aria-label="Filter by client"
                className="bg-card border rounded-lg h-11 px-3 text-sm max-w-[190px]"
                value={client}
                onChange={(e) => setClient(+e.target.value)}
              >
                <option value={0}>All clients</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.company || u.name} · {u.name}
                  </option>
                ))}
              </select>
            )}
            <Button aria-label="New inspection" onClick={() => setDialog("new")} className="px-3">
              <Plus />
              <span>
                New<span className="hidden min-[360px]:inline"> inspection</span>
              </span>
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          {tabs.map(({ name, count, icon: Icon, tone }) => (
            <button
              key={name}
              aria-pressed={filter === name}
              onClick={() => choose(name)}
              className={
                panel +
                " flex items-center gap-2 sm:gap-3 p-2 sm:p-4 text-left hover:border-primary " +
                (filter === name ? "ring-2 ring-primary" : "")
              }
            >
              <span className={"rounded-xl p-1.5 sm:p-2 shrink-0 " + tone}>
                <Icon size={20} />
              </span>
              <span className="flex flex-col">
                <b className="text-xl leading-tight tabular-nums">{count}</b>
                <span className="text-xs sm:text-sm text-muted-foreground">{name}</span>
              </span>
            </button>
          ))}
        </div>
        {(isError || incomplete) && (
          <p role="status" className="text-sm text-amber-800 dark:text-amber-200">
            Some schedules or finding counts are unavailable. Connect and refresh to update.
          </p>
        )}
        <div className="flex items-center justify-between flex-wrap gap-x-2 sm:gap-x-4">
          <button
            onClick={() => choose("Schedule")}
            className="text-sm font-semibold text-primary flex items-center gap-2 min-h-11"
          >
            <CalendarClock size={17} />
            {filter === "Schedule"
              ? "Back to inspections"
              : !work
                ? "Schedule"
                : !schedules.length
                  ? "No due dates set"
                  : overdue.length
                    ? "View schedule · " + overdue.length + " overdue"
                    : schedules[0]?.due
                      ? "Next due " + date(schedules[0].due)
                      : "View schedule"}
            <ChevronRight size={15} />
          </button>
          <button
            disabled={offline}
            className="inline-flex gap-2 items-center text-primary min-h-11 text-sm font-semibold disabled:opacity-50"
            onClick={() => setDialog("schedule")}
          >
            <CalendarPlus size={17} />
            Add due date
          </button>
        </div>
        {featured && (
          <section className={panel + " grid grid-cols-1 items-center gap-x-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-6"}>
            <div className="min-w-0">
              <div className="flex gap-2 flex-wrap items-center text-xs text-muted-foreground">
                <span className={blue}>
                  <Clock3 size={14} />
                  In progress
                </span>
                {featured.displayDate}
                {isPending(featured.i.id) && " · Pending sync"}
              </div>
              <h2 className="font-bold text-lg leading-tight sm:text-2xl mt-2">{featured.name}</h2>
              {featured.subtitle && <p className="text-sm text-muted-foreground">{featured.subtitle}</p>}
            </div>
            {featured.markers.length > 0 && (
              <div className="mt-3 sm:mt-4 sm:col-span-2">
                <div className="flex flex-wrap gap-2 justify-between items-center text-sm mb-2">
                  <span>
                    <b>
                      {featured.markers.filter(Boolean).length} of {featured.markers.length}
                    </b>{" "}
                    answered
                  </span>
                  {featured.open > 0 && (
                    <button onClick={() => details(featured.i.id)} className="-my-2.5 py-2.5 flex">
                      <span className={amber}>
                        <Flag size={14} />
                        {featured.open} open {featured.open === 1 ? "finding" : "findings"}
                      </span>
                    </button>
                  )}
                </div>
                <div
                  className="flex"
                  style={{ gap: `min(4px, ${40 / featured.markers.length}%)` }}
                  aria-hidden
                >
                  {featured.markers.map((m, n) => (
                    <div
                      key={n}
                      className={
                        "flex-1 rounded-sm h-2 " +
                        (m === 2 ? "bg-amber-500" : m === 1 ? "bg-blue-600" : "bg-secondary")
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2 sm:col-start-2 sm:row-start-1 sm:mt-0">
              <Button className="flex-1 sm:gap-6" onClick={() => details(featured.i.id, true)}>
                Resume <ArrowRight />
              </Button>
              <Button
                variant="outline"
                className="px-3 text-red-700 dark:text-red-300"
                aria-label={"Delete " + featured.name}
                aria-haspopup="dialog"
                disabled={deleteDisabled(featured.i.id)}
                onClick={() => setDeleteId(featured.i.id)}
              >
                <Trash2 /> Delete
              </Button>
            </div>
          </section>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-semibold text-lg">{filter === "All" ? "Recent inspections" : filter}</h2>
            {filter !== "All" && (
              <button
                onClick={() => choose("All")}
                className="flex gap-1 items-center text-sm text-primary min-h-11"
              >
                <X size={14} />
                Clear
              </button>
            )}
          </div>
          <label className="flex bg-card items-center gap-2 rounded-lg border sm:py-1 px-3 w-full sm:max-w-xs text-muted-foreground">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search inspections"
              className="bg-transparent w-full min-w-0 h-9 text-sm text-foreground"
              placeholder="Facility, report, inspector or date"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        <div className={panel + " divide-y overflow-hidden"}>
          {showSchedule
            ? dueItems.map((s) => {
                const t = templates.find((t) => t.id === s.templateId);
                const draft = drafts.find(
                  ({ i }) =>
                    i.userId === s.userId &&
                    i.templateId === s.templateId &&
                    siteKey(i.facilityName || "") === siteKey(s.facility),
                );
                return (
                  <div key={s.id} className="flex flex-wrap gap-3 items-center p-4">
                    <div className="flex-1 min-w-[145px] break-words">
                      <h3 className="font-semibold">{s.facility}</h3>
                      <p className="text-sm text-muted-foreground">
                        {t?.name} ·{" "}
                        {s.months === 1
                          ? "Monthly"
                          : s.months === 3
                            ? "Quarterly"
                            : s.months === 12
                              ? "Annually"
                              : "Once"}{" "}
                        {admin && owner(s.userId)}
                      </p>
                      <span className={s.due && s.due < today ? red : s.due ? blue : green}>
                        {s.due ? (s.due < today ? "Overdue · " : "Due ") + date(s.due) : "Completed"}
                      </span>
                    </div>
                    {s.due && draft ? (
                      <Button onClick={() => details(draft.i.id, true)}>Resume</Button>
                    ) : (
                      s.due &&
                      currentUser.id === s.userId &&
                      myTemplates.some((t) => t.id === s.templateId) && (
                        <Button
                          onClick={() => {
                            startAt(s.templateId, s.facility);
                            navigate("/inspection/new/" + s.templateId);
                          }}
                        >
                          Start
                        </Button>
                      )
                    )}
                    <button
                      disabled={offline}
                      className="p-3 min-w-11 min-h-11 text-muted-foreground hover:text-destructive"
                      aria-label={"Remove schedule for " + s.facility}
                      onClick={async () => {
                        if (
                          !confirm(
                            "Remove the schedule for " + s.facility + "? Saved inspections will remain.",
                          )
                        )
                          return;
                        try {
                          await changeWork("DELETE", "schedules/" + s.id);
                        } catch {
                          toast({ title: "Could not remove schedule", variant: "destructive" });
                        }
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                );
              })
            : (allRows ? shown : shown.slice(0, 8)).map(({ i, Icon, name, subtitle, open, complete, displayDate }) => (
                <div key={i.id} className="flex items-center px-2 sm:px-4 hover:bg-accent/40 [content-visibility:auto] [contain-intrinsic-block-size:auto_104px]">
                  <button
                    className="text-left flex-1 flex flex-wrap items-center min-w-0 gap-2 py-3 px-2 sm:gap-3 sm:py-4"
                    onClick={() => details(i.id, !complete && filter !== "Open findings")}
                  >
                    <span className="hidden sm:grid place-items-center w-10 h-10 rounded-xl text-primary bg-blue-50 dark:bg-blue-950">
                      <Icon size={21} />
                    </span>
                    <div className="flex-1 min-w-[145px] break-words">
                      <h3 className="font-semibold">{name}</h3>
                      {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
                      <p className="text-xs mt-1 text-muted-foreground">
                        {displayDate} · {i.inspectorName}
                        {admin && owner(i.userId) ? " · " + owner(i.userId) : ""}
                      </p>
                    </div>
                    <div className="flex gap-2 flex-wrap items-center">
                      {!!open && work && (
                        <span className={amber}>
                          <Flag size={13} />
                          {open} open {open === 1 ? "finding" : "findings"}
                        </span>
                      )}
                      <span className={complete ? green : blue}>
                        {complete ? <CircleCheck size={14} /> : <Clock3 size={14} />}
                        {complete ? "Completed" : "Resume"}
                      </span>
                      {isPending(i.id) && <span className={blue}>Pending sync</span>}
                    </div>
                    <ChevronRight className="hidden sm:block text-muted-foreground" size={16} />
                  </button>
                  <button
                    disabled={deleteDisabled(i.id)}
                    className="p-3 min-w-11 min-h-11 text-muted-foreground hover:text-destructive disabled:opacity-40"
                    aria-label={"Delete " + name}
                    aria-haspopup="dialog"
                    onClick={() => setDeleteId(i.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
          {!(showSchedule ? dueItems.length : shown.length) && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <ClipboardList className="mx-auto mb-2" />
              {search
                ? "No matches found."
                : showSchedule && !work
                  ? "Schedules unavailable"
                  : filter === "Overdue"
                    ? "No overdue inspections."
                    : filter === "Schedule"
                      ? "Add a due date to start tracking inspections."
                      : filter === "Open findings"
                        ? !work || incomplete
                          ? "Open finding count unavailable."
                          : "No open findings to display."
                        : featured
                          ? "No other inspections yet."
                          : "No inspections in this view."}
            </div>
          )}
        </div>
      </div>
      {target && (
        <AlertDialog open onOpenChange={(open) => { if (!open && !deleting) setDeleteId(null); }}>
          <AlertDialogContent className="app-dialog max-w-md rounded-xl bg-card p-5 [overflow-wrap:anywhere]">
            <AlertDialogTitle>Delete inspection?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <div className="rounded-lg bg-muted p-3">
                  <p className="font-semibold text-foreground">{target.name}</p>
                  <p className="mt-1">
                    {target.displayDate} · {target.i.inspectorName}
                    {admin && owner(target.i.userId) ? " · " + owner(target.i.userId) : ""}
                  </p>
                </div>
                <p>This permanently deletes this inspection and its responses. The checklist and other inspections will stay available.</p>
              </div>
            </AlertDialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <AlertDialogCancel className="mt-0" disabled={deleting}>Cancel</AlertDialogCancel>
              <Button variant="destructive" disabled={deleteDisabled(target.i.id)} onClick={remove}>
                <Trash2 /> {deleting ? "Deleting…" : "Delete inspection"}
              </Button>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {dialog && <WorkDialog schedule={dialog === "schedule"} onClose={() => setDialog(null)} />}
    </Layout>
  );
}
