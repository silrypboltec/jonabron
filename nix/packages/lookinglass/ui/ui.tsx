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
  <section className="flex min-h-[calc(100dvh-40px)] flex-col items-center justify-center gap-3">{children}</section>
);
