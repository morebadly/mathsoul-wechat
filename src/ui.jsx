import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { useLanguage } from './i18n.jsx';

export function Button({ children, variant = 'primary', type = 'button', className = '', ...props }) {
  const styles = { primary: 'pri', outline: '', plain: 'ghost', danger: 'danger' };
  return <button type={type} className={`btn ${styles[variant]} ${className}`} {...props}>{children}</button>;
}

export function ActionLink({ children, onClick }) {
  return <button type="button" className="text-link" onClick={onClick}>
    {children}<ArrowRight aria-hidden="true" size={19} />
  </button>;
}

export function RoleChip({ role, prefix }) {
  const { t } = useLanguage();
  return <span className="pill">{prefix && `${t(prefix)} `}{t(role)}</span>;
}

export function SelectBox({ children, ...props }) {
  return <select {...props}>{children}</select>;
}

export function Field({ label, children }) {
  return <label className="field f"><span className="lb">{label}</span>{children}</label>;
}

export function Choices({ label, name, values, value, placeholder, required = true, optionLabels }) {
  const { t } = useLanguage();
  return <Field label={label}><SelectBox name={name} defaultValue={value ?? ''} required={required}>
    {placeholder && <option value="" disabled>{placeholder}</option>}
    {values.map((option) => <option key={option} value={option}>{t(optionLabels?.[option] ?? option)}</option>)}
  </SelectBox></Field>;
}

export function Dialog({ title, onClose, children }) {
  const { t } = useLanguage();
  const element = useRef(null);
  useEffect(() => {
    const dialog = element.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={element} className="dialog" aria-labelledby="dialog-heading"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-content">
      <header className="dialog-heading">
        <h2 id="dialog-heading">{title}</h2>
        <button type="button" className="icon-button" aria-label={t("关闭")} onClick={onClose}><X size={22} /></button>
      </header>
      {children}
    </div>
  </dialog>;
}

export function useSubmit(callback) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(value) {
    setPending(true);
    setError('');
    try {
      await callback(value);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return { submit, pending, error };
}

export function Form({ children, onSubmit, label, className = '', secondary, submitVariant, submitDisabled }) {
  const { t, feedback } = useLanguage();
  const { submit, pending, error } = useSubmit(onSubmit);
  return <form className={`form ${className}`} onSubmit={(event) => {
    event.preventDefault();
    submit(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    {children}
    {error && <p className="form-error" role="alert">{feedback(error)}</p>}
    <div className="row form-actions">
      <Button type="submit" variant={submitVariant} disabled={pending || submitDisabled}>{pending ? t("正在提交…") : label}</Button>
      {secondary}
    </div>
  </form>;
}

export function Empty({ title, children, action }) {
  return <div className="empty">
    <h3>{title}</h3>
    {children && <p>{children}</p>}
    {action}
  </div>;
}
