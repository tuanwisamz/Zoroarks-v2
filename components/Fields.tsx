"use client";

import { useId, type ReactNode } from "react";
import { Icon } from "./icons";
import styles from "./Fields.module.css";

interface ChoiceProps<Value extends string> {
  label: string;
  options: Record<Value, string>;
  value: Value;
  onChange: (value: Value) => void;
  /** Side by side, for short words. */
  row?: boolean;
}

/** One choice out of a few, all visible. */
export function Choice<Value extends string>({ label, options, value, onChange, row = false }: ChoiceProps<Value>) {
  const name = useId();
  return (
    <fieldset className={styles.group} data-row={row}>
      <legend>{label}</legend>
      {(Object.keys(options) as Value[]).map((option) => (
        <label key={option} className={styles.choice}>
          <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
          {options[option]}
        </label>
      ))}
    </fieldset>
  );
}

interface CheckFieldProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  help?: ReactNode;
}

/** One thing to switch on or off. */
export function CheckField({ label, checked, onChange, help }: CheckFieldProps) {
  const id = useId();
  return (
    <div className={styles.check}>
      <label className={styles.choice}>
        <input type="checkbox" checked={checked} aria-describedby={help ? id : undefined} onChange={(event) => onChange(event.target.checked)} />
        {label}
      </label>
      {help && (
        <p id={id} className={styles.help}>
          {help}
        </p>
      )}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Shows the number keys only, and checks nothing by itself. */
  numeric?: boolean;
  help?: ReactNode;
  /** What is wrong with the value, and what to do about it. */
  problem?: ReactNode;
}

export function TextField({ label, value, onChange, numeric, help, problem }: TextFieldProps) {
  const id = useId();
  const described = [help && `${id}-help`, problem && `${id}-problem`].filter(Boolean).join(" ");
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode={numeric ? "numeric" : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        aria-invalid={!!problem}
        aria-describedby={described || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {problem && (
        <p id={`${id}-problem`} className={styles.wrong}>
          <Icon name="error" />
          {problem}
        </p>
      )}
      {help && (
        <p id={`${id}-help`} className={styles.help}>
          {help}
        </p>
      )}
    </div>
  );
}

/** Small fields and a button on one line. */
export const Inline = ({ children }: { children: ReactNode }) => <div className={styles.inline}>{children}</div>;

export const Help = ({ children }: { children: ReactNode }) => <p className={styles.help}>{children}</p>;

/** Reads a whole number, or returns undefined when it is something else or out of bounds. */
export function wholeNumber(text: string, least: number, most: number): number | undefined {
  if (!/^\s*\d{1,9}\s*$/.test(text)) return undefined;
  const value = Number(text);
  return value >= least && value <= most ? value : undefined;
}
