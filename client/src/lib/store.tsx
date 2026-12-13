import { createContext, useContext, useState, useEffect, useMemo, useReducer, type ReactNode } from "react";
import { apiRequest, queryClient, getAuthToken, setAuthToken, saveUserToSession, loadUserFromSession } from "./queryClient";
import { type Answer, type Question, type Template } from "./data";
import { FieldWorkspace } from "./offline";
import type { NewDraft } from "./offline-sync";
import type { OperationalRecord } from "@shared/operational-records";

export type User = {
  id: number;
  name: string;
  email: string;
  company: string;
  role: "admin" | "client";
  subscriptionStatus: "active" | "inactive";
  assignedTemplates: number[];
};

export type Inspection = {
  id: number;
  userId: number;
  templateId: number;
  facilityName: string;
  facilityAddress: string;
  inspectorName: string;
  inspectionDate: string;
  status: "in_progress" | "completed";
  generalComments: string;
  inspectionName?: string;
  recordData?: OperationalRecord | null;
  clientKey?: string | null;
  completedAt?: string | null;
  createdAt: string;
  answers: Answer[];
};

type StoreType = {
  // Auth
  currentUser: User | null;
  authReady: boolean;         // true once we've attempted to restore session
  inspectionsReady: boolean;
  login: (email: string, password: string, trustedDevice?: boolean) => Promise<User | null>;
  logout: () => Promise<void>;

  offline: boolean;
  pendingCount: number;
  syncing: boolean;
  syncError: string | null;
  syncNow: () => Promise<void>;
  isPending: (id: number) => boolean;
  resolveInspectionId: (id: number) => number;
  saveInspection: (draft: NewDraft) => Promise<Inspection>;
  questionsByTemplate: Record<number, Question[]>;

  // Templates (from DB)
  templates: Template[];
  loadTemplates: () => Promise<void>;

  // Users (admin)
  users: User[];
  setUsers: (users: User[]) => void;
  loadUsers: () => Promise<void>;

  // Inspections
  inspections: Inspection[];
  loadInspections: () => Promise<void>;
  addInspection: (insp: Omit<Inspection, "id" | "createdAt" | "answers">) => Promise<Inspection>;
  updateInspection: (id: number, data: Partial<Inspection>) => Promise<void>;
  saveAnswers: (inspectionId: number, answers: Answer[]) => Promise<void>;
  deleteInspection: (id: number) => Promise<void>;
  getInspection: (id: number) => Inspection | undefined;
};


const Store = createContext<StoreType>(null!);
const rememberedProfile = "mtcs_trusted_profile";
const signedOut = "mtcs_signed_out";
const maxAge = 8 * 60 * 60 * 1000;

function safeUser(raw: User): User {
  // Explicit allowlist, including when recovering old sessionStorage data.
  const { id, email, role, company, name, subscriptionStatus, assignedTemplates } = raw;
  return { id, email, role, company, name, subscriptionStatus,
    assignedTemplates: typeof assignedTemplates === "string" ? JSON.parse(assignedTemplates || "[]") : assignedTemplates ?? [] };
}

function readProfile(): User | null {
  try {
    const value = JSON.parse(localStorage.getItem(rememberedProfile) || "null");
    if (value?.user && value.expires > Date.now()) return safeUser(value.user);
    localStorage.removeItem(rememberedProfile);
  } catch { /* Private browsing can disable localStorage. */ }
  return null;
}

function resetSession() {
  setAuthToken(null);
  saveUserToSession(null);
  queryClient.clear();
}

