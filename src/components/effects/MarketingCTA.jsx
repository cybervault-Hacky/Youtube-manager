'use client';

import { useRef } from 'react';
import Magnetic from './magnetic';
import StickyCursor from './sticky-cursor/StickyCursor';

export default function MarketingCTA({ children }) {
  const target = useRef(null);
  return (
    <div ref={target} className="relative inline-flex" data-sticky-cursor-target>
      <Magnetic>{children}</Magnetic>
      <StickyCursor stickyElement={target} />
    </div>
  );
}
