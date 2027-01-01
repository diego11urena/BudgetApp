"use client";

import { useEffect, useId, useState } from "react";
import { useSheetVisibility } from "../../_components/useSheet";
import { Sheet } from "../../_components/Sheet";
import { addDays, formatCycleLabel, nowInPanama, PAY_DATE_LOOKBACK_DAYS } from "@/lib/pay-date";
import { useT, useVocab } from "@/app/_components/LocaleProvider";
import { previewJustGotPaidAction } from "../actions";


/**
 * Closing a cycle is the one significant, hard-to-undo action in the app
 * (unlike transaction/budget/goal delete, which have toast+Undo — a true
 * undo here would mean unwinding a whole new cycle plus anything already
 * logged in it, riskier than just confirming first). Uses the same sheet
 * visual language as the rest of the app rather than a native confirm()
 * dialog, which this product deliberately avoids.
 *
 * The copy props (title/body/etc.) default to the QUINCENAL "I just got
 * paid" wording (t.closeQuincena.*) so every existing caller is
 * unaffected -- MONTHLY's "Close this month" flow reuses this same sheet
 * for its date step, but passes t.closeMonth.* instead, since that
 * action means something different (never asks for a paycheck amount
 * afterward) even though the UI is identical.
 */
export function ConfirmJustGotPaidSheet({
  onConfirm,
  onCancel,
  cycleStartDate,
  returnFocusTo = null,
  title,
  kicker,
  body,
  whenLabel,
  confirmLabel,
  cancelLabel,
  summaryRows,
  warning,
}: {
  onConfirm: (payDate: string) => void;
  onCancel: () => void;
  /** "YYYY-MM-DD" -- a pay date can't precede the cycle it closes (it becomes that cycle's end). */
  cycleStartDate?: string;
  returnFocusTo?: HTMLElement | null;
  title?: string;
  /** Uppercase line above the title -- the close sheet names the period and how far through it the user is. */
  kicker?: string;
  body?: string;
  whenLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * What the period is being closed WITH -- income, spent, saved,
   * leftover. Shown above the date field so the decision is made against
   * the actual numbers rather than from memory.
   */
  summaryRows?: Array<{ label: string; value: string; tone?: "saved" | "income" }>;
  /** Shown when something about the period looks unfinished (e.g. an expected paycheck was never logged). */
  warning?: { text: string; actionLabel: string; onAction: () => void } | null;
}) {
  const t = useT().dashboard;
  const vocab = useVocab();
  const { visible, closeThen } = useSheetVisibility();
  // Guards against a fast double-tap on "Yes, I got paid" firing onConfirm
  // twice — closeCycleAndStartNext has no idempotency guard of its own
  // (unlike everything it creates), so two concurrent calls would each
  // close-and-recreate a cycle, leaving one of the two new cycles orphaned.
  const [confirmed, setConfirmed] = useState(false);
  // Defaults to today (the moment this sheet opens), but editable to an
  // actual past payday — see lib/cycles.ts's parsePayDate for why this
  // matters to days-remaining/pace math downstream.
  const [payDate, setPayDate] = useState(() => formatCycleLabel(nowInPanama()));
  const [error, setError] = useState<string | null>(null);
  // Transactions dated on or after the chosen day move to the new cycle --
  // say how many before the user confirms.
  const [movingCount, setMovingCount] = useState(0);
  useEffect(() => {
    let current = true;
    previewJustGotPaidAction(payDate).then((result) => {
      if (current) setMovingCount("error" in result ? 0 : result.movingCount);
    });
    return () => {
      current = false;
    };
  }, [payDate]);
  const uid = useId();
  const dateId = `${uid}-date`;
  const errorId = `${uid}-error`;

  const lookbackMin = formatCycleLabel(addDays(nowInPanama(), -PAY_DATE_LOOKBACK_DAYS));
  const minDate = cycleStartDate && cycleStartDate > lookbackMin ? cycleStartDate : lookbackMin;
  const maxDate = formatCycleLabel(nowInPanama());

  function handleCancel() {
    if (confirmed) return;
    closeThen(onCancel);
  }

  function handleConfirm() {
    if (confirmed) return;
    // There's no <form> here (this button isn't a submit), so the date
    // input's min/max never get a chance to block anything — they're just
    // the picker widget's own hint. Without this check, an out-of-range
    // value would reach justGotPaidAction, which silently substitutes
    // today's date (see lib/pay-date.ts's parsePayDate) with no feedback
    // that the date you picked was ignored.
    if (payDate < minDate || payDate > maxDate) {
      setError(t.editPayInfo.dateRange(minDate, maxDate));
      return;
    }
    setError(null);
    setConfirmed(true);
    closeThen(() => onConfirm(payDate));
  }

  return (
    <Sheet
      visible={visible}
      kicker={kicker}
      title={title ?? t.closeQuincena.title(vocab)}
      titleStyle={{ marginBottom: "0.5rem" }}
      onClose={handleCancel}
      closeOnBackdropClick={!confirmed}
      returnFocusTo={returnFocusTo}
    >
      <p className="field-hint" style={{ marginBottom: "0.5rem" }}>
        {body ?? t.closeQuincena.body(vocab)}
      </p>
      {summaryRows && summaryRows.length > 0 && (
        <dl className="close-summary">
          {summaryRows.map((row) => (
            <div key={row.label} className="close-summary-row">
              <dt>{row.label}</dt>
              <dd className={row.tone ? `close-summary-value close-summary-value--${row.tone}` : "close-summary-value"}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {warning && (
        <div className="close-warning">
          <span className="banner-dot" aria-hidden="true" />
          <span className="close-warning-text">{warning.text}</span>
          <button type="button" className="close-warning-action" onClick={warning.onAction}>
            {warning.actionLabel}
          </button>
        </div>
      )}

      <div className="field">
        <label htmlFor={dateId}>{whenLabel ?? t.closeQuincena.whenPaid}</label>
        <input
          id={dateId}
          type="date"
          value={payDate}
          min={minDate}
          max={maxDate}
          disabled={confirmed}
          className={error ? "is-invalid" : ""}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setPayDate(e.target.value);
            setError(null);
          }}
        />
      </div>
      {error && (
        <p id={errorId} className="error-text" role="alert">
          {error}
        </p>
      )}
      {movingCount > 0 && !error && (
        <p className="field-hint" role="status" style={{ marginBottom: "0.5rem" }}>
          {t.closeQuincena.movingNote(vocab, movingCount)}
        </p>
      )}
      <button type="button" className="button sheet-submit" onClick={handleConfirm} disabled={confirmed}>
        {confirmLabel ?? t.closeQuincena.yes}
      </button>
      <button
        type="button"
        className="button button--secondary sheet-submit"
        onClick={handleCancel}
        disabled={confirmed}
      >
        {cancelLabel ?? t.closeQuincena.cancel}
      </button>
    </Sheet>
  );
}
