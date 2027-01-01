"use client";

import { useEffect, useRef, useState } from "react";
import {
  applyCurrencyEntryKey,
  currencyEntryDisplay,
  currencyEntryValue,
  decimalStringToCents,
  digitsFromRawInput,
  type CurrencyEntry,
} from "@/lib/currency-input";

/**
 * An implicit-decimal money input: the user only ever types digits (the
 * numeric-only virtual keyboard, no . or , key needed) and every keystroke
 * appends to an integer number of cents -- typing "125050" produces
 * "1,250.50", exactly like a POS terminal's amount tender field. Backspace
 * removes the last digit the same way ("1,250.50" -> "125.05" -> ...).
 * There's deliberately no cursor-position handling: this widget's whole
 * model is "always append/remove at the end," enforced by selecting the
 * full value on focus and re-pinning the caret to the end after every
 * change (see the effect below) -- so tapping anywhere in the field still
 * behaves the same as tapping at the end.
 *
 * Self-managed like CategoryNameInput (defaultValue + onValueChange, not a
 * value/onChange controlled component): none of this app's money fields
 * need to reset an already-mounted instance's value from outside, and every
 * sheet that holds one already remounts fresh (via key or by being
 * conditionally rendered) whenever it needs a different starting amount.
 *
 * The visible input never carries a `name` -- its own DOM value has commas
 * a decimal point for display, which would corrupt a plain `Number(...)`
 * parse if submitted as-is. When `name` is given, a hidden mirror input
 * carries the clean "1234.56" string instead, so both native
 * `<form action={serverAction}>` submission and `new FormData(formEl)`
 * reads get the same string this app's server actions/schemas already
 * expect -- no server-side changes needed anywhere this replaces a plain
 * text input.
 */
export function CurrencyInput({
  id,
  name,
  defaultValue = "",
  allowEmpty = false,
  onValueChange,
  placeholder,
  autoFocus = false,
  required = false,
  className,
  invalid = false,
  describedBy,
  ariaLabel,
}: {
  id?: string;
  /** When set, a hidden input with this name mirrors the clean decimal value for form submission. */
  name?: string;
  /** A decimal string like "45.50", matching this app's existing amount representation. Parsed once at mount. Omitting it entirely (not even ""), the common case for a brand-new value, floors at "0.00" -- unless allowEmpty is set, in which case it's the same as passing "": genuinely blank. */
  defaultValue?: string;
  /** Set true for a genuinely optional amount (e.g. an unset per-cycle goal contribution) where blank must stay distinct from "$0.00" -- decimalString's own server-side schema rejects an explicit 0 for these fields. Blank starts empty (placeholder shows through) instead of at "0.00", and backspacing below one digit returns to blank rather than floor at "0.00". */
  allowEmpty?: boolean;
  /** Called with the clean "1234.56" decimal string on every change ("" when allowEmpty and currently blank). */
  onValueChange?: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Applied to the hidden mirror input only -- native `required` can't be enforced on a hidden field by the browser, and the visible field is never truly empty in non-allowEmpty mode anyway (it floors at "0.00"). Kept for the handful of plain useActionState forms this replaces, where it's at least documentation of intent even though enforcement now happens server-side. */
  required?: boolean;
  className?: string;
  invalid?: boolean;
  describedBy?: string;
  /** For a field with no visible <label> (e.g. onboarding's inline add row). */
  ariaLabel?: string;
}) {
  // A typed minus sign is kept (validation then refuses it) rather than
  // silently dropped, so "-50" never turns into $0.50.
  const [entry, setEntry] = useState<CurrencyEntry>(() => {
    if (!defaultValue || !defaultValue.trim()) return { cents: allowEmpty ? null : 0, negative: false };
    return { cents: decimalStringToCents(defaultValue), negative: false };
  });
  const inputRef = useRef<HTMLInputElement>(null);
  // Mirrors for the native beforeinput listener below, which is attached
  // once and would otherwise see stale props/state.
  const entryRef = useRef(entry);
  const onValueChangeRef = useRef(onValueChange);
  useEffect(() => {
    entryRef.current = entry;
    onValueChangeRef.current = onValueChange;
  });
  // True from a focus or tap until the next keystroke: that keystroke
  // replaces the whole amount. Tracked here rather than read off the DOM
  // selection, which a tap can collapse to a caret mid-value.
  const replaceNext = useRef(false);

  const display = currencyEntryDisplay(entry);
  const decimalValue = currencyEntryValue(entry);

  // Keeps the caret pinned to the end after every render -- without this,
  // a controlled value that grows/shrinks by more than the browser expects
  // (e.g. a comma appearing where there wasn't one) can leave the caret
  // stranded mid-string, breaking the "keep typing to keep appending" model.
  useEffect(() => {
    const el = inputRef.current;
    if (el && document.activeElement === el) {
      el.setSelectionRange(display.length, display.length);
    }
  }, [display]);

  // Typing and deleting are applied to the amount directly and the DOM edit is
  // cancelled, so where the caret happens to be never matters. A digit
  // landing mid-value used to be re-parsed as part of the number (tapping
  // "1,000.00" then typing 1-2-0-0-0-0 gave $1,001,000,200.00 in CI).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    function onBeforeInput(e: InputEvent) {
      const isInsert = e.inputType.startsWith("insert");
      if (!isInsert && !e.inputType.startsWith("delete")) return; // undo etc.: let onChange reparse
      e.preventDefault();
      const typed = isInsert ? (e.data ?? e.dataTransfer?.getData("text") ?? "") : null;
      const next = applyCurrencyEntryKey(entryRef.current, typed, replaceNext.current, allowEmpty);
      replaceNext.current = false;
      entryRef.current = next; // a fast next keystroke may arrive before the effect re-syncs
      setEntry(next);
      onValueChangeRef.current?.(currencyEntryValue(next));
    }
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, [allowEmpty]);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = digitsFromRawInput(e.target.value);
    const next: CurrencyEntry = {
      cents: digits === "" ? (allowEmpty ? null : 0) : Number(digits),
      negative: digits !== "" && e.target.value.includes("-"),
    };
    setEntry(next);
    onValueChange?.(currencyEntryValue(next));
  }

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        value={display}
        onChange={handleChange}
        onFocus={(e) => {
          replaceNext.current = true;
          e.target.select();
        }}
        // Also on click, not just focus. onFocus fires only on the
        // focus TRANSITION, so a field that's already focused -- any sheet
        // whose amount input carries autoFocus, which is most of them --
        // gets no select() when the user finally taps it. The tap then
        // just drops a caret wherever it landed, and because every
        // keystroke is re-parsed as "all the digits in this string",
        // digits inserted mid-value silently multiply the amount:
        // tapping the untouched "0.00" one character in and typing
        // 1-5-0-0-0 yielded $10,050.00 instead of $150.00. Selecting here
        // too makes a tap behave identically whether or not the field
        // already had focus -- the invariant this widget's own doc comment
        // above claims ("tapping anywhere in the field still behaves the
        // same as tapping at the end") but couldn't keep.
        onClick={(e) => {
          replaceNext.current = true;
          e.currentTarget.select();
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={className}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
      />
      {name && <input type="hidden" name={name} value={decimalValue} required={required} />}
    </>
  );
}
