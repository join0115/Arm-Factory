"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./SiteNav.module.css";

const LINKS = [
  { href: "/line", label: "🔗 전체 라인" },
  { href: "/crane", label: "🧸 인형뽑기" },
  { href: "/factory", label: "🏭 공장" },
  { href: "/dashboard", label: "📊 대시보드" },
  { href: "/", label: "🦾 로봇팔 랩" },
] as const;

/** 모든 페이지 위의 공통 메뉴. 지금 보고 있는 페이지는 aria-current 로 표시 */
export default function SiteNav() {
  const path = usePathname();
  return (
    <header className={styles.bar}>
      <nav className={styles.inner} aria-label="주 메뉴">
        <Link href="/" className={styles.brand}>
          Arm Factory
        </Link>
        <ul className={styles.links}>
          {LINKS.map((l) => {
            const current = path === l.href;
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  className={current ? styles.linkCurrent : styles.link}
                  aria-current={current ? "page" : undefined}
                >
                  {l.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
