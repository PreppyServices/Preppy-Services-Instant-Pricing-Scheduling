import type { PublicLang } from "./publicLang";

const WEEKDAYS: Record<string, string> = {
  Mon: "lun",
  Tue: "mar",
  Wed: "mié",
  Thu: "jue",
  Fri: "vie",
  Sat: "sáb",
  Sun: "dom",
};

const MONTHS: Record<string, string> = {
  Jan: "ene",
  Feb: "feb",
  Mar: "mar",
  Apr: "abr",
  May: "may",
  Jun: "jun",
  Jul: "jul",
  Aug: "ago",
  Sep: "sep",
  Oct: "oct",
  Nov: "nov",
  Dec: "dic",
};

function spanishWhen(weekday: string, month: string, day: string, time: string): string {
  const wd = WEEKDAYS[weekday] ?? weekday;
  const mon = MONTHS[month] ?? month;
  return time ? `${wd} ${day} de ${mon}, ${time}` : `${wd} ${day} de ${mon}`;
}

/** Visible slot text. The stored label stays English for the booking record. */
export function displayScheduleLabel(label: string, lang: PublicLang): string {
  if (lang !== "es") return label;
  const withTime = label.match(/^([A-Za-z]{3})\s+([A-Za-z]{3})\s+(\d{1,2}),\s+(.+)$/);
  if (withTime) return spanishWhen(withTime[1], withTime[2], withTime[3], withTime[4]);
  const dayOnly = label.match(/^([A-Za-z]{3})\s+([A-Za-z]{3})\s+(\d{1,2})$/);
  if (dayOnly) return spanishWhen(dayOnly[1], dayOnly[2], dayOnly[3], "");
  const storefrontDay = label.match(/^([A-Za-z]{3}),\s+([A-Za-z]{3})\s+(\d{1,2})$/);
  if (storefrontDay) return spanishWhen(storefrontDay[1], storefrontDay[2], storefrontDay[3], "");
  return label;
}
