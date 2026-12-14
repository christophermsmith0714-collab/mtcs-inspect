import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import {
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Users,
  Menu,
  X,
  ClipboardList,
  Settings,
  Droplets,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export default function Layout({ children, title }: { children: React.ReactNode; title?: string }) {
  const { currentUser, logout, offline, pendingCount, syncError, syncing, syncNow } = useStore();
  const [location] = useHashLocation();
  const [open, setOpen] = useState(false);
  // Fast autosaves already have an inline status. Don't move the questions
  // under the inspector's finger on every response.
  const uploading = pendingCount > 0 || syncing;
  const [slowUpload, setSlowUpload] = useState(false);
  useEffect(() => {
    if (!uploading) {
      setSlowUpload(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowUpload(true), 1000);
    return () => window.clearTimeout(timer);
  }, [uploading]);
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnRotate = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnRotate);
    return () => desktop.removeEventListener("change", closeOnRotate);
  }, [open]);
  if (!currentUser) return null;
  const nav = [
    { path: "/dashboard", label: "Inspections", icon: LayoutDashboard },
    ...(currentUser.role === "admin"
      ? [
          { path: "/admin", label: "Clients", icon: Users },
          { path: "/checklists", label: "Checklists", icon: ClipboardList },
        ]
      : []),
    { path: "/stormwater", label: "Annual stormwater", icon: Droplets },
    { path: "/settings", label: "Settings", icon: Settings },
  ];
  const mark = (
    <Link
      href="/dashboard"
      className="flex min-w-0 items-center gap-2 text-xl font-bold tracking-tight text-white"
      onClick={() => setOpen(false)}
    >
      <ClipboardCheck className="shrink-0 text-blue-200 w-6 h-6" />
      <span>
        MTCS <span className="text-blue-200 font-medium">Inspect</span>
      </span>
    </Link>
  );
  const status = offline
    ? "Offline"
    : syncError
      ? "Sync needs attention"
      : syncing
        ? "Syncing…"
        : pendingCount
          ? "Waiting to sync"
          : "Online";
  const sidebar = (mobile: boolean) => (
    <aside className="flex h-full flex-col overflow-y-auto overscroll-contain text-white p-4">
      <div className="pl-2 pb-5 md:pt-2 md:pb-6">
        <div className="flex items-center justify-between gap-2">
          {mark}
          {mobile && (
            <SheetClose aria-label="Close menu" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-white/10">
              <X size={22} />
            </SheetClose>
          )}
        </div>
        <p className="mt-1 md:mt-3 text-xs text-blue-100/85">Midwest Training &amp; Consulting Services</p>
      </div>
      <nav className="space-y-1 border-t border-white/15 pt-5">
        {nav.map(({ path, label, icon: Icon }) => {
          const active =
            location.startsWith(path) ||
            (path === "/dashboard" && (location === "/" || location.startsWith("/inspection/")));
          return (
            <Link
              key={path}
              href={path}
              aria-current={active ? "page" : undefined}
              onClick={() => setOpen(false)}
              className={
                "flex items-center gap-3 py-3 px-3 rounded-lg text-sm font-medium " +
                (active ? "bg-[#295698] text-white" : "text-blue-100 hover:bg-white/10")
              }
            >
              <Icon size={19} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto min-w-0 pt-5">
        <div className="flex gap-2 items-center px-2 text-sm text-blue-100 mb-4">
          {offline ? <CloudOff size={17} /> : syncError ? <AlertCircle size={17} /> : <Cloud size={17} />}
          {status}
        </div>
        <div className="border-t border-white/15 py-4 px-2 text-sm">
          <div className="font-semibold truncate">{currentUser.name}</div>
          <div className="text-blue-200 truncate">{currentUser.company}</div>
          <div className="mt-1 text-xs text-blue-100">
            {currentUser.role === "admin" ? "Administrator" : "Client"} ·{" "}
            {currentUser.subscriptionStatus === "active" ? "Active" : "Inactive"}
          </div>
        </div>
        <button
          onClick={logout}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-3 hover:bg-white/10 text-sm"
        >
          <LogOut size={17} /> Sign out
        </button>
      </div>
    </aside>
  );
  return (
    <div className="app-frame relative flex flex-col md:flex-row bg-background">
      <div className="app-navigation hidden md:block w-64 shrink-0">{sidebar(false)}</div>
      <Sheet open={open} onOpenChange={setOpen}>
        <header className="md:hidden mobile-header-safe flex shrink-0 items-center justify-between text-white">
          {mark}
          <SheetTrigger asChild>
            <button className="w-11 h-11 shrink-0 grid place-items-center" aria-label="Open menu">
              <Menu size={23} />
            </button>
          </SheetTrigger>
        </header>
        <SheetContent
          side="left"
          contained
          showCloseButton={false}
          aria-describedby={undefined}
          className="app-navigation p-0 w-[min(20rem,88%)] border-none text-white"
        >
          <SheetTitle className="sr-only">Main menu</SheetTitle>
          {sidebar(true)}
        </SheetContent>
      </Sheet>
      <main className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain main-content-safe">
        {(offline || syncError || (uploading && slowUpload)) && (
          <div
            role="status"
            className={
              "flex items-center gap-3 px-4 py-2 text-sm " +
              (offline || syncError ? "bg-amber-100 text-amber-950" : "bg-blue-50 text-blue-950")
            }
          >
            {offline ? (
              <CloudOff className="shrink-0" size={19} />
            ) : (
              <RefreshCw size={17} className={syncing ? "animate-spin shrink-0" : "shrink-0"} />
            )}
            <span className="min-w-0 flex-1 break-words">
              {status}
              {pendingCount > 0 ? " · " + pendingCount + " pending" : ""}
              {syncError
                ? " · " + syncError
                : offline
                  ? " · Keep working on this device. Reports require a connection."
                  : ""}
            </span>
            {!offline && !syncing && (
              <button className="font-semibold underline shrink-0 py-2" onClick={() => syncNow().catch(() => {})}>
                Retry sync
              </button>
            )}
          </div>
        )}
        <div className="mx-auto max-w-[1240px] p-4 sm:p-6 lg:p-8">
          {title && <h1 className="font-bold tracking-tight text-2xl mb-5">{title}</h1>}
          {children}
        </div>
      </main>
    </div>
  );
}
