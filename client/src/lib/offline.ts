import { replaceEqualDeep } from "@tanstack/react-query";
import type { Question, Template } from "./data";
import { setTemplateCache } from "./data";
import type { Inspection, User } from "./store";
import { OfflineDatabase, accountKey } from "./offline-db";
import { stage, upload, withPending, type NewDraft, type Pending } from "./offline-sync";
import { apiRequest, getAuthToken, queryClient, RequestError, setQuestionCache } from "./queryClient";
import { workQuery } from "./work-query";
import type { Work } from "@shared/work";

type TemplateDownload = { templates: Template[]; questions: { id: number; rows: Question[] }[] };

const offlineWarning = "Offline storage is unavailable. Reconnect before leaving this screen.";
const loginWarning = "Sign out and sign back in to sync. Your queued inspections will stay on this device.";
const cache = "cache:inspection:";
const outbox = "outbox:";

function networkFailure(err: unknown) {
  return err instanceof TypeError || (err instanceof Error && err.name === "AbortError");
}

function cleanInspection(record: Inspection): Inspection {
  // API responses also carry a legacy JSON copy of every photo. Keep one copy.
  return { ...record, answers: (record.answers ?? []).map(({ questionId, answer, comments, photos }) =>
    ({ questionId, answer, comments: comments || "", photos: photos || [] })) };
}

export class FieldWorkspace {
  private readonly db: OfflineDatabase;
  private readonly token: string | null;
  private readonly scope: string;
  private active = true;
  private sessionExpired = false;
  private durable = true;
  private writes: Promise<unknown> = Promise.resolve();
  private syncingTask: Promise<void> | null = null;
  private aliases = new Map<number, number>();
  private pending = new Map<number, Pending>();
  private changeNumber = 0;
  private interval?: number;
  private cacheError: string | null = null;
  private syncMessage: string | null = null;
  private questionError: string | null = null;
  private reconnecting = false;

  ready = false;
  offline = !navigator.onLine;
  templates: Template[] = [];
  questionsByTemplate: Record<number, Question[]> = {};
  inspections: Inspection[] = [];
  get syncing() { return this.syncingTask !== null; }
  get pendingCount() { return this.pending.size; }
  get syncError() { return this.syncMessage || this.cacheError || this.questionError; }

  constructor(readonly user: User, private readonly notify: () => void) {
    this.token = getAuthToken();
    this.scope = accountKey(user);
    this.db = new OfflineDatabase(this.scope);
  }

  private emit = () => { if (this.active) this.notify(); };
  private assertSession() {
    if (!this.active || this.token !== getAuthToken()) throw new Error("Account changed.");
    if (!this.token || this.sessionExpired) throw new RequestError(401, loginWarning);
  }

  private send = async (method: string, url: string, body?: unknown) => {
    this.assertSession();
    const response = await apiRequest(method, url, body, method === "GET" ? 12000 : 60000);
    this.assertSession();
    if (response.status === 401) {
      this.sessionExpired = true;
      throw new RequestError(401, loginWarning);
    }
    if (!response.ok) throw new RequestError(response.status, "This account cannot access the record.");
    return response;
  };

  private failed(err: unknown) {
    if (networkFailure(err)) {
      this.offline = true;
      this.syncMessage = null;
    } else if (err instanceof RequestError && err.status === 401) {
      this.syncMessage = loginWarning;
    } else {
      const reason = err instanceof Error ? err.message : "Request failed.";
      this.syncMessage = this.pendingCount ? "Upload paused. " + reason : reason;
    }
    this.emit();
  }

  private async cacheWrite(op: () => Promise<void>) {
    if (!this.active || !this.durable) return;
    try { await op(); }
    catch { this.cacheError = offlineWarning; this.emit(); }
  }

  private writeQuestions = async (id: number, rows: Question[]) => {
    if (!this.active) return;
    const prior = this.questionsByTemplate[id];
    if (prior && replaceEqualDeep(prior, rows) === prior) return;
    this.questionsByTemplate = { ...this.questionsByTemplate, [id]: rows };
    this.emit();
    await this.cacheWrite(() => this.db.put("cache:questions:" + id, {id, rows}));
  };

