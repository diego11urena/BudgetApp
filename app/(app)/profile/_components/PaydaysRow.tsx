"use client";

import { useState, useTransition } from "react";
import { PAYDAY_PATTERNS, type PaydayPattern, type PaySchedule } from "@/lib/payday-schedule";
import { useT } from "../../../_components/LocaleProvider";
import { setPaydayPatternAction } from "../actions";

const AUTO = "auto";
const key = (p: PaydayPattern) => `${p.first}-${p.second}`;

/**
 * Optional correction for the paydays learned from "I just got paid"
 * (lib/payday-schedule.ts). Never prompted for -- Home links here from
 * "Not right? Change it". "Learn automatically" clears the correction.
 */
export function PaydaysRow({ schedule }: { schedule: PaySchedule }) {
  const t = useT();
  const [value, setValue] = useState(schedule.kind === "known" && schedule.corrected ? key(schedule.pattern) : AUTO);
  const [pending, startTransition] = useTransition();
  const learned = schedule.kind === "known" && !schedule.corrected ? schedule.pattern : null;

  function handleChange(next: string) {
    setValue(next);
    const formData = new FormData();
    formData.set("pattern", next);
    startTransition(async () => {
      await setPaydayPatternAction(formData);
    });
  }

  return (
    <div className="line-item profile-theme-row" id="paydays">
      <label className="line-item-title" htmlFor="paydays-select">
        {t.profile.paydays}
      </label>
      <select id="paydays-select" value={value} disabled={pending} onChange={(e) => handleChange(e.target.value)}>
        <option value={AUTO}>{t.profile.paydaysAuto}</option>
        {PAYDAY_PATTERNS.map((p) => (
          <option key={key(p)} value={key(p)}>
            {t.profile.paydaysPattern(p.first, p.second)}
          </option>
        ))}
      </select>
      <span className="field-hint">
        {value !== AUTO
          ? t.profile.paydaysCorrectedHint
          : learned
            ? t.profile.paydaysLearnedHint(t.profile.paydaysPattern(learned.first, learned.second))
            : t.profile.paydaysLearningHint}
      </span>
    </div>
  );
}
