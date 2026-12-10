import type { Metadata } from "next";
import Dashboard from "@/components/dashboard/Dashboard";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "OEE 대시보드 — Arm Factory",
  description: "공장 라인 8시간 교대 근무를 계산해 OEE(가동률 × 성능 × 품질)와 손실 원인을 보여 주는 대시보드",
};

export default function DashboardPage() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>📊 OEE 대시보드</h1>
        <p className={styles.lead}>
          공장 라인의 로봇 분류 셀을 8시간 근무로 돌려 <b>OEE(설비 종합 효율)</b>를 계산합니다. 걸림·재보정·점심 정지가 섞여 있고,
          조건을 바꿔 다시 돌리면 어떤 손실이 줄고 느는지 비교할 수 있어요.
        </p>
      </header>
      <Dashboard />
    </main>
  );
}
