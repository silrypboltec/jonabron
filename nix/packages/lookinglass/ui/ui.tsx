import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

// Thin wrappers over the EVA-UI classes (.eu-btn, .eu-input, .eu-field).
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'nominal' | 'emergency' };

export const Button = ({ variant, className = '', type = 'button', ...rest }: ButtonProps) => (
  <button type={type} data-variant={variant} className={`eu-btn ${className}`} {...rest} />
);

export const Input = ({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={`eu-input ${className}`} {...rest} />
);

export const Field = ({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) => (
  <div className="eu-field">
    <label className="eu-field-label" htmlFor={htmlFor}>{label}</label>
    {children}
  </div>
);

export const Title = ({ children }: { children: ReactNode }) => (
  <h1 className="m-0 text-[28px] leading-none font-bold tracking-[0.06em] text-(--eu-accent) uppercase font-(family-name:--eva-telop)">
    {children}
  </h1>
);

export const Err = ({ children }: { children?: ReactNode }) => (
  <p role="alert" className="eu-txt-alert m-0 max-w-[420px] text-center text-[13px] empty:hidden font-(family-name:--eva-mono)">
    {children}
  </p>
);

export const Center = ({ children }: { children: ReactNode }) => (
  <section className="flex min-h-[calc(100dvh-96px)] flex-col items-center justify-center gap-3">{children}</section>
);

// Brand sigil of ~fogbus-bismut, drawn in the current text colour (see .fb-sigil).
export const Sigil = ({ className = '' }: { className?: string }) => (
  <span role="img" aria-label="~fogbus-bismut sigil" className={`fb-sigil ${className}`} />
);

export const Footer = ({ dark, onToggle }: { dark: boolean; onToggle: () => void }) => (
  <footer className="fb-footer">
    <span>© 2026 <b>Fogbus Bismut Corporation</b></span>
    <span>~fogbus-bismut</span>
    <span>A brighter tomorrow, together.</span>
    <label className="flex cursor-pointer items-center gap-2" title="Dark mode">
      <span>Dark</span>
      <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode" className="eu-switch" onClick={onToggle}>
        <span className="eu-switch-thumb" />
      </button>
    </label>
  </footer>
);