  async start() {
    setQuestionCache({ read: id => this.questionsByTemplate[id], write: this.writeQuestions });
    try {
      const [templates, questions, records, drafts, aliases, work] = await Promise.all([
        this.db.read<Template[]>("cache:templates"),
        this.db.all<{id:number;rows:Question[]}>("cache:questions:"),
        this.db.all<Inspection>(cache),
        this.db.all<Pending>(outbox),
        this.db.all<{id:number;serverId:number}>("cache:alias:"),
        this.db.read<Work>("cache:work"),
      ]);
      if (!this.active) return;
      this.templates = templates ?? [];
      setTemplateCache(this.templates);
      this.questionsByTemplate = Object.fromEntries(questions.map(q => [q.id, q.rows]));
      this.pending = new Map(drafts.map(d => [d.record.id, d]));
      this.aliases = new Map(aliases.map(a => [a.id, a.serverId]));
      this.inspections = withPending(records, drafts);
      // Paint the saved counts alongside the saved inspections. The dashboard
      // shares this request so it doesn't have to fetch work after mounting.
      const options = workQuery(this.scope, this.offline || !this.token, this.pendingCount);
      if (work) queryClient.setQueryData(options.queryKey, work, { updatedAt: 1 });
      if (this.token && navigator.onLine && !this.pendingCount) void queryClient.prefetchQuery(options);
    } catch {
      this.durable = false;
      this.cacheError = offlineWarning;
    }
    if (!this.active) return;
    window.addEventListener("online", this.reconnect);
    window.addEventListener("offline", this.disconnected);
    window.addEventListener("focus", this.retry);
    this.interval = window.setInterval(this.retry, 30000);
    if (this.token && navigator.onLine) {
      // A warm start can use local drafts immediately while a poor link recovers.
      const refresh = this.refresh();
      if (!this.templates.length) await refresh;
    } else if (!this.token) {
      this.offline = true;
      this.syncMessage = loginWarning;
    }
    this.ready = true;
    this.emit();
  }

  private refresh = async () => {
    if (this.reconnecting || !this.active || this.sessionExpired || !this.token) return;
    this.reconnecting = true;
    try {
      if (this.offline) {
        this.offline = false;
        this.emit();
      }
      await Promise.all([this.loadTemplates(), this.loadInspections()]);
      if (this.active && !this.offline && (this.pendingCount || this.syncMessage)) await this.syncNow();
    } catch (error) {
      this.failed(error);
    } finally {
      this.reconnecting = false;
    }
  };
  private disconnected = () => { this.offline = true; this.emit(); };
  private reconnect = () => { void this.refresh(); };
  private retry = () => {
    if (!navigator.onLine || !this.active || this.sessionExpired || !this.token) return;
    if (this.offline || this.questionError) this.reconnect();
    else if (this.pendingCount && !this.syncing) void this.syncNow().catch(() => {});
  };

  loadTemplates = async () => {
    try {
      const data: TemplateDownload = await (await this.send("GET", "/api/templates?includeQuestions=true")).json();
      if (!this.active) return;
      const templates = replaceEqualDeep(this.templates, data.templates);
      const changed = data.questions.filter(({ id, rows }) => {
        const prior = this.questionsByTemplate[id];
        return !prior || replaceEqualDeep(prior, rows) !== prior;
      });
      // Share the fresh download with the editor and completed report.
      for (const { id, rows } of data.questions) {
        queryClient.setQueryData(["/api/templates/" + id + "/questions"], rows);
      }
      const updateTemplates = templates !== this.templates;
      if (!updateTemplates && !changed.length && !this.questionError && !this.cacheError) return;
      this.templates = templates;
      setTemplateCache(templates);
      if (changed.length) {
        const next = { ...this.questionsByTemplate };
        for (const { id, rows } of changed) next[id] = rows;
        this.questionsByTemplate = next;
      }
      this.questionError = null;
      this.emit();
      await this.cacheWrite(() => this.db.saveTemplates(templates, this.cacheError ? data.questions : changed));
    } catch (err) {
      if (!networkFailure(err) && !this.sessionExpired) this.questionError = "Could not refresh the checklists.";
      this.failed(err);
    }
  };

  loadInspections = async () => {
    const start = this.changeNumber;
    try {
      const rows: Inspection[] = await (await this.send("GET", "/api/inspections?includeAnswers=true")).json();
      // A delayed refresh cannot replace an acknowledged save or delete.
      if (!this.active || start !== this.changeNumber) return;
      const records = rows.map(cleanInspection);
      // IndexedDB returns keys in a different order from the API. Avoid repainting
      // the dashboard or rewriting the photo history when nothing has changed.
      if (!this.pendingCount && !this.cacheError && records.length === this.inspections.length) {
        const previous = new Map(this.inspections.map(record => [record.id, record]));
        if (records.every(record => {
          const prior = previous.get(record.id);
          return prior && replaceEqualDeep(prior, record) === prior;
        })) return;
      }
      this.inspections = withPending(records, [...this.pending.values()]);
      this.emit();
      await this.cacheWrite(() => this.db.replace(cache, records));
    } catch (err) { this.failed(err); }
  };

  resolveInspectionId = (id: number) => this.aliases.get(id) ?? id;
  getInspection = (id: number) => this.inspections.find(r => r.id === this.resolveInspectionId(id));
  isPending = (id: number) => this.pending.has(this.resolveInspectionId(id));

  private serial<T>(job: () => Promise<T>) {
    const task = this.writes.then(job, job);
    this.writes = task.catch(() => {});
    return task;
  }

