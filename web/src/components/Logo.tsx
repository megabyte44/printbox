/** Printbox mark: rounded accent square (the "box") with a paper sheet rising out of it. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Printbox" className={className}>
      <rect width="64" height="64" rx="16" fill="var(--accent)" />
      <path d="M20 12h17l8 8v18H20z" fill="#fff" />
      <path d="M37 12v8h8z" fill="#fff" opacity=".55" />
      <path d="M26 27h13M26 32h13" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M12 38h40v10a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4z" fill="#fff" fillOpacity=".22" />
      <path d="M12 38h40v3H12z" fill="#fff" fillOpacity=".5" />
    </svg>
  );
}

export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={size} />
      <span className="text-[18px] font-semibold tracking-tight">Printbox</span>
    </span>
  );
}
