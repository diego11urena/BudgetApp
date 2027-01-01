import { describe, expect, it } from "vitest";
import {
  actualPayday,
  cyclePace,
  cycleTimeline,
  dueDayInWindow,
  learnPattern,
  paydaysBetween,
  resolvePaySchedule,
  type PaydayPattern,
} from "@/lib/payday-schedule";
import { addDays, formatCycleLabel, panamaMidnight } from "@/lib/pay-date";
import { monthEnd } from "@/lib/quincena-pace";

const d = (y: number, m: number, day: number) => panamaMidnight(y, m, day);
const iso = (date: Date) => formatCycleLabel(date);
const P1025: PaydayPattern = { first: 10, second: 25 };
const P1530: PaydayPattern = { first: 15, second: 30 };
const P15LAST: PaydayPattern = { first: 15, second: "last" };
const P0116: PaydayPattern = { first: 1, second: 16 };

describe("payday rule (back off Sundays and holidays; Saturday is a working day)", () => {
  it("10/25 in 2027: only the expected dates move", () => {
    const moved: Record<string, string> = {
      "2027-01-10": "2027-01-08",
      "2027-04-25": "2027-04-24",
      "2027-07-25": "2027-07-24",
      "2027-10-10": "2027-10-09",
      "2027-11-10": "2027-11-09",
      "2027-12-25": "2027-12-24",
    };
    for (let m = 1; m <= 12; m++) {
      for (const day of [10, 25]) {
        const nominal = iso(d(2027, m, day));
        expect(iso(actualPayday(2027, m, day)), nominal).toBe(moved[nominal] ?? nominal);
      }
    }
  });

  it("15/30 in 2027: only the expected dates move (Feb uses its last day first)", () => {
    const moved: Record<string, string> = {
      "2027-02-30": "2027-02-27",
      "2027-05-30": "2027-05-29",
      "2027-08-15": "2027-08-14",
    };
    for (let m = 1; m <= 12; m++) {
      for (const day of [15, 30]) {
        const key = `2027-${String(m).padStart(2, "0")}-${day}`;
        const expected = moved[key] ?? (m === 2 && day === 30 ? "2027-02-28" : key);
        expect(iso(actualPayday(2027, m, day)), key).toBe(expected);
      }
    }
  });

  it("'last' is the month's last day, then the same rule (Feb 29, 2028 is Carnival Tuesday)", () => {
    expect(iso(actualPayday(2027, 3, "last"))).toBe("2027-03-31");
    expect(iso(actualPayday(2027, 10, "last"))).toBe("2027-10-30"); // Oct 31, 2027 is a Sunday
    expect(iso(actualPayday(2028, 2, "last"))).toBe("2028-02-28");
    expect(iso(actualPayday(2028, 2, 30))).toBe("2028-02-28");
  });

  it("moves across a month boundary (Jan 1 is a holiday)", () => {
    expect(iso(actualPayday(2027, 1, 1))).toBe("2026-12-31");
  });

  it("lists real paydays in a range, in order", () => {
    expect(paydaysBetween(P1025, d(2027, 1, 1), d(2027, 2, 28)).map(iso)).toEqual([
      "2027-01-08",
      "2027-01-25",
      "2027-02-10",
      "2027-02-25",
    ]);
  });
});

