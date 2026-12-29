/** Small line icons for the R&D screens, drawn like the app's other icons (src/components/shell/icons.tsx). */

const common = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/** Priority flag: the pennant is filled with the priority's colour (see .rd-flag in research.css). */
export function FlagIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`rd-flag ${className}`}>
      <path d="M5.5 21V4" />
      <path className="rd-flag-fill" d="M5.5 4.5h12l-2.6 4.25 2.6 4.25h-12z" />
    </svg>
  );
}

export function FileIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={className}>
      <path d="M14 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8L14 3.5Z" />
      <path d="M14 3.5V8h4.5M9 13h6M9 16.5h6" />
    </svg>
  );
}

/** Due date marker on the phone's fact pills. */
export function ClockIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

export function PencilIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={className}>
      <path d="M15.5 4.5 19.5 8.5 8.5 19.5H4.5V15.5L15.5 4.5Z" />
      <path d="m13 7 4 4" />
    </svg>
  );
}

export function CloseIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function PaperclipIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={className}>
      <path d="m20 11.5-7.8 7.8a4.75 4.75 0 0 1-6.7-6.7l8.1-8.1a3.2 3.2 0 0 1 4.5 4.5l-8 8a1.6 1.6 0 0 1-2.3-2.3l7.3-7.3" />
    </svg>
  );
}
