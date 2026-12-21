'use client';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Button from './Button';
import styles from './style.module.scss';
import Nav from './Nav';

const menu = {
  open: {
    width: "480px",
    height: "650px",
    top: "-12px",
    left: "-12px",
    transition: { duration: 0.75, type: "tween", ease: [0.76, 0, 0.24, 1] },
  },
  closed: {
    width: "100px",
    height: "40px",
    top: "0px",
    left: "0px",
    transition: { duration: 0.75, delay: 0.35, type: "tween", ease: [0.76, 0, 0.24, 1] },
  },
};

export default function AwwwardsMenu({ unread = 0 }) {
  const [isActive, setIsActive] = useState(false);
  const container = useRef(null);

  useEffect(() => {
    if (!isActive) return;
    const onPointerDown = (event) => {
      if (container.current && !container.current.contains(event.target)) setIsActive(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsActive(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isActive]);

  return (
    <div ref={container} className={styles.header}>
      <motion.div
        id="awwwards-dashboard-nav"
        className={styles.menu}
        variants={menu}
        animate={isActive ? 'open' : 'closed'}
        initial="closed"
        aria-label="Dashboard navigation panel"
      >
        <Button isActive={isActive} toggleMenu={() => setIsActive((active) => !active)} />
        <AnimatePresence>
          {isActive && <Nav unread={unread} closeMenu={() => setIsActive(false)} />}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
