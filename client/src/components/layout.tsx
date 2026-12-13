import { useState } from "react";
import { Link } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import {
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Users,
  Menu,
  ClipboardList,
  Settings,
  Droplets,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export default function Layout({ children, title }: { children: React.ReactNode; title?: string }) {
  const { currentUser, logout, offline, pendingCount, syncError, syncing, syncNow } = useStore();
  const [location] = useHashLocation();
  const [open, setOpen] = useState(false);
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
      className="flex items-center gap-2 text-xl font-bold tracking-tight text-white"
      onClick={() => setOpen(false)}
    >
      <ClipboardCheck className="text-blue-200 w-6 h-6" />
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
  const sidebar = (
    <aside className="flex flex-col h-full w-64 bg-[#182f59] text-white p-4">
      <div className="pl-2 pt-2 pb-6">
        {mark}
        <p className="mt-3 text-xs text-blue-100/85">Midwest Training &amp; Consulting Services</p>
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
      <div className="mt-auto pt-5">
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
    <div className="flex h-[100dvh] bg-background overflow-hidden">
      <div className="hidden md:block shrink-0 overflow-y-auto bg-[#182f59]">{sidebar}</div>
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 mobile-header-safe flex items-center px-4 justify-between bg-[#182f59] text-white">
        {mark}
        <button className="w-11 h-11 grid place-items-center" aria-label="Open menu" onClick={() => setOpen(true)}>
          <Menu size={23} />
        </button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="p-0 w-64 overflow-y-auto border-none bg-[#182f59] text-white">
          <SheetTitle className="sr-only">Main menu</SheetTitle>
          {sidebar}
        </SheetContent>
      </Sheet>
      <main className="flex-1 min-w-0 overflow-y-auto main-content-safe">
        {(offline || pendingCount > 0 || syncError || syncing) && (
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
            <span className="flex-1 break-words">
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
