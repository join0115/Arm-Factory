import ArmLab from "@/components/ArmLab";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Arm Factory · 1주차</p>
        <h1 className={styles.title}>🦾 관절 로봇팔 랩</h1>
        <p className={styles.lead}>
          3관절 평면 로봇팔을 직접 움직여 보세요. 슬라이더는 <b>순기구학</b>(관절 각도 → 끝점 위치),
          캔버스 드래그는 <b>역기구학</b>(끝점 위치 → 관절 각도)으로 계산합니다.
        </p>
      </header>
      <ArmLab />
    </main>
  );
}
