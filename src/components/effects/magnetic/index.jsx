'use client';

import { useRef, useState } from 'react';
import { motion } from 'framer-motion';

// Adapted from olivierlarose/magnetic-button (Framer Motion implementation).
export default function Magnetic({ children, strength = 0.1 }) {
  const ref = useRef(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  const handleMouse = (event) => {
    if (!ref.current) return;
    const { clientX, clientY } = event;
    const { height, width, left, top } = ref.current.getBoundingClientRect();
    setPosition({
      x: (clientX - (left + width / 2)) * strength,
      y: (clientY - (top + height / 2)) * strength,
    });
  };

  const reset = () => setPosition({ x: 0, y: 0 });
  return (
    <motion.div
      ref={ref}
      className="relative"
      onMouseMove={handleMouse}
      onMouseLeave={reset}
      animate={position}
      transition={{ type: 'spring', stiffness: 350, damping: 18, mass: 0.5 }}
    >
      {children}
    </motion.div>
  );
}
