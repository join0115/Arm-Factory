import ArmLab from "@/components/ArmLab";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>🦾 관절 로봇팔 랩</h1>
        <p className={styles.lead}>
          3관절 평면 로봇팔을 직접 움직여 보세요. 슬라이더는 <b>순기구학</b>(관절 각도 → 끝점 위치),
          캔버스 드래그는 <b>역기구학</b>(끝점 위치 → 관절 각도)으로 계산합니다. 위치를 저장해 두면
          <b>티칭 펜던트</b>로 순서대로 재생할 수 있어요.
        </p>
      </header>
      <ArmLab />
    </main>
  );
}
