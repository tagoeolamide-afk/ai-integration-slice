type IconProps = { className?: string };

const base = {
  viewBox: "0 0 20 20",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function UploadIcon({ className = "size-5" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M10 13V3.75M6.25 7.25 10 3.5l3.75 3.75" />
      <path d="M3.5 12.5v2.25c0 .97.78 1.75 1.75 1.75h9.5c.97 0 1.75-.78 1.75-1.75V12.5" />
    </svg>
  );
}

export function ImageIcon({ className = "size-5" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <rect x="3" y="3.5" width="14" height="13" rx="2" />
      <circle cx="7.5" cy="8" r="1.25" />
      <path d="m3.5 14.5 4-4 3 3 2-2 4 4" />
    </svg>
  );
}

export function PdfIcon({ className = "size-5" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M5.25 2.75h6.5l3.5 3.5v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-12.5a1 1 0 0 1 1-1Z" />
      <path d="M11.5 2.75v3.5h3.5" />
      <path d="M7 11h6M7 14h4" />
    </svg>
  );
}

export function FileXIcon({ className = "size-5" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M5.25 2.75h6.5l3.5 3.5v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-12.5a1 1 0 0 1 1-1Z" />
      <path d="m8 10 4 4M12 10l-4 4" />
    </svg>
  );
}

export function XIcon({ className = "size-4" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

export function AlertIcon({ className = "size-4" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <circle cx="10" cy="10" r="7.25" />
      <path d="M10 6.25v4.5" />
      <circle cx="10" cy="13.5" r=".6" fill="currentColor" />
    </svg>
  );
}

export function CheckCircleIcon({ className = "size-4" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <circle cx="10" cy="10" r="7.25" />
      <path d="m7 10.25 2 2 4-4.25" />
    </svg>
  );
}

export function PlusIcon({ className = "size-4" }: IconProps) {
  return (
    <svg className={className} {...base}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}
