import { useState } from "react";
import { Switch, Route, Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { StoreProvider, useStore } from "@/lib/store";
import LoginPage from "@/pages/login";
import DashboardPage from "@/pages/dashboard";
import InspectionFormPage from "@/pages/inspection-form";
import InspectionDetailPage from "@/pages/inspection-detail";
import AdminPage from "@/pages/admin";
import ChecklistsPage from "@/pages/checklists";
import ChecklistBuilderPage from "@/pages/checklist-builder";
import SettingsPage from "@/pages/settings";
import StormwaterFormPage from "@/pages/stormwater-form";
import { Loader2 } from "lucide-react";
import OperationalRecordPage from "@/pages/operational-record";
import { isRecordType } from "@shared/operational-records";

export type AppUser = {
  id: number;
  name: string;
  email: string;
  company?: string;
  role: string;
  subscriptionStatus: string;
};

// Stable route components preserve the form when saving updates the store.
function NewInspectionRoute({ params }: { params: { templateId: string } }) {
  const { templates } = useStore();
  const template = templates.find(item => item.id === Number(params.templateId));
  if (!templates.length) return <Loader2 className="m-8 animate-spin" />;
  if (template && isRecordType(template.type)) return <OperationalRecordPage key={params.templateId} templateId={template.id} inspectionId={null} kind={template.type} />;
  return <InspectionFormPage key={params.templateId} templateId={Number(params.templateId)} inspectionId={null} />;
}
function EditInspectionRoute({ params }: { params: { id: string } }) {
  const { getInspection } = useStore();
  const inspection = getInspection(Number(params.id));
  if (inspection?.recordData) return <OperationalRecordPage key={params.id} templateId={inspection.templateId} inspectionId={inspection.id} kind={inspection.recordData.kind} />;
  return <InspectionFormPage key={params.id} templateId={null} inspectionId={Number(params.id)} />;
}
function InspectionDetailRoute({ params }: { params: { id: string } }) {
  const { getInspection } = useStore();
  const inspection = getInspection(Number(params.id));
  if (inspection?.recordData) return <OperationalRecordPage key={params.id} templateId={inspection.templateId} inspectionId={inspection.id} kind={inspection.recordData.kind} readOnly />;
  return <InspectionDetailPage key={params.id} inspectionId={Number(params.id)} />;
}
function ChecklistRoute({ params }: { params: { id: string } }) {
  const { templates } = useStore();
  const template = templates.find(item => item.id === Number(params.id));
  if (template && isRecordType(template.type)) return <OperationalRecordPage key={params.id} templateId={template.id} inspectionId={null} kind={template.type} />;
  return <ChecklistBuilderPage key={params.id} templateId={Number(params.id)} />;
}

function Opening() {
  return (
    <div className="min-h-[100dvh] flex items-center justify-center" role="status">
      <span className="sr-only">Opening inspections…</span>
      <Loader2 className="w-8 h-8 animate-spin text-primary launch-spinner" />
    </div>
  );
}

// Keep the form mounted through an interactive sign-in. Restoring a session
// should never flash the sign-in form while the workspace is being opened.
function SessionEntry() {
  const { currentUser } = useStore();
  const [restoring] = useState(!!currentUser);
  return restoring && currentUser ? <Opening /> : <LoginPage />;
}

function AppRoutes() {
  const { currentUser, authReady, inspectionsReady } = useStore();

  if (!authReady) return <Opening />;
  if (!currentUser || !inspectionsReady) return <SessionEntry />;

  return (
    <Switch>
      <Route path="/" component={DashboardPage} />
      <Route path="/dashboard" component={DashboardPage} />
      <Route path="/inspection/new/:templateId" component={NewInspectionRoute} />
      <Route path="/inspection/:id/edit" component={EditInspectionRoute} />
      <Route path="/inspection/:id" component={InspectionDetailRoute} />
      <Route path="/admin" component={AdminPage} />
      <Route path="/checklists" component={ChecklistsPage} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/stormwater" component={StormwaterFormPage} />
      <Route path="/checklists/:id" component={ChecklistRoute} />
      <Route component={DashboardPage} />
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <StoreProvider>
        <Router hook={useHashLocation}>
          <AppRoutes />
        </Router>
        <Toaster />
      </StoreProvider>
    </QueryClientProvider>
  );
}

