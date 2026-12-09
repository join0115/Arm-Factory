import type { Metadata } from "next";
import LineLab from "@/components/LineLab";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "전체 라인 — Arm Factory",
  description: "인형뽑기로 뽑은 인형이 상자에 담겨 컨베이어로 가고, 로봇팔이 카메라 검사 결과대로 분류하는 통합 생산 라인",
};

export default function LinePage() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>🔗 전체 라인</h1>
        <p className={styles.lead}>
          뽑은 인형은 상자(로트)에 담겨 컨베이어로 가고, 로봇팔이 카메라에 보여 준 뒤 <b>판정 결과대로</b> 진열대나 불량함에 놓아요.
          검사를 통과한 인형만 점수가 돼요.
        </p>
      </header>
      <LineLab />
    </main>
  );
}
