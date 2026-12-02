/**
 * Appointment slots: no Sundays in America/New_York, at least 24 hours out,
 * and no start after 4:00 PM America/New_York.
 */
import {
  etWallTimeToUtc,
  isBookableSlot,
  isHolidayBlackoutDate,
  isHolidayBlackoutIso,
  nextBookableSlot,
  reserveDecision,
} from "../lib/slotRules.ts";

const failures: string[] = [];

function check(cond: boolean, message: string) {
  if (!cond) failures.push(message);
}

const HOUR = 60 * 60 * 1000;
const farBefore = (startMs: number) => startMs - 48 * HOUR;

const sunday10 = Date.parse("2026-11-29T15:00:00.000Z");
check(
  !isBookableSlot(new Date(sunday10).toISOString(), farBefore(sunday10)),
  "Sunday 10 AM ET is rejected"
);

const saturday10 = Date.parse("2026-11-28T15:00:00.000Z");
check(
  !isBookableSlot(new Date(saturday10).toISOString(), saturday10 - 23 * HOUR - 59 * 60 * 1000),
  "Saturday 23h59m out is rejected"
);

const monday10 = Date.parse("2026-11-30T15:00:00.000Z");
check(
  isBookableSlot(new Date(monday10).toISOString(), monday10 - 24 * HOUR - 60 * 1000),
  "Monday 24h01m out is accepted"
);

// 2026-11-28T20:00:00.000Z is Saturday 3:00 PM ET. It is still Saturday in ET
// and at or before 4:00 PM, so the weekday rule accepts it.
const saturdayAfternoonUtc = Date.parse("2026-11-28T20:00:00.000Z");
check(
  isBookableSlot(new Date(saturdayAfternoonUtc).toISOString(), farBefore(saturdayAfternoonUtc)),
  "Saturday 8:00 PM UTC (3:00 PM ET, still Saturday) is accepted when more than 24h out"
);

// 2026-11-28T23:30:00.000Z is Saturday 6:30 PM ET, still Saturday, and after 4:00 PM.
const saturday1130Utc = Date.parse("2026-11-28T23:30:00.000Z");
check(
  !isBookableSlot(new Date(saturday1130Utc).toISOString(), farBefore(saturday1130Utc)),
  "Saturday 11:30 PM UTC is still Saturday in ET and is rejected because it is after 4:00 PM ET"
);

const sunday9pm = Date.parse("2026-11-30T02:00:00.000Z");
check(
  !isBookableSlot(new Date(sunday9pm).toISOString(), farBefore(sunday9pm)),
  "Sunday 9 PM ET (Monday in UTC) is rejected"
);

const saturday6pm = Date.parse("2026-11-28T23:00:00.000Z");
check(
  !isBookableSlot(new Date(saturday6pm).toISOString(), farBefore(saturday6pm)),
  "Saturday 6:00 PM ET is rejected"
);

const monday4 = Date.parse("2026-11-30T21:00:00.000Z");
check(
  isBookableSlot(new Date(monday4).toISOString(), monday4 - 24 * HOUR - 60 * 1000),
  "Monday 4:00 PM ET more than 24h out is accepted"
);

const monday430 = Date.parse("2026-11-30T21:30:00.000Z");
check(
  !isBookableSlot(new Date(monday430).toISOString(), farBefore(monday430)),
  "Monday 4:30 PM ET is rejected"
);

const tuesday9pm = Date.parse("2026-12-02T02:00:00.000Z");
check(
  !isBookableSlot(new Date(tuesday9pm).toISOString(), farBefore(tuesday9pm)),
  "Tuesday 9:00 PM ET (Wednesday in UTC) is rejected"
);

check(!isBookableSlot("not-a-time", Date.now()), "an unparseable start is rejected");

const bookableMonday = new Date(monday4).toISOString();
const nowForMonday = monday4 - 24 * HOUR - 60 * 1000;
check(
  reserveDecision("Gran Paraiso", bookableMonday, nowForMonday) === "send",
  "a bookable slot is sent"
);
check(
  reserveDecision("  ", bookableMonday, nowForMonday) === "missing-building",
  "an empty building is not refreshed as a closed slot"
);
check(
  reserveDecision("Gran Paraiso", new Date(saturday10).toISOString(), saturday10 - 23 * HOUR - 59 * 60 * 1000) ===
    "closed",
  "a slot that dropped under 24h refreshes the list"
);
check(
  reserveDecision("Gran Paraiso", new Date(sunday10).toISOString(), farBefore(sunday10)) === "closed",
  "a Sunday slot refreshes the list instead of the generic error"
);
check(
  reserveDecision("Gran Paraiso", new Date(monday430).toISOString(), farBefore(monday430)) === "closed",
  "a start after 4:00 PM ET refreshes the list"
);

