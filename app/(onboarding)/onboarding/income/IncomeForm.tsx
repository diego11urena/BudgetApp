"use client";

import { useActionState, useRef, useState } from "react";
import { saveIncomeAction, type IncomeFormState } from "./actions";
import { CurrencyInput } from "@/app/(app)/_components/CurrencyInput";
import { MoneyField } from "@/app/(app)/_components/MoneyField";
import { useT } from "@/app/_components/LocaleProvider";
import type { BudgetFrequency } from "@/lib/quincena-pace";
import type { IncomeFrequency } from "@/app/generated/prisma/client";
import { centsToDisplay, decimalStringToCents } from "@/lib/currency-input";

const initialState: IncomeFormState = undefined;

export interface IncomeFormInitial {
  netPayAmount?: string;
  budgetFrequency: BudgetFrequency;
  payFrequency: IncomeFrequency;
}

const BUDGET_FREQUENCY_VALUES: BudgetFrequency[] = ["QUINCENAL", "MONTHLY"];
const PAY_FREQUENCY_VALUES: IncomeFrequency[] = ["SEMIMONTHLY", "MONTHLY"];

const PAY_FREQUENCY_LABEL_KEY: Record<IncomeFrequency, "monthly" | "semimonthly"> = {
  MONTHLY: "monthly",
  SEMIMONTHLY: "semimonthly",
};

export function IncomeForm({ initial }: { initial?: IncomeFormInitial }) {
  const t = useT();
  const [state, formAction, pending] = useActionState(saveIncomeAction, initialState);
  const [payFrequency, setPayFrequency] = useState<IncomeFrequency>(initial?.payFrequency ?? "SEMIMONTHLY");
  // A once-a-month earner has no second paycheck to split a quincena
  // around -- MONTHLY pay only ever pairs with MONTHLY budget. Seeded from
  // payFrequency too (not just initial?.budgetFrequency) so a stored state
  // that predates this rule can't render this picker already showing an
  // unsupported combination.
  const [budgetFrequency, setBudgetFrequency] = useState<BudgetFrequency>(
    initial?.payFrequency === "MONTHLY" ? "MONTHLY" : (initial?.budgetFrequency ?? "QUINCENAL"),
  );
  // Reflects the picker's own live (not-yet-submitted) selection below, not
  // the account's already-stored setting -- so the label/hint text updates
  // the instant someone taps "Monthly," before they've saved anything.
  const vocab = t.periodVocab[budgetFrequency === "MONTHLY" ? "monthly" : "quincenal"];

  // Cents-style typing stays; a typed "1200" is $12.00, so Continue stops
  // once on an amount under $100 to ask, and a negative one is refused.
  const [amount, setAmount] = useState(initial?.netPayAmount ?? "");
  const isNegative = amount.startsWith("-");
  const cents = decimalStringToCents(amount);
  const looksSmall = !isNegative && cents > 0 && cents < 100_00;
  const error = isNegative ? t.validations.amountNegative : state?.error;
  const [askingSmall, setAskingSmall] = useState(false);
  // The amount the user said "Yes" to -- a ref, so the submit it triggers sees it right away.
  const confirmedSmall = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function handleAmountChange(value: string) {
    setAmount(value);
    setAskingSmall(false); // a new amount gets its own question
  }

  function handlePayFrequencyChange(value: IncomeFrequency) {
    setPayFrequency(value);
    if (value === "MONTHLY") setBudgetFrequency("MONTHLY");
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={(e) => {
        if (isNegative) {
          e.preventDefault();
        } else if (looksSmall && confirmedSmall.current !== amount) {
          e.preventDefault();
          setAskingSmall(true);
        }
      }}
    >
      <div className="field onboarding-income-field">
        <label htmlFor="netPayAmount">{t.onboarding.income.label(vocab)}</label>
        <MoneyField size="lg" className={error ? "is-invalid" : ""}>
          <CurrencyInput
            id="netPayAmount"
            name="netPayAmount"
            defaultValue={initial?.netPayAmount}
            onValueChange={handleAmountChange}
            required
            invalid={!!error}
            describedBy={error ? "income-amount-error" : undefined}
          />
        </MoneyField>
        <span className="field-hint">{t.onboarding.income.typingHint}</span>
        <span className="field-hint">{t.onboarding.income.hint(vocab)}</span>
      </div>

      {/* Asked first -- budget frequency's own options below depend on this
          answer (once-a-month pay only ever pairs with a monthly budget),
          so the picker that constrains the other one comes first. */}
      <div className="field">
        <label>{t.onboarding.income.payCadenceLabel}</label>
        <input type="hidden" name="payFrequency" value={payFrequency} />
        <div className="theme-picker" role="group" aria-label={t.onboarding.income.payCadenceLabel}>
          {PAY_FREQUENCY_VALUES.map((value) => (
            <button
              key={value}
              type="button"
              className={`theme-picker-option${payFrequency === value ? " is-active" : ""}`}
              aria-pressed={payFrequency === value}
              onClick={() => handlePayFrequencyChange(value)}
            >
              {t.common.payFrequency[PAY_FREQUENCY_LABEL_KEY[value]]}
            </button>
          ))}
        </div>
      </div>

      {/* Monthly pay has no second paycheck to split a quincena around, so
          the budget is always monthly -- hidden rather than shown with a
          disabled option, which read like a bug. The hidden input still
          submits it. */}
      <input type="hidden" name="budgetFrequency" value={budgetFrequency} />
      {payFrequency !== "MONTHLY" && (
        <div className="field">
          <label>{t.onboarding.income.cadenceLabel}</label>
          <div className="theme-picker" role="group" aria-label={t.onboarding.income.cadenceLabel}>
            {BUDGET_FREQUENCY_VALUES.map((value) => (
              <button
                key={value}
                type="button"
                className={`theme-picker-option${budgetFrequency === value ? " is-active" : ""}`}
                aria-pressed={budgetFrequency === value}
                onClick={() => setBudgetFrequency(value)}
              >
                {value === "QUINCENAL" ? t.common.budgetFrequency.quincenal : t.common.budgetFrequency.monthly}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p id="income-amount-error" className="error-text" role="alert">
          {error}
        </p>
      )}

      {askingSmall && looksSmall ? (
        <div className="form-actions form-actions--stacked" role="group" aria-labelledby="income-small-check">
          <p id="income-small-check" className="field-hint" role="status">
            {t.onboarding.income.smallAmountCheck(`$${centsToDisplay(cents)}`)}
          </p>
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => {
              confirmedSmall.current = amount;
              setAskingSmall(false);
              formRef.current?.requestSubmit();
            }}
          >
            {t.onboarding.income.smallAmountYes}
          </button>
          <button
            type="button"
            className="button button--secondary"
            disabled={pending}
            onClick={() => {
              setAskingSmall(false);
              document.getElementById("netPayAmount")?.focus();
            }}
          >
            {t.onboarding.income.smallAmountFix}
          </button>
        </div>
      ) : (
        <div className="form-actions form-actions--stacked">
          <button type="submit" className="button" disabled={pending}>
            {pending ? t.onboarding.income.saving : t.onboarding.income.continue}
          </button>
        </div>
      )}
    </form>
  );
}