describe("learning paydays from 'I just got paid' taps", () => {
  it("Dec 24, 2026 and Jan 8, 2027 -> 10/25 (both are moved 10/25 paydays)", () => {
    expect(learnPattern([d(2026, 12, 24), d(2027, 1, 8)])).toEqual(P1025);
  });

  it("learns 15/30 across February 2027", () => {
    const taps = [d(2027, 1, 15), d(2027, 1, 30), d(2027, 2, 15), d(2027, 2, 27), d(2027, 3, 15), d(2027, 3, 30)];
    expect(learnPattern(taps)).toEqual(P1530);
  });

  it("learns 15/last day, including February 2028", () => {
    const taps = [d(2028, 1, 15), d(2028, 1, 31), d(2028, 2, 15), d(2028, 2, 28), d(2028, 3, 15), d(2028, 3, 31)];
    expect(learnPattern(taps)).toEqual(P15LAST);
  });

  it("learns 15/last day from 31-day months in 2027", () => {
    const taps = [d(2027, 3, 15), d(2027, 3, 31), d(2027, 4, 15), d(2027, 4, 30), d(2027, 5, 15), d(2027, 5, 31)];
    expect(learnPattern(taps)).toEqual(P15LAST);
  });

  it("learns 1/16 (Jan 1 paid on Dec 31)", () => {
    const taps = [d(2026, 12, 31), d(2027, 1, 16), d(2027, 2, 1), d(2027, 2, 16), d(2027, 3, 1), d(2027, 3, 16)];
    expect(learnPattern(taps)).toEqual(P0116);
  });

  it("a pattern needs at least two taps", () => {
    expect(learnPattern([])).toBeNull();
    expect(learnPattern([d(2027, 1, 8)])).toBeNull();
  });

  it.each([1, 3, 5, 7])("one tap %i days late doesn't break 10/25", (late) => {
    const taps = [d(2027, 1, 25), d(2027, 2, 10), addDays(d(2027, 2, 25), late), d(2027, 3, 10), d(2027, 3, 25), d(2027, 4, 10)];
    expect(learnPattern(taps)).toEqual(P1025);
  });

  it("one tap far off still doesn't break 10/25", () => {
    const taps = [d(2027, 1, 25), d(2027, 2, 10), d(2027, 3, 5), d(2027, 3, 10), d(2027, 3, 25), d(2027, 4, 10)];
    expect(learnPattern(taps)).toEqual(P1025);
  });

  it("picks up a job change from 10/25 to 15/30 within 6 taps", () => {
    const old = [d(2027, 1, 25), d(2027, 2, 10), d(2027, 2, 25), d(2027, 3, 10), d(2027, 3, 25), d(2027, 4, 10)];
    const next = [d(2027, 4, 30), d(2027, 5, 15), d(2027, 5, 29), d(2027, 6, 15), d(2027, 6, 30), d(2027, 7, 15)];
    const learnedAfter = (n: number) => learnPattern([...old, ...next.slice(0, n)].slice(-6));
    expect(learnedAfter(0)).toEqual(P1025);
    expect(learnedAfter(6)).toEqual(P1530);
    const firstSwitch = [1, 2, 3, 4, 5, 6].find((n) => JSON.stringify(learnedAfter(n)) === JSON.stringify(P1530));
    expect(firstSwitch).toBeLessThanOrEqual(6);
  });

  it("weekly taps don't fit any pattern", () => {
    for (let offset = 0; offset < 365; offset++) {
      const start = addDays(d(2027, 1, 1), offset);
      const taps = [0, 7, 14, 21, 28, 35].map((n) => addDays(start, n));
      expect(learnPattern(taps), iso(start)).toBeNull();
    }
  });

  it.each([
    ["weekly", 7],
    ["every-14-day", 14],
  ])("%s taps mostly stay on 'About X days left'", (_, gap) => {
    let learned = 0;
    for (let offset = 0; offset < 365; offset++) {
      const start = addDays(d(2027, 1, 1), offset);
      const taps = [0, 1, 2, 3, 4, 5].map((n) => addDays(start, n * gap));
      if (resolvePaySchedule(taps, null).kind === "known") learned++;
    }
    expect(learned / 365).toBeLessThan(0.05);
  });

  it.each([
    ["10/25", [d(2026, 12, 24), d(2027, 1, 8)], P1025],
    ["15/30", [d(2027, 1, 15), d(2027, 1, 30)], P1530],
    ["15/last", [d(2027, 3, 15), d(2027, 3, 31)], P15LAST],
    ["1/16", [d(2027, 3, 1), d(2027, 3, 16)], P0116],
  ] as const)("on-time %s taps still learn after two", (_, taps, pattern) => {
    expect(learnPattern([...taps])).toEqual(pattern);
  });

  it("half the taps on time is enough; fewer than half is not", () => {
    // 10/25 paydays; the rest of the taps come 1-4 days late, never the same amount twice in a row
    const lateBy = [1, 3, 2, 4, 1, 3];
    const paydays = [d(2027, 1, 25), d(2027, 2, 10), d(2027, 2, 25), d(2027, 3, 10), d(2027, 3, 25), d(2027, 4, 10)];
    const threeOnTime = paydays.map((p, i) => (i < 3 ? p : addDays(p, lateBy[i])));
    const twoOnTime = paydays.map((p, i) => (i < 2 ? p : addDays(p, lateBy[i])));
    expect(learnPattern(threeOnTime)).toEqual(P1025);
    expect(learnPattern(twoOnTime)).toBeNull();
  });

  it("random taps don't fit any pattern", () => {
    let day = d(2027, 1, 3);
    const taps = [day];
    for (const gap of [4, 23, 9, 30, 6]) {
      day = addDays(day, gap);
      taps.push(day);
    }
    expect(learnPattern(taps)).toBeNull();
  });

  it("breaks ties in the stated order (15/30 before 15/last when both fit equally)", () => {
    // Jan 30 and Jan 31, 2027: Jan 31 is a Sunday, so 15/last is paid Jan 30 too.
    expect(learnPattern([d(2027, 1, 15), d(2027, 1, 30)])).toEqual(P1530);
  });
});

