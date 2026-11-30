import { useId } from 'react';

export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div>
      {label && <label htmlFor={htmlFor} className="label">{label}</label>}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-400" role="alert">{error}</p>}
    </div>
  );
}

export function TextInput({ label, hint, error, className = '', ...props }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <input id={id} className={`input ${className}`} {...props} />
    </Field>
  );
}

export function TextArea({ label, hint, error, rows = 4, className = '', ...props }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <textarea id={id} rows={rows} className={`input resize-y ${className}`} {...props} />
    </Field>
  );
}

export function SelectInput({ label, hint, error, options, className = '', ...props }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <select id={id} className={`input ${className}`} {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-navy-900">
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Toggle({ label, description, checked, onChange, disabled }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm font-medium text-slate-100">{label}</span>
        {description && <span className="block text-xs text-slate-400">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${checked ? 'bg-brand-500' : 'bg-navy-600'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}
