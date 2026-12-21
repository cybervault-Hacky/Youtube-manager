'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Button from './Button';
import styles from './style.module.scss';
import Nav from './Nav';

export default function AwwwardsMenu({ unread = 0 }) {
  const [isActive, setIsActive] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const container = useRef(null);
  const menuVariants = useMemo(() => ({
    open: {
      width: isMobile ? "100vw" : "480px",
      height: isMobile ? "100dvh" : "650px",
      top: isMobile ? "0px" : "-12px",
      left: isMobile ? "0px" : "-12px",
      transition: { duration: 0.55, type: "tween", ease: [0.76, 0, 0.24, 1] },
    },
    closed: {
      width: "100px",
      height: "40px",
      top: "0px",
      left: "0px",
      transition: { duration: 0.4, delay: 0.2, type: "tween", ease: [0.76, 0, 0.24, 1] },
    },
  }), [isMobile]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (isActive && isMobile) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => { document.body.style.overflow = ""; };
  }, [isActive, isMobile]);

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
        variants={menuVariants}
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
