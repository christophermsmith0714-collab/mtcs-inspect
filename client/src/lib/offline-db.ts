// Only inspection data belongs here. The service worker never caches an API
// response, and the bearer token never leaves sessionStorage.
const table = "workspace";
let connected: Promise<IDBDatabase> | undefined;

function database() {
  if (!connected) {
    connected = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mtcs-inspect", 1);
      request.onupgradeneeded = () => request.result.createObjectStore(table);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connected = undefined; };
        resolve(db);
      };
    });
    connected.catch(() => { connected = undefined; });
  }
  return connected;
}

function range(prefix: string) {
  return IDBKeyRange.bound(prefix, prefix + "\uffff");
}

export function accountKey(user: { id: number; email: string; role: string }) {
  return [user.id, user.role, encodeURIComponent(user.email.trim().toLowerCase()), ""].join(":");
}

export class OfflineDatabase {
  constructor(private readonly prefix: string) {}

  private async transact<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => () => T) {
    const db = await database();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(table, mode);
      tx.onabort = () => reject(tx.error ?? new Error("Device storage is unavailable."));
      const getResult = fn(tx.objectStore(table));
      // Success means the transaction committed, not just the individual put.
      tx.oncomplete = () => resolve(getResult());
    });
  }

  read<T>(key: string): Promise<T | undefined> {
    return this.transact("readonly", s => {
      const request = s.get(this.prefix + key);
      return () => request.result;
    });
  }

  all<T>(group: string): Promise<T[]> {
    return this.transact("readonly", s => {
      const request = s.getAll(range(this.prefix + group));
      return () => request.result;
    });
  }

  put(key: string, data: unknown) {
    return this.transact("readwrite", s => {
      s.put(data, this.prefix + key);
      return () => {};
    });
  }

  // Commit the template list and changed question sets together. Individual
  // question keys remain compatible with older offline installs.
  saveTemplates(templates: unknown[], questions: { id: number; rows: unknown[] }[]) {
    return this.transact("readwrite", s => {
      s.put(templates, this.prefix + "cache:templates");
      for (const entry of questions) s.put(entry, this.prefix + "cache:questions:" + entry.id);
      return () => {};
    });
  }

  // Each inspection gets its own row so saving one photo never has to rewrite
  // the entire history. Replace the server snapshot without touching outbox rows.
  replace(group: string, values: Array<{ id: number }>) {
    return this.transact("readwrite", s => {
      s.delete(range(this.prefix + group));
      for (const value of values) s.put(value, this.prefix + group + value.id);
      return () => {};
    });
  }

  remove(key: string) {
    return this.transact("readwrite", s => {
      s.delete(this.prefix + key);
      return () => {};
    });
  }

  clearCache() {
    return this.transact("readwrite", s => {
      s.delete(range(this.prefix + "cache:"));
      return () => {};
    });
  }

  acknowledge(id: number, revision: string, record: {id: number}) {
    return this.transact("readwrite", s => {
      const key = this.prefix + "outbox:" + id;
      const request = s.get(key);
      let accepted = false;
      request.onsuccess = () => {
        // Another save may have finished during this upload, including in
        // another browser tab. Only remove the exact version just uploaded.
        if (request.result?.revision !== revision) return;
        s.put(record, this.prefix + "cache:inspection:" + record.id);
        if (id < 0) s.put({ id, serverId: record.id }, this.prefix + "cache:alias:" + id);
        s.delete(key);
        accepted = true;
      };
      return () => accepted;
    });
  }
}