describe("resolvePaySchedule", () => {
  it("no taps -> none; one tap -> estimated; fitting taps -> known", () => {
    expect(resolvePaySchedule([], null)).toEqual({ kind: "none" });
    expect(resolvePaySchedule([d(2027, 1, 8)], null)).toEqual({ kind: "estimated" });
    expect(resolvePaySchedule([d(2026, 12, 24), d(2027, 1, 8)], null)).toEqual({
      kind: "known",
      pattern: P1025,
      corrected: false,
    });
  });

  it("a correction wins over what was learned", () => {
    expect(resolvePaySchedule([d(2026, 12, 24), d(2027, 1, 8)], P1530)).toEqual({
      kind: "known",
      pattern: P1530,
      corrected: true,
    });
  });
});

describe("cycleTimeline (open quincena cycles)", () => {
  const known1025 = { kind: "known" as const, pattern: P1025, corrected: false };

  it("cycle started Jan 8, 2027 on 10/25: next payday Jan 25, 17 days left", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 1, 8));
    expect(tl.kind).toBe("known");
    expect(iso(tl.nextPayday!)).toBe("2027-01-25");
    expect(iso(tl.end)).toBe("2027-01-24");
    expect(tl.daysLeft).toBe(17);
    expect(tl.dayNumber).toBe(1);
  });

  it("bills due on the 23rd and 24th are held back in the cycle starting Jan 8, 2027", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 1, 8));
    expect(dueDayInWindow(23, tl.start, tl.billWindowEnd)).toBe(true);
    expect(dueDayInWindow(24, tl.start, tl.billWindowEnd)).toBe(true);
    expect(dueDayInWindow(25, tl.start, tl.billWindowEnd)).toBe(false);
    expect(dueDayInWindow(8, tl.start, tl.billWindowEnd)).toBe(true);
    expect(dueDayInWindow(7, tl.start, tl.billWindowEnd)).toBe(false);
  });

  it.each([
    // [start, expected next payday] -- taps up to 3 days early count that payday as received
    ["2027-01-08", "2027-01-25"],
    ["2027-01-07", "2027-01-25"],
    ["2027-01-10", "2027-01-25"],
    ["2027-01-12", "2027-01-25"], // a few days late
    ["2027-01-25", "2027-02-10"],
    ["2027-04-23", "2027-05-10"],
    ["2027-04-24", "2027-05-10"],
  ])("10/25 cycle starting %s -> next payday %s", (start, next) => {
    const [y, m, day] = start.split("-").map(Number);
    const tl = cycleTimeline({ periodStart: d(y, m, day), periodEnd: null }, "QUINCENAL", known1025, d(y, m, day));
    expect(iso(tl.nextPayday!)).toBe(next);
  });

  it("15/30 in February 2027: a cycle from Feb 15 runs to Feb 26 (paid Sat Feb 27)", () => {
    const tl = cycleTimeline(
      { periodStart: d(2027, 2, 15), periodEnd: null },
      "QUINCENAL",
      { kind: "known", pattern: P1530, corrected: false },
      d(2027, 2, 20),
    );
    expect(iso(tl.nextPayday!)).toBe("2027-02-27");
    expect(tl.daysLeft).toBe(7);
  });

  it("first cycle with no taps: a day count, no countdown; bills held through day 18", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 12), periodEnd: null }, "QUINCENAL", { kind: "none" }, d(2027, 1, 20));
    expect(tl.kind).toBe("none");
    expect(tl.dayNumber).toBe(9);
    expect(tl.daysLeft).toBeNull();
    expect(tl.nextPayday).toBeNull();
    expect(iso(tl.billWindowEnd)).toBe("2027-01-29");
  });

  it("estimated: about N days left, counting to 15 days after the start; bills through day 18", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 12), periodEnd: null }, "QUINCENAL", { kind: "estimated" }, d(2027, 1, 20));
    expect(tl.kind).toBe("estimated");
    expect(iso(tl.nextPayday!)).toBe("2027-01-27");
    expect(tl.daysLeft).toBe(7);
    expect(iso(tl.billWindowEnd)).toBe("2027-01-29");
  });

  it("a cycle running past its window also holds bills due up to today", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 2, 3));
    expect(iso(tl.billWindowEnd)).toBe("2027-02-03");
    expect(tl.daysLeft).toBe(0);
    const none = cycleTimeline({ periodStart: d(2027, 1, 1), periodEnd: null }, "QUINCENAL", { kind: "none" }, d(2027, 2, 3));
    expect(iso(none.billWindowEnd)).toBe("2027-02-03");
  });

  it("a closed cycle keeps its stored dates", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: d(2027, 1, 25) }, "QUINCENAL", known1025, d(2027, 3, 1));
    expect(tl.kind).toBe("closed");
    expect(iso(tl.end)).toBe("2027-01-25");
    expect(iso(tl.billWindowEnd)).toBe("2027-01-24");
    expect(tl.daysLeft).toBeNull();
  });

  it("monthly budgets are unchanged", () => {
    const start = d(2027, 1, 8);
    const tl = cycleTimeline({ periodStart: start, periodEnd: null }, "MONTHLY", null, d(2027, 1, 20));
    expect(tl.kind).toBe("monthly");
    expect(iso(tl.end)).toBe(iso(monthEnd(start)));
    expect(iso(tl.billWindowEnd)).toBe(iso(monthEnd(start)));
    expect(tl.daysLeft).toBe(19);
  });
});

