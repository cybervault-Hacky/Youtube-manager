import styles from './style.module.scss';
import { motion } from 'framer-motion';
import { links } from './data';
import { perspective } from './anim';
import { usePathname } from 'next/navigation';
import Link from 'next/link';

export default function index({ closeMenu, unread = 0 }) {
  const pathname = usePathname();
  return (
    <nav className={styles.nav} aria-label="Dashboard">
      <div className={styles.body}>
        {links.map((link, i) => {
          const active = link.href === "/dashboard"
            ? pathname === link.href
            : pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <div key={link.href} className={styles.linkContainer}>
              <motion.div
                custom={i}
                variants={perspective}
                initial="initial"
                animate="enter"
                exit="exit"
              >
                <Link
                  href={link.href}
                  onClick={closeMenu}
                  aria-current={active ? "page" : undefined}
                  className={active ? styles.active : undefined}
                >
                  <span>{link.title}</span>
                  {link.href === "/dashboard/notifications" && unread > 0 && (
                    <span className={styles.badge}>{unread > 9 ? "9+" : unread}</span>
                  )}
                </Link>
              </motion.div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
