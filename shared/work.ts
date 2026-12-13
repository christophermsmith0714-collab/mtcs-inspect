export type Schedule = {
  id: number;
  userId: number;
  templateId: number;
  facility: string;
  firstDue: string;
  startsOn?: string | null;
  months: 0 | 1 | 3 | 12;
};
export type Resolution = {
  inspectionId: number;
  questionId: number;
  closedAt: string;
  note: string;
  closedBy: string;
};
export type Work = { schedules: Schedule[]; resolutions: Resolution[] };
type Visit = { userId: number; templateId: number; status: string; facilityName: string; inspectionDate: string };
export const siteKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

// Work with civil dates. Preserve the original day even after a short month.
function shift(iso: string, months: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + months, 0));
  end.setUTCDate(Math.min(end.getUTCDate(), day));
  return end.toISOString().slice(0, 10);
}

// A completion covers one deadline. Late work clears the oldest outstanding
// period, never several periods at once. An unfinished draft clears none.
export function nextDue(schedule: Schedule, visits: Visit[], today: string): string | null {
  const { userId, templateId, facility, firstDue, months } = schedule;
  const dates = visits
    .filter(
      (v) =>
        v.status === "completed" &&
        v.userId === userId &&
        v.templateId === templateId &&
        v.inspectionDate <= today &&
        siteKey(v.facilityName || "") === siteKey(facility),
    )
    .map((v) => v.inspectionDate)
    .sort();
  let period = 0;
  for (const date of dates) {
    if (!months) {
      if (date >= (schedule.startsOn || firstDue)) return null;
    } else if (date > shift(firstDue, months * (period - 1))) period++;
  }
  return shift(firstDue, months * period);
}
