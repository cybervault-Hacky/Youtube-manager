import { motion } from 'framer-motion';
import styles from './style.module.scss';

export default function Button({ isActive, toggleMenu }) {
  return (
    <button
      type="button"
      className={styles.button}
      onClick={toggleMenu}
      aria-expanded={isActive}
      aria-controls="awwwards-dashboard-nav"
      aria-label={isActive ? 'Close dashboard navigation' : 'Open dashboard navigation'}
    >
      <motion.div
        className={styles.slider}
        animate={{ top: isActive ? "-100%" : "0%" }}
        transition={{ duration: 0.5, type: "tween", ease: [0.76, 0, 0.24, 1] }}
      >
        <div className={styles.el}><PerspectiveText label="Menu" /></div>
        <div className={styles.el}><PerspectiveText label="Close" /></div>
      </motion.div>
    </button>
  );
}

function PerspectiveText({ label }) {
  return (
    <div className={styles.perspectiveText}>
      <p>{label}</p>
      <p>{label}</p>
    </div>
  );
}
