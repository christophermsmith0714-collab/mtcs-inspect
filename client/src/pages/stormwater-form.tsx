import { ChecklistHeading, checklistAnswerClass } from "@/components/checklist-style";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { accountKey, OfflineDatabase } from "@/lib/offline-db";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Loader2, Plus, Trash2, Download } from "lucide-react";

interface ControlMeasureRow {
  id: number;
  structural: string;
  location: string;
  operating: "yes" | "no" | "";
  needMaintenance: boolean;
  needRepair: boolean;
  needReplacement: boolean;
  notes: string;
}

interface IndustrialAreaRow {
  id: number;
  area: string;
  inspected: "yes" | "no" | "na" | "";
  controlsAdequate: "yes" | "no" | "";
  notes: string;
  fixed: boolean; // pre-filled rows from the form
}

const FIXED_INDUSTRIAL_AREAS = [
  "Material loading/unloading and storage areas",
  "Equipment operations and maintenance areas",
  "Fueling areas",
  "Outdoor vehicle and equipment washing areas",
  "Waste handling and disposal areas",
  "Erodible areas",
  "Processing areas",
  "(other) industrial activity",
  "(other) industrial activity",
];

const WEATHER_OPTIONS = ["Clear", "Cloudy", "Rain", "High Winds"];

type AnnualDraft = {
  facilityName:string; kansasPermitNo:string; dateOfInspection:string; inspectorNames:string; inspectorTitles:string;
  weather:string[]; temp:string; weatherOther:string; dischargeOccurring:"yes"|"no"|"";
  dischargeDescribe:string; pollutantEvidence:"yes"|"no"|""; pollutantDescribe:string;
  controlRows:ControlMeasureRow[]; industrialRows:IndustrialAreaRow[];
  nonComplianceNotes:string; additionalNotes:string; printNameTitle:string; signatureDate:string;
};

export default function StormwaterFormPage(){
  const {currentUser}=useStore();
  const [db]=useState(()=>new OfflineDatabase(accountKey(currentUser!)));
  const [draft,setDraft]=useState<AnnualDraft|null>();
  const [version,setVersion]=useState(0);
  useEffect(()=>{db.read<AnnualDraft>("annual:draft").then(d=>setDraft(d??null)).catch(()=>setDraft(null))},[db]);
  if(draft===undefined)return <Layout><p>Loading your evaluation…</p></Layout>;
  return <AnnualForm key={version} db={db} initial={draft} reset={()=>{setDraft(null);setVersion(v=>v+1)}}/>;
}

