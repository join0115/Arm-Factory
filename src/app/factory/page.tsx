import type { Metadata } from "next";
import FactoryLab from "@/components/FactoryLab";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "공장 라인 — Arm Factory",
  description: "컨베이어 → 비전 검사 → 로봇팔이 정상·불량 부품을 자동 분류하는 공장 라인",
};

export default function FactoryPage() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>🏭 공장 라인</h1>
        <p className={styles.lead}>
          컨베이어로 들어온 부품을 카메라가 검사하고, 로봇팔이 <b>정상</b>과 <b>불량</b> 상자로 나눠 담습니다.
        </p>
      </header>
      <FactoryLab />
    </main>
  );
}
