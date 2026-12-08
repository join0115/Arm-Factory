import type { Metadata } from "next";
import CraneLab from "@/components/CraneLab";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "인형뽑기 — Arm Factory",
  description: "집게 크레인으로 인형을 뽑으면 로봇팔이 희귀도별 진열대에 정리하는 인형뽑기",
};

export default function CranePage() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>🧸 인형뽑기</h1>
        <p className={styles.lead}>
          집게를 움직여 인형을 뽑으면, 출구 옆 <b>로봇팔</b>이 희귀도별 진열대에 정리합니다. 10번 시도해서 점수를 모아 보세요.
        </p>
      </header>
      <CraneLab />
    </main>
  );
}