const missing = async (): Promise<never> => { throw new Error("Sign in to continue."); };
const noop = async () => {};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [, changed] = useReducer(n => n + 1, 0);
  const workspace = useMemo(() => currentUser ? new FieldWorkspace(currentUser, changed) : null, [currentUser]);

  useEffect(() => {
    let active = true;
    async function restore() {
      const prior = loadUserFromSession();
      if (!prior || !getAuthToken()) {
        // A trusted device can reopen the app without coverage. This is an
        // offline-only profile, never a substitute for a server session.
        if (!navigator.onLine) setCurrentUser(readProfile());
        return;
      }
      try {
        const response = await apiRequest("GET", "/api/auth/me", undefined, 7000);
        if (!active) return;
        if (response.ok) {
          const user = safeUser(await response.json());
          saveUserToSession(user);
          setCurrentUser(user);
        } else {
          resetSession();
          try { localStorage.removeItem(rememberedProfile); } catch {}
        }
      } catch {
        if (active) setCurrentUser(safeUser(prior));
      }
    }
    void restore().finally(() => { if (active) setAuthReady(true); });
    return () => { active = false; };
  }, []);

  async function login(email: string, password: string, trustedDevice = false) {
    const res = await apiRequest("POST", "/api/auth/login", { email, password });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Invalid credentials");
    }
    const result = await res.json();
    const user = safeUser(result.user);
    setAuthToken(result.token);
    saveUserToSession(user);
    try {
      localStorage.removeItem(rememberedProfile);
      if (trustedDevice) localStorage.setItem(rememberedProfile, JSON.stringify({user, expires: Date.now() + maxAge}));
    } catch { /* Session-only sign-in remains available. */ }
    setCurrentUser(user);
    return user;
  }

  async function logout() {
    if (workspace?.pendingCount && !window.confirm(
      "Some inspections haven't uploaded yet. They will remain on this device until you sign back in to this account and sync. Sign out?"
    )) return;
    if (getAuthToken() && navigator.onLine) {
      // Capture this tab's bearer token before clearing it locally.
      void apiRequest("POST", "/api/auth/logout", undefined, 5000).catch(() => {});
    }
    try {
      localStorage.removeItem(rememberedProfile);
      localStorage.setItem(signedOut, JSON.stringify({id: currentUser?.id, time: Date.now()}));
    } catch {}
    const stopped = workspace?.signOut();
    resetSession();
    setCurrentUser(null);
    setUsers([]);
    await stopped;
  }

  const loadUsers = async () => {
    if (!currentUser || currentUser.role !== "admin" || !getAuthToken()) return;
    const token = getAuthToken();
    try {
      const res = await apiRequest("GET", "/api/users");
      if (!res.ok) return;
      const list: User[] = await res.json();
      if (token === getAuthToken()) setUsers(list.map(safeUser));
    } catch { /* Client administration is online-only. */ }
  };

  useEffect(() => {
    if (!workspace) return;
    void workspace.start();
    void loadUsers();
    function endOtherSession(event: StorageEvent) {
      if (event.key !== signedOut || !event.newValue) return;
      if (JSON.parse(event.newValue).id !== currentUser?.id) return;
      resetSession();
      setUsers([]);
      setCurrentUser(null);
    }
    window.addEventListener("storage", endOtherSession);
    return () => {
      workspace.stop();
      window.removeEventListener("storage", endOtherSession);
    };
  }, [workspace]);

  return (
    <Store.Provider value={{
      currentUser, authReady, inspectionsReady: workspace?.ready ?? false, login, logout,
      users, setUsers, loadUsers,
      offline: workspace?.offline ?? !navigator.onLine,
      syncing: workspace?.syncing ?? false,
      pendingCount: workspace?.pendingCount ?? 0,
      syncError: workspace?.syncError ?? null,
      questionsByTemplate: workspace?.questionsByTemplate ?? {},
      templates: workspace?.templates ?? [],
      inspections: workspace?.inspections ?? [],
      loadTemplates: workspace?.loadTemplates ?? noop,
      loadInspections: workspace?.loadInspections ?? noop,
      syncNow: workspace?.syncNow ?? missing,
      getInspection: workspace?.getInspection ?? (() => undefined),
      isPending: workspace?.isPending ?? (() => false),
      resolveInspectionId: workspace?.resolveInspectionId ?? (id => id),
      saveInspection: workspace?.saveInspection ?? missing,
      addInspection: workspace?.addInspection ?? missing,
      updateInspection: workspace?.updateInspection ?? missing,
      saveAnswers: workspace?.saveAnswers ?? missing,
      deleteInspection: workspace?.deleteInspection ?? missing,
    }}>
      {children}
    </Store.Provider>
  );
}

export function useStore() {
  return useContext(Store);
}
