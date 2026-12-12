import React, { useEffect, useRef } from 'react';
import { useGuide } from '../../hooks/useGuide';

interface Props {
  id: string;
  children: React.ReactNode;
  className?: string;
  /** Scroll into view when highlighted (off for repeated items, so only one scrolls). */
  scroll?: boolean;
}

/** Wraps an element the voice guide can point at: ring + pulse while it is being talked about. */
export const Highlight: React.FC<Props> = ({ id, children, className = '', scroll = true }) => {
  const { highlight } = useGuide();
  const ref = useRef<HTMLDivElement>(null);
  const active = highlight === id;
  useEffect(() => {
    if (active && scroll) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [active, scroll]);
  return (
    <div ref={ref} data-guide={id} className={`rounded-2xl transition-shadow ${active ? 'guide-highlight' : ''} ${className}`}>
      {children}
    </div>
  );
};