describe("a first cycle never counts an early payday as received", () => {
  it.each([21, 22, 23, 24])("10/25 set in Profile, sign-up Jan %i, 2027 -> next payday Jan 25", (day) => {
    const schedule = resolvePaySchedule([], P1025);
    const signup = d(2027, 1, day);
    const tl = cycleTimeline({ periodStart: signup, periodEnd: null }, "QUINCENAL", schedule, signup);
    expect(iso(tl.nextPayday!)).toBe("2027-01-25");
  });

  it("once there's a tap, a start up to 3 days early still counts as received", () => {
    const schedule = resolvePaySchedule([d(2027, 1, 22)], P1025);
    const tl = cycleTimeline({ periodStart: d(2027, 1, 22), periodEnd: null }, "QUINCENAL", schedule, d(2027, 1, 22));
    expect(iso(tl.nextPayday!)).toBe("2027-02-10");
  });
});

describe("cycle length is shown only with an exact payday", () => {
  const at = (schedule: Parameters<typeof cycleTimeline>[2]) =>
    cycleTimeline({ periodStart: d(2027, 1, 12), periodEnd: null }, "QUINCENAL", schedule, d(2027, 1, 20));

  it("none and estimated have no total; known, closed and monthly do", () => {
    expect(at({ kind: "none" }).totalDays).toBeNull();
    expect(at({ kind: "estimated" }).totalDays).toBeNull();
    expect(at({ kind: "known", pattern: P1025, corrected: false }).totalDays).toBe(13); // Jan 12-24
    const closed = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: d(2027, 1, 25) }, "QUINCENAL", null, d(2027, 3, 1));
    expect(closed.totalDays).toBe(18);
    const monthly = cycleTimeline({ periodStart: d(2027, 1, 1), periodEnd: null }, "MONTHLY", null, d(2027, 1, 20));
    expect(monthly.totalDays).toBe(31);
  });

  it("the shown day isn't capped at a guessed length", () => {
    const none = cycleTimeline({ periodStart: d(2027, 1, 1), periodEnd: null }, "QUINCENAL", { kind: "none" }, d(2027, 1, 20));
    expect(none.shownDay).toBe(20);
    const known = cycleTimeline(
      { periodStart: d(2027, 1, 8), periodEnd: null },
      "QUINCENAL",
      { kind: "known", pattern: P1025, corrected: false },
      d(2027, 2, 3),
    );
    expect(known.shownDay).toBe(17); // overdue: stays "Day 17 of 17"
  });
});

describe("cyclePace", () => {
  const known1025 = { kind: "known" as const, pattern: { first: 10, second: 25 } as PaydayPattern, corrected: false };

  it("daily allowance = Safe to spend / days left until the next payday", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 1, 8));
    expect(cyclePace(tl, { now: d(2027, 1, 8), amountLeft: 340, totalExpenses: 0 }).perDay).toBe(20);
  });

  it("never shows a negative daily amount for a quincena budget", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 1, 10));
    expect(cyclePace(tl, { now: d(2027, 1, 10), amountLeft: -50, totalExpenses: 500 }).perDay).toBe(0);
  });

  it("the expected payday itself reads as ended (\"Did you get paid?\"), but nothing closes", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 8), periodEnd: null }, "QUINCENAL", known1025, d(2027, 1, 25));
    expect(tl.daysLeft).toBe(0);
    expect(cyclePace(tl, { now: d(2027, 1, 25), amountLeft: 10, totalExpenses: 0 }).phase).toBe("ended");
  });

  it("monthly budgets keep their old math", () => {
    const tl = cycleTimeline({ periodStart: d(2027, 1, 1), periodEnd: null }, "MONTHLY", null, d(2027, 1, 22));
    const pace = cyclePace(tl, { now: d(2027, 1, 22), amountLeft: -100, totalExpenses: 900 });
    expect(pace.perDay).toBe(-10);
    expect(pace.daysRemaining).toBe(10);
  });
});
