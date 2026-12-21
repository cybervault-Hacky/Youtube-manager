'use client';

import { useEffect, useRef, useState } from 'react';
import { animate, motion, transform, useMotionValue, useSpring } from 'framer-motion';
import styles from './style.module.scss';

// Adapted from olivierlarose/sticky-cursor; motion values and spring behavior retain the reference implementation.
export default function StickyCursor({ stickyElement }) {
  const [isHovered, setIsHovered] = useState(false);
  const cursor = useRef(null);
  const cursorSize = isHovered ? 60 : 15;
  const mouseX = useMotionValue(-100);
  const mouseY = useMotionValue(-100);
  const scaleX = useMotionValue(1);
  const scaleY = useMotionValue(1);
  const smoothOptions = { damping: 20, stiffness: 300, mass: 0.5 };
  const smoothX = useSpring(mouseX, smoothOptions);
  const smoothY = useSpring(mouseY, smoothOptions);

  useEffect(() => {
    const target = stickyElement?.current;
    if (!target || window.matchMedia('(pointer: coarse)').matches) return;

    const handleEnter = () => setIsHovered(true);
    const handleLeave = () => {
      setIsHovered(false);
      scaleX.set(1);
      scaleY.set(1);
      if (cursor.current) animate(cursor.current, { rotate: 0 }, { duration: 0.15 });
    };
    const handleMove = (event) => {
      const { clientX, clientY } = event;
      const { left, top, height, width } = target.getBoundingClientRect();
      const center = { x: left + width / 2, y: top + height / 2 };
      if (isHovered) {
        const distance = { x: clientX - center.x, y: clientY - center.y };
        const angle = Math.atan2(distance.y, distance.x);
        if (cursor.current) animate(cursor.current, { rotate: `${angle}rad` }, { duration: 0 });
        const magnitude = Math.max(Math.abs(distance.x), Math.abs(distance.y));
        scaleX.set(transform(magnitude, [0, height / 2], [1, 1.3]));
        scaleY.set(transform(magnitude, [0, width / 2], [1, 0.8]));
        mouseX.set(center.x - cursorSize / 2 + distance.x * 0.1);
        mouseY.set(center.y - cursorSize / 2 + distance.y * 0.1);
      } else {
        mouseX.set(clientX - cursorSize / 2);
        mouseY.set(clientY - cursorSize / 2);
      }
    };
    target.addEventListener('mouseenter', handleEnter);
    target.addEventListener('mouseleave', handleLeave);
    window.addEventListener('mousemove', handleMove);
    return () => {
      target.removeEventListener('mouseenter', handleEnter);
      target.removeEventListener('mouseleave', handleLeave);
      window.removeEventListener('mousemove', handleMove);
    };
  }, [stickyElement, isHovered, cursorSize, mouseX, mouseY, scaleX, scaleY]);

  return (
    <motion.div
      aria-hidden="true"
      className={styles.cursor}
      ref={cursor}
      style={{ left: smoothX, top: smoothY, scaleX, scaleY }}
      animate={{ width: cursorSize, height: cursorSize, opacity: 1 }}
      transition={{ width: { type: 'spring', stiffness: 300, damping: 25 }, height: { type: 'spring', stiffness: 300, damping: 25 } }}
    />
  );
}