  private queue = (id: number | null | undefined, changes: Partial<Inspection>) => this.serial(async () => {
    if (!this.active) throw new Error("Sign in before saving.");
    const before = id ? this.getInspection(id) : undefined;
    if (id && !before) throw new Error("Inspection not found.");
    const entry = stage(before, changes, before ? this.pending.get(before.id) : undefined);
    const localId = entry.record.id;
    if (!this.durable) {
      // Private browsing or blocked storage must never produce a false offline save.
      const saved = await upload(entry, this.send);
      this.changeNumber++;
      this.inspections = [saved, ...this.inspections.filter(r => r.id !== localId && r.id !== saved.id)];
      this.emit();
      return saved;
    }
    try {
      await this.db.put(outbox + localId, entry);
    } catch {
      throw new Error("Not saved. Device storage is full or unavailable. Free space, then try again.");
    }
    this.pending.set(localId, entry);
    this.inspections = withPending(this.inspections, [entry]);
    this.emit();
    if (navigator.onLine && !this.offline && !this.sessionExpired && this.token)
      void this.syncNow().catch(() => {});
    return entry.record;
  });

  saveInspection = (data: NewDraft) => {
    const { id, ...changes } = data;
    return this.queue(id, changes);
  };

  // Legacy operations return a server ID online, but work with a temporary ID
  // when coverage drops. Device saves remain available on a retriable error.
  private async waitForUpload(record: Inspection) {
    if (!this.offline && this.token && this.isPending(record.id)) {
      try { await this.syncNow(); }
      catch (err) { if (this.isPending(record.id) && !networkFailure(err)) throw err; }
    }
    return this.getInspection(record.id) ?? record;
  }
  addInspection = async (data: Omit<Inspection, "id" | "createdAt" | "answers">) =>
    this.waitForUpload(await this.queue(null, data));
  updateInspection = async (id: number, data: Partial<Inspection>) => {
    await this.waitForUpload(await this.queue(id, data));
  };
  saveAnswers = async (id: number, answers: Inspection["answers"]) => {
    await this.waitForUpload(await this.queue(id, { answers }));
  };
  deleteInspection = async (id: number) => {
    if (this.offline || !navigator.onLine) throw new Error("Reconnect before deleting an inspection.");
    if (this.isPending(id)) await this.syncNow();
    const savedId = this.resolveInspectionId(id);
    await this.send("DELETE", "/api/inspections/" + savedId);
    this.changeNumber++;
    this.inspections = this.inspections.filter(r => r.id !== savedId);
    this.emit();
    await this.cacheWrite(() => this.db.remove(cache + savedId));
  };

  private flush = async () => {
    await this.writes;
    if (!navigator.onLine) {
      this.disconnected();
      throw new TypeError("Reconnect to upload changes.");
    }
    this.assertSession();
    if (!this.pendingCount && this.offline) await this.send("GET", "/api/auth/me");
    this.offline = false;
    const attempted = new Set<string>();
    let error: unknown;
    while (this.active) {
      const next = [...this.pending.values()].find(item => !attempted.has(item.revision));
      if (!next) break;
      attempted.add(next.revision);
      const id = next.record.id;
      try {
        const latest = await this.db.read<Pending>(outbox + id);
        if (latest?.revision !== next.revision) {
          // A second tab has already synced this record, or queued newer data.
          await this.serial(async () => {
            if (this.pending.get(id)?.revision !== next.revision) return;
            if (latest) {
              this.pending.set(id, latest);
              this.inspections = withPending(this.inspections, [latest]);
            } else {
              const alias = await this.db.read<{serverId:number}>("cache:alias:" + id);
              if (alias) this.aliases.set(id, alias.serverId);
              const synced = await this.db.read<Inspection>(cache + this.resolveInspectionId(id));
              this.pending.delete(id);
              this.inspections = this.inspections.filter(r => r.id !== id && r.id !== synced?.id);
              if (synced) this.inspections = [synced, ...this.inspections];
            }
          });
          continue;
        }
        const saved = await upload(next, this.send);
        this.assertSession();
        await this.serial(async () => {
          if (this.pending.get(id)?.revision !== next.revision) return;
          if (!await this.db.acknowledge(id, next.revision, saved)) return;
          this.changeNumber++;
          if (id < 0) this.aliases.set(id, saved.id);
          this.pending.delete(id);
          this.inspections = [saved, ...this.inspections.filter(r => r.id !== id && r.id !== saved.id)];
          this.emit();
        });
      } catch (err) {
        if (networkFailure(err) || this.sessionExpired || !this.active) throw err;
        // Permit unrelated drafts to upload even when a record is invalid.
        error = err;
      }
    }
    if (error && this.pendingCount) throw error;
    this.syncMessage = null;
  };

  syncNow = (): Promise<void> => {
    if (this.syncingTask) return this.syncingTask;
    const task = navigator.locks
      ? navigator.locks.request("mtcs-upload-" + this.scope, this.flush)
      : this.flush();
    this.syncingTask = task.catch(err => { this.failed(err); throw err; })
      .finally(() => { this.syncingTask = null; this.emit(); });
    this.emit();
    return this.syncingTask;
  };

  async signOut() {
    await this.writes;
    this.stop();
    await this.db.clearCache().catch(() => {});
  }

  stop() {
    this.active = false;
    window.clearInterval(this.interval);
    window.removeEventListener("focus", this.retry);
    window.removeEventListener("online", this.reconnect);
    window.removeEventListener("offline", this.disconnected);
    setQuestionCache(null);
    setTemplateCache([]);
  }
}
