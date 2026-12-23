import { useEffect, useState, type ReactNode } from 'react';

interface FieldProps {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}

export function Field({ label, hint, children, className = '' }: FieldProps) {
  return (
    <label className={`field ${className}`.trim()}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

interface NumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}

/**
 * Numeric input that allows temporarily invalid text while typing, commits
 * only valid in-range values and clamps/resets on blur.
 */
export function NumberInput({ value, onChange, min, max, step = 1, suffix }: NumberInputProps) {
  const [text, setText] = useState(() => String(value));

  useEffect(() => {
    setText((current) => {
      const parsed = Number(current);
      return current.trim() !== '' && Number.isFinite(parsed) && parsed === value
        ? current
        : String(value);
    });
  }, [value]);

  const commit = (raw: string) => {
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    if (parsed < min || parsed > max) return;
    onChange(parsed);
  };

  return (
    <span className="input-affix">
      <input
        className="input input-number"
        type="number"
        inputMode="decimal"
        value={text}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          commit(next);
        }}
        onBlur={() => {
          const parsed = Number(text);
          if (text.trim() === '' || !Number.isFinite(parsed)) {
            setText(String(value));
            return;
          }
          const clamped = Math.min(max, Math.max(min, parsed));
          setText(String(clamped));
          if (clamped !== value) onChange(clamped);
        }}
      />
      {suffix ? <span className="input-suffix">{suffix}</span> : null}
    </span>
  );
}

export function CheckboxRow({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <label className="check-row">
      <input
        type="checkbox"
        className="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
