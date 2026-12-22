import { useId, useState, type ReactNode } from 'react';

interface InfoTipProps {
  label: string;
  children: ReactNode;
  className?: string;
}

export function InfoTip({ label, children, className }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const tooltipId = useId();

  return (
    <span className={`info-tip-wrap ${className ?? ''}`}>
      <button
        type="button"
        className="info-tip-button"
        aria-label={`More information: ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          setPinned((value) => !value);
          setOpen(true);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => {
          if (!pinned) setOpen(false);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setPinned(false);
            setOpen(false);
          }
        }}
      >
        i
      </button>
      {open && (
        <span role="tooltip" id={tooltipId} className="info-tip-popover">
          {children}
        </span>
      )}
    </span>
  );
}