function AnnualForm({db,initial,reset}:{db:OfflineDatabase;initial:AnnualDraft|null;reset:()=>void}) {
  const {offline}=useStore();
  const [review,setReview]=useState(false);
  const [saved,setSaved]=useState(initial?"Draft restored from this device":"Drafts save on this device only");
  const revision=useRef(0);
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);

  // Header fields
  const [facilityName, setFacilityName] = useState(initial?.facilityName ?? "");
  const [kansasPermitNo, setKansasPermitNo] = useState(initial?.kansasPermitNo ?? "");
  const [dateOfInspection, setDateOfInspection] = useState(initial?.dateOfInspection ?? "");
  const [inspectorNames, setInspectorNames] = useState(initial?.inspectorNames ?? "");
  const [inspectorTitles, setInspectorTitles] = useState(initial?.inspectorTitles ?? "");

  // Weather
  const [weather, setWeather] = useState<string[]>(initial?.weather ?? []);
  const [temp, setTemp] = useState(initial?.temp ?? "");
  const [weatherOther, setWeatherOther] = useState(initial?.weatherOther ?? "");

  // Discharge questions
  const [dischargeOccurring, setDischargeOccurring] = useState<"yes" | "no" | "">(initial?.dischargeOccurring ?? "");
  const [dischargeDescribe, setDischargeDescribe] = useState(initial?.dischargeDescribe ?? "");
  const [pollutantEvidence, setPollutantEvidence] = useState<"yes" | "no" | "">(initial?.pollutantEvidence ?? "");
  const [pollutantDescribe, setPollutantDescribe] = useState(initial?.pollutantDescribe ?? "");

  // Control measures table
  const [controlRows, setControlRows] = useState<ControlMeasureRow[]>(initial?.controlRows ??
    Array.from({ length: 5 }, (_, i) => ({
      id: i,
      structural: "",
      location: "",
      operating: "",
      needMaintenance: false,
      needRepair: false,
      needReplacement: false,
      notes: "",
    }))
  );

  // Industrial areas table
  const [industrialRows, setIndustrialRows] = useState<IndustrialAreaRow[]>(initial?.industrialRows ??
    FIXED_INDUSTRIAL_AREAS.map((area, i) => ({
      id: i,
      area,
      inspected: "",
      controlsAdequate: "",
      notes: "",
      fixed: true,
    }))
  );

  // Free text
  const [nonComplianceNotes, setNonComplianceNotes] = useState(initial?.nonComplianceNotes ?? "");
  const [additionalNotes, setAdditionalNotes] = useState(initial?.additionalNotes ?? "");

  // Certification
  const [printNameTitle, setPrintNameTitle] = useState(initial?.printNameTitle ?? "");
  const [signatureDate, setSignatureDate] = useState(initial?.signatureDate ?? "");

  const payload:AnnualDraft={facilityName, kansasPermitNo, dateOfInspection, inspectorNames, inspectorTitles, weather, temp, weatherOther, dischargeOccurring, dischargeDescribe, pollutantEvidence, pollutantDescribe, controlRows, industrialRows, nonComplianceNotes, additionalNotes, printNameTitle, signatureDate};
  const values=JSON.stringify(payload);
  const previous=useRef(values);
  useEffect(()=>{
    if(previous.current===values)return;
    previous.current=values;
    const seq=++revision.current;
    setSaved("Saving on device…");
    db.put("annual:draft",JSON.parse(values))
      .then(()=>{if(seq===revision.current)setSaved("Draft saved on this device only")})
      .catch(()=>{if(seq===revision.current)setSaved("Could not save on this device. Keep this page open.")});
  },[values,db]);
  async function clearDraft(){
    if(!confirm("Clear this device’s annual draft and start over? Download any report you want to keep first."))return;
    try{await db.remove("annual:draft");reset()}
    catch{toast({title:"Unable to clear draft",variant:"destructive"})}
  }

  function toggleWeather(w: string) {
    setWeather(prev => prev.includes(w) ? prev.filter(x => x !== w) : [...prev, w]);
  }

  function addControlRow() {
    setControlRows(prev => [...prev, {
      id: Date.now(),
      structural: "",
      location: "",
      operating: "",
      needMaintenance: false,
      needRepair: false,
      needReplacement: false,
      notes: "",
    }]);
  }

  function removeControlRow(id: number) {
    setControlRows(prev => prev.filter(r => r.id !== id));
  }

  function updateControlRow(id: number, field: keyof ControlMeasureRow, value: any) {
    setControlRows(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r));
  }

  function updateIndustrialRow(id: number, field: keyof IndustrialAreaRow, value: any) {
    setIndustrialRows(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r));
  }

  async function handleGenerate(draft:boolean) {
    if (!facilityName.trim()) {
      toast({ title: "Facility name required", variant: "destructive" });
      return;
    }
    setGenerating(true);
    try {
      const res = await apiRequest("POST", "/api/stormwater-pdf", {...payload,draft});
      const data = await res.json();
      if (data.pdf) {
        const bytes = Uint8Array.from(atob(data.pdf), c => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const safeName = facilityName.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_]/g, "");
        const dateStr = dateOfInspection || new Date().toISOString().slice(0, 10);
        a.download = `${draft?"Draft_":""}Stormwater_Evaluation_${safeName}_${dateStr}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        toast({ title: "PDF downloaded successfully" });
      } else {
        toast({ title: "Failed to generate PDF", description: data.error || "Unknown error", variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  }

  const inputCls = "min-h-11 min-w-0 w-full bg-background border border-border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
  const labelCls = "block text-xs font-semibold text-muted-foreground mb-1 uppercase tracking-wide";

  return (
    <Layout>
      <div className="annual-evaluation max-w-5xl mx-auto pb-36">
        {/* Header */}
        <div className="mb-6 border-t-[3px] border-[#548dd4] pt-4">
          <h1 className="text-2xl font-bold">Stormwater Comprehensive Site Compliance Evaluation</h1>
          <p className="text-sm text-muted-foreground mt-1">Covering the period of July 1 to June 30. Submission due to KDHE by October 1 annually.</p>
          <p className="text-sm text-muted-foreground mt-2">Unanswered questions and empty checklist sections are omitted from the PDF.</p>
        </div>

        <div className="mb-5 flex flex-wrap justify-between items-center gap-3 rounded-xl bg-card p-4 border text-sm">
          <span role="status">{saved}</span>
          <Button variant="outline" disabled={generating} onClick={clearDraft}>Clear draft</Button>
        </div>
        {/* Facility Info */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4 space-y-3">
          <ChecklistHeading number={1}>Facility Information</ChecklistHeading>
          <div>
            <label className={labelCls}>Facility Name</label>
            <input className={inputCls} value={facilityName} onChange={e => setFacilityName(e.target.value)} placeholder="Enter facility name" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Kansas Permit No.</label>
              <input className={inputCls} value={kansasPermitNo} onChange={e => setKansasPermitNo(e.target.value)} placeholder="e.g. KS-R08-####" />
            </div>
            <div>
              <label className={labelCls}>Date of Inspection</label>
              <input type="date" className={inputCls} value={dateOfInspection} onChange={e => setDateOfInspection(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Inspector's Name(s)</label>
            <input className={inputCls} value={inspectorNames} onChange={e => setInspectorNames(e.target.value)} placeholder="Full name(s)" />
          </div>
          <div>
            <label className={labelCls}>Inspector's Title(s)</label>
            <input className={inputCls} value={inspectorTitles} onChange={e => setInspectorTitles(e.target.value)} placeholder="Title(s)" />
          </div>
        </div>

        {/* Weather */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4">
          <ChecklistHeading number={2}>Weather Information at Time of Inspection</ChecklistHeading>
          <div className="flex flex-wrap gap-4 mb-3">
            {WEATHER_OPTIONS.map(w => (
              <label key={w} className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={weather.includes(w)} onChange={() => toggleWeather(w)}
                  className="accent-[#548dd4] w-4 h-4 rounded border-border" />
                {w}
              </label>
            ))}
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Temp:</span>
              <input className="border border-border rounded px-2 py-1 text-sm w-24 focus:outline-none focus:ring-2 focus:ring-blue-400"
                value={temp} onChange={e => setTemp(e.target.value)} placeholder="°F" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Other:</span>
            <input className={inputCls} value={weatherOther} onChange={e => setWeatherOther(e.target.value)} placeholder="Describe other conditions" />
          </div>
        </div>

        {/* Discharge Questions */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4 space-y-4">
          <ChecklistHeading number={3}>Discharges &amp; Pollutant Evidence</ChecklistHeading>
          <div>
            <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
              <p className="text-sm text-foreground">Are there any discharges occurring at the time of inspection?</p>
              <div className="flex gap-3 shrink-0">
                {(["yes", "no"] as const).map(v => (
                  <label key={v} className={`flex items-center gap-1.5 text-sm cursor-pointer min-h-11 rounded-lg border px-2 py-1 ${dischargeOccurring === v ? checklistAnswerClass(v, true) : "border-border"}`}>
                    <input type="radio" name="discharge" checked={dischargeOccurring === v} onChange={() => setDischargeOccurring(v)} className="accent-[#548dd4] w-4 h-4" />
                    {v === "yes" ? "Yes" : "No"}
                  </label>
                ))}
              </div>
            </div>
            {dischargeOccurring === "yes" && (
              <div className="mt-2">
                <label className={labelCls}>If yes, describe:</label>
                <input className={inputCls} value={dischargeDescribe} onChange={e => setDischargeDescribe(e.target.value)} />
              </div>
            )}
          </div>
          <div>
            <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
              <p className="text-sm text-foreground">Is there any evidence of pollutants, in any outfall, entering the drainage system since the last inspection?</p>
              <div className="flex gap-3 shrink-0">
                {(["yes", "no"] as const).map(v => (
                  <label key={v} className={`flex items-center gap-1.5 text-sm cursor-pointer min-h-11 rounded-lg border px-2 py-1 ${pollutantEvidence === v ? checklistAnswerClass(v, true) : "border-border"}`}>
                    <input type="radio" name="pollutant" checked={pollutantEvidence === v} onChange={() => setPollutantEvidence(v)} className="accent-[#548dd4] w-4 h-4" />
                    {v === "yes" ? "Yes" : "No"}
                  </label>
                ))}
              </div>
            </div>
            {pollutantEvidence === "yes" && (
              <div className="mt-2">
                <label className={labelCls}>If yes, describe:</label>
                <input className={inputCls} value={pollutantDescribe} onChange={e => setPollutantDescribe(e.target.value)} />
              </div>
            )}
          </div>
        </div>

        {/* Control Measures Table */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4">
          <div className="flex items-center justify-between mb-3">
            <ChecklistHeading number={4}>Control Measures</ChecklistHeading>
            <Button size="sm" variant="outline" onClick={addControlRow} className="text-xs gap-1">
              <Plus className="accent-[#548dd4] w-3 h-3" /> Add Row
            </Button>
          </div>
          <div className="annual-table overflow-x-auto">
            <table className="w-full min-w-[780px] text-xs border-collapse">
              <thead>
                <tr className="bg-[#eef4fc] dark:bg-blue-950/30">
                  <th className="border border-border px-2 py-2 text-left font-semibold w-1/5">Structural Control Measure<br/><span className="font-normal text-muted-foreground">(e.g. diversion swale, hay bales, silt fence)</span></th>
                  <th className="border border-border px-2 py-2 text-left font-semibold w-1/6">Location</th>
                  <th className="border border-border px-2 py-2 text-center font-semibold w-24">Control Measure Operating Effectively?</th>
                  <th className="border border-border px-2 py-2 text-center font-semibold w-32">If No, In Need of Maintenance, Repair, or Replacement?</th>
                  <th className="border border-border px-2 py-2 text-left font-semibold">Maintenance or Corrective Action Needed and Notes</th>
                  <th className="border border-border px-2 py-2 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {controlRows.map((row, idx) => (
                  <tr key={row.id} className={idx % 2 === 0 ? "bg-card" : "bg-blue-50/40 dark:bg-blue-950/10"}>
                    <td data-label="Control measure" className="border border-border px-2 py-1">
                      <input className="w-full text-xs focus:outline-none bg-transparent" value={row.structural}
                        onChange={e => updateControlRow(row.id, "structural", e.target.value)} placeholder="Type of control..." />
                    </td>
                    <td data-label="Location" className="border border-border px-2 py-1">
                      <input className="w-full text-xs focus:outline-none bg-transparent" value={row.location}
                        onChange={e => updateControlRow(row.id, "location", e.target.value)} placeholder="Location..." />
                    </td>
                    <td data-label="Operating effectively?" className="border border-border px-2 py-2 text-center">
                      <div className="flex justify-center gap-3">
                        {(["yes", "no"] as const).map(v => (
                          <label key={v} className={`flex items-center gap-1 cursor-pointer min-h-11 rounded-lg border px-2 py-1 ${row.operating === v ? checklistAnswerClass(v, false) : "border-border"}`}>
                            <input type="radio" name={`operating-${row.id}`} checked={row.operating === v}
                              onChange={() => updateControlRow(row.id, "operating", v)} className="accent-[#548dd4] w-3 h-3" />
                            <span>{v === "yes" ? "Yes" : "No"}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td data-label="Work needed" className="border border-border px-2 py-2">
                      <div className="space-y-1">
                        {(["needMaintenance", "needRepair", "needReplacement"] as const).map(field => (
                          <label key={field} className="flex items-center gap-1 cursor-pointer">
                            <input type="checkbox" checked={row[field]} onChange={e => updateControlRow(row.id, field, e.target.checked)} className="accent-[#548dd4] w-3 h-3" />
                            <span>{field === "needMaintenance" ? "Maintenance" : field === "needRepair" ? "Repair" : "Replacement"}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td data-label="Notes" className="border border-border px-2 py-1">
                      <textarea className="w-full text-xs focus:outline-none bg-transparent resize-none" rows={2} value={row.notes}
                        onChange={e => updateControlRow(row.id, "notes", e.target.value)} placeholder="Notes..." />
                    </td>
                    <td data-label="" className="border border-border px-1 py-1 text-center">
                      {controlRows.length > 1 && (
                        <button aria-label="Remove control" onClick={() => { if((!row.structural&&!row.notes&&!row.location&&!row.operating)||confirm("Remove this control and its notes?"))removeControlRow(row.id) }} className="p-2 text-red-600">
                          <Trash2 className="accent-[#548dd4] w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Industrial Areas Table */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4">
          <ChecklistHeading number={5}>Areas of Industrial Materials or Activities Exposed to Stormwater</ChecklistHeading>
          <div className="annual-table overflow-x-auto">
            <table className="w-full min-w-[780px] text-xs border-collapse">
              <thead>
                <tr className="bg-[#eef4fc] dark:bg-blue-950/30">
                  <th className="border border-border px-2 py-2 text-left font-semibold">Area/Activity</th>
                  <th className="border border-border px-2 py-2 text-center font-semibold w-32">Inspected?</th>
                  <th className="border border-border px-2 py-2 text-center font-semibold w-32">Controls Adequate?</th>
                  <th className="border border-border px-2 py-2 text-left font-semibold">Maintenance or Corrective Action Needed and Notes</th>
                </tr>
              </thead>
              <tbody>
                {industrialRows.map((row, idx) => (
                  <tr key={row.id} className={idx % 2 === 0 ? "bg-card" : "bg-blue-50/40 dark:bg-blue-950/10"}>
                    <td data-label="Area or activity" className="border border-border px-2 py-2 text-sm">{row.area}</td>
                    <td data-label="Inspected?" className="border border-border px-2 py-2">
                      <div className="flex justify-center gap-2">
                        {(["yes", "no", "na"] as const).map(v => (
                          <label key={v} className={`flex items-center gap-0.5 cursor-pointer min-h-11 rounded-lg border px-2 py-1 ${row.inspected === v ? checklistAnswerClass(v, true) : "border-border"}`}>
                            <input type="radio" name={`inspected-${row.id}`} checked={row.inspected === v}
                              onChange={() => updateIndustrialRow(row.id, "inspected", v)} className="accent-[#548dd4] w-3 h-3" />
                            <span>{v === "na" ? "N/A" : v.charAt(0).toUpperCase() + v.slice(1)}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td data-label="Controls adequate?" className="border border-border px-2 py-2">
                      <div className="flex justify-center gap-3">
                        {(["yes", "no"] as const).map(v => (
                          <label key={v} className={`flex items-center gap-1 cursor-pointer min-h-11 rounded-lg border px-2 py-1 ${row.controlsAdequate === v ? checklistAnswerClass(v, false) : "border-border"}`}>
                            <input type="radio" name={`adequate-${row.id}`} checked={row.controlsAdequate === v}
                              onChange={() => updateIndustrialRow(row.id, "controlsAdequate", v)} className="accent-[#548dd4] w-3 h-3" />
                            <span>{v === "yes" ? "Yes" : "No"}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td data-label="Notes" className="border border-border px-2 py-1">
                      <textarea className="w-full text-xs focus:outline-none bg-transparent resize-none" rows={2} value={row.notes}
                        onChange={e => updateIndustrialRow(row.id, "notes", e.target.value)} placeholder="Notes..." />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Notes */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4 space-y-4">
          <ChecklistHeading number={6}>Inspection Notes</ChecklistHeading>
          <div>
            <label className={labelCls}>Describe any incidents of non-compliance observed and not described above:</label>
            <textarea className={`${inputCls} resize-none`} rows={4} value={nonComplianceNotes}
              onChange={e => setNonComplianceNotes(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Additional notes or observations from this inspection:</label>
            <textarea className={`${inputCls} resize-none`} rows={4} value={additionalNotes}
              onChange={e => setAdditionalNotes(e.target.value)} />
          </div>
        </div>

        {/* Certification */}
        <div className="bg-card rounded-lg border border-blue-100 dark:border-border shadow-sm p-4 mb-4">
          <ChecklistHeading number={7}>Certification Statement</ChecklistHeading>
          <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
            "I certify under penalty of law that this document and all attachments were prepared under my direction or supervision in accordance with a system designed to assure that qualified personnel properly gathered and evaluated the information submitted. Based on my inquiry of the person or persons who manage the system, or those persons directly responsible for gathering the information, the information submitted is, to the best of my knowledge and belief, true, accurate, and complete. I am aware that there are significant penalties for submitting false information, including the possibility of fine and imprisonment for knowing violations."
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Print Name and Title</label>
              <input className={inputCls} value={printNameTitle} onChange={e => setPrintNameTitle(e.target.value)} placeholder="Name and title" />
            </div>
            <div>
              <label className={labelCls}>Date</label>
              <input type="date" className={inputCls} value={signatureDate} onChange={e => setSignatureDate(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="fixed bottom-0 left-0 right-0 md:left-64 bg-card border-t p-3 z-30">
          <div className="max-w-5xl mx-auto flex justify-between items-center gap-2 flex-wrap">
            <span className="text-sm">{offline?"Offline · Draft stays on this device":saved}</span>
            <Button onClick={()=>setReview(!review)} disabled={generating} variant="outline">{review?"Back to form":"Review report"}</Button>
          </div>
          {review&&<div className="max-w-5xl mx-auto text-sm py-2 space-y-2 max-h-[55dvh] overflow-y-auto">
            <p>{controlRows.filter(r=>r.operating==="no").length} ineffective controls · {industrialRows.filter(r=>r.controlsAdequate==="no").length} areas needing action · {industrialRows.filter(r=>!r.inspected).length} areas unanswered</p>
            <p>Unanswered items are omitted. Downloading leaves the draft saved on this device.</p>
            <div className="flex gap-2 flex-wrap">
              <Button onClick={()=>handleGenerate(true)} disabled={generating||offline} variant="outline">Draft PDF</Button>
              <Button onClick={()=>handleGenerate(false)} disabled={generating||offline||!dateOfInspection||!inspectorNames.trim()||!facilityName.trim()}>{generating?<Loader2 className="animate-spin"/>:<Download/>}Download final PDF</Button>
            </div>
            {(!dateOfInspection||!inspectorNames.trim()||!facilityName.trim())&&<p>Add a facility, date and inspector for the final PDF.</p>}
          </div>}
        </div>
      </div>
    </Layout>
  );
}
