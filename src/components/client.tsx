"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function TabLink({ href, children }: { href: string; children: ReactNode }) {
  const path = usePathname();
  const on = path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} className={`tab ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
      {children}
    </Link>
  );
}

/** Shows `?m=...` messages that server actions redirect with, then clears them. */
export function Flash() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const message = params.get("m");

  useEffect(() => {
    if (!message) return;
    const rest = new URLSearchParams(params.toString());
    rest.delete("m");
    const qs = rest.toString();
    const t = setTimeout(() => router.replace(qs ? `${path}?${qs}` : path, { scroll: false }), 4000);
    return () => clearTimeout(t);
  }, [message, params, path, router]);

  if (!message) return null;
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}

export function SubmitButton({
  children,
  className = "btn primary block",
  pendingText,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  pendingText?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || rest.disabled} {...rest}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

export function Stepper({
  name,
  label,
  sub,
  icon,
  initial,
  usual,
  min = 0,
  max = 6,
  onChange,
}: {
  name?: string;
  label: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  initial: number;
  usual?: number;
  min?: number;
  max?: number;
  onChange?: (value: number) => void;
}) {
  const [value, setValue] = useState(initial);
  const set = (v: number) => {
    const next = Math.max(min, Math.min(max, v));
    setValue(next);
    onChange?.(next);
  };
  const text = typeof label === "string" ? label : "this";
  return (
    <div className="stepper">
      {icon}
      <span className="grow" style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>{label}</span>
        {sub && <span className="tiny muted">{sub}</span>}
      </span>
      <button type="button" className="icon-btn" aria-label={`Fewer: ${text}`} onClick={() => set(value - 1)} disabled={value <= min}>
        −
      </button>
      <span className={`value ${usual !== undefined && usual !== value ? "changed" : ""}`} aria-live="polite">
        {value}
      </span>
      <button type="button" className="icon-btn" aria-label={`More: ${text}`} onClick={() => set(value + 1)} disabled={value >= max}>
        +
      </button>
      {name && <input type="hidden" name={name} value={value} />}
    </div>
  );
}