const earlySaturday = {
  start: new Date(saturdayAfternoonUtc).toISOString(),
  label: "Sat Nov 28, 3:00 PM",
};
const laterMonday = {
  start: new Date(monday10).toISOString(),
  label: "Mon Nov 30, 10:00 AM",
};
const sundaySlot = {
  start: new Date(sunday10).toISOString(),
  label: "Sun Nov 29, 10:00 AM",
};
const afterFour = {
  start: new Date(monday430).toISOString(),
  label: "Mon Nov 30, 4:30 PM",
};
const slotNow = Date.parse("2026-11-01T15:00:00.000Z");
check(nextBookableSlot([], slotNow) === null, "an empty slot list has no next opening");
check(
  nextBookableSlot([sundaySlot, afterFour], slotNow) === null,
  "Sunday and after 4:00 PM ET are not a next opening"
);
check(
  nextBookableSlot([laterMonday, sundaySlot, earlySaturday, afterFour], slotNow) === earlySaturday,
  "the next opening is the earliest slot that passes the booking rule"
);
const tooSoon = { start: new Date(monday10).toISOString(), label: "too soon" };
const farEnough = { start: new Date(monday10 + 48 * HOUR).toISOString(), label: "later morning" };
const noticeNow = monday10 - 23 * HOUR;
check(
  nextBookableSlot([tooSoon, farEnough], noticeNow) === farEnough,
  "a slot inside the 24 hour notice is skipped for a later bookable slot"
);
check(
  nextBookableSlot([{ start: "not-a-time", label: "bad" }, earlySaturday], slotNow) === earlySaturday,
  "an unparseable start is skipped"
);

const holidayNow = Date.parse("2026-12-15T15:00:00.000Z");

function ymdSpan(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cursor);
    if (!match) break;
    const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
    cursor = shifted.toISOString().slice(0, 10);
  }
  return dates;
}

const holidayDates = ymdSpan("2026-12-22", "2027-01-01");
check(holidayDates.length === 11, "the holiday blackout is 11 inclusive days");

for (const ymd of holidayDates) {
  const utc = etWallTimeToUtc(ymd, 10, 0);
  check(utc != null, `${ymd} 10:00 AM ET converts`);
  if (utc == null) continue;
  const iso = new Date(utc).toISOString();
  check(isHolidayBlackoutDate(ymd), `${ymd} is a holiday blackout date`);
  check(isHolidayBlackoutIso(iso), `${ymd} 10:00 AM ET is a holiday blackout instant`);
  check(!isBookableSlot(iso, holidayNow), `${ymd} is rejected well before the window`);
  check(
    reserveDecision("Gran Paraiso", iso, holidayNow) === "closed",
    `${ymd} closes before Apps Script`
  );
}

for (const ymd of ["2026-12-21", "2027-01-02"]) {
  const morning = etWallTimeToUtc(ymd, 10, 0);
  const afternoon = etWallTimeToUtc(ymd, 16, 0);
  check(morning != null && afternoon != null, `${ymd} converts`);
  if (morning == null || afternoon == null) continue;
  const morningIso = new Date(morning).toISOString();
  const afternoonIso = new Date(afternoon).toISOString();
  check(!isHolidayBlackoutDate(ymd), `${ymd} is outside the holiday blackout`);
  check(!isHolidayBlackoutIso(morningIso), `${ymd} 10:00 AM ET is outside the holiday blackout`);
  check(isBookableSlot(morningIso, holidayNow), `${ymd} 10:00 AM ET is bookable`);
  check(isBookableSlot(afternoonIso, holidayNow), `${ymd} 4:00 PM ET is bookable`);
  check(reserveDecision("Gran Paraiso", morningIso, holidayNow) === "send", `${ymd} is sent`);
}

check(
  reserveDecision("  ", new Date(etWallTimeToUtc("2026-12-25", 10, 0) || 0).toISOString(), holidayNow) ===
    "missing-building",
  "an empty building is still missing, not a holiday close"
);
check(!isHolidayBlackoutIso("not-a-time"), "an unparseable instant is not a holiday blackout");
check(!isHolidayBlackoutDate("2026-12-2"), "a partial date is not a holiday blackout");
check(
  !isHolidayBlackoutIso("2026-12-22T04:59:00.000Z"),
  "11:59 PM ET on Dec 21 is still Dec 21"
);
check(isHolidayBlackoutIso("2026-12-22T05:00:00.000Z"), "midnight ET on Dec 22 starts the blackout");
check(isHolidayBlackoutIso("2027-01-02T04:59:00.000Z"), "11:59 PM ET on Jan 1 is still inside the blackout");
check(!isHolidayBlackoutIso("2027-01-02T05:00:00.000Z"), "midnight ET on Jan 2 ends the blackout");
check(
  isBookableSlot("2027-01-02T05:00:00.000Z", holidayNow),
  "midnight ET on Jan 2 stays bookable under the weekday and notice rules"
);

const dec21Opening = {
  start: new Date(etWallTimeToUtc("2026-12-21", 10, 0) || 0).toISOString(),
  label: "Mon Dec 21, 10:00 AM",
};
const christmasOpening = {
  start: new Date(etWallTimeToUtc("2026-12-25", 10, 0) || 0).toISOString(),
  label: "Fri Dec 25, 10:00 AM",
};
const jan2Opening = {
  start: new Date(etWallTimeToUtc("2027-01-02", 10, 0) || 0).toISOString(),
  label: "Sat Jan 2, 10:00 AM",
};
check(
  nextBookableSlot([christmasOpening, jan2Opening, dec21Opening], holidayNow) === dec21Opening,
  "the next opening skips the holiday blackout"
);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("slot rules guard passed");
