/**
 * / (로봇팔) 시뮬레이터 화면의 상태 칩 (화면과 무관한 순수 함수)
 */
import type { ChipData } from "../crane/simStatus";
import { DEFAULT_ARM, type FailReason, type Joints, forwardKinematics, toDeg } from "./kinematics";

const MODE_LABEL = { down: "수직 잡기", lock: "각도 유지", free: "자유" } as const;
const PROBLEM_LABEL: Record<FailReason, string> = { unreachable: "닿을 수 없음", joint_limit: "관절 범위 밖", floor: "바닥에 닿음" };

export interface ArmChipInput {
  q: Joints;
  mode: keyof typeof MODE_LABEL;
  play: { status: "idle" | "playing" | "paused"; active: number | null };
  problem: FailReason | null;
  singular: boolean;
  nearLimit: boolean;
}

export function armChips(a: ArmChipInput): { chips: ChipData[]; summary: string } {
  const fk = forwardKinematics(DEFAULT_ARM, a.q);
  const tip = `X ${(fk.x * 1000).toFixed(0)} · Y ${(fk.y * 1000).toFixed(0)} mm`;
  const joints = a.q.map((v) => `${toDeg(v).toFixed(0)}°`).join(" · ");
  const pt = a.play.active === null ? "" : ` P${a.play.active + 1}`;
  const play = a.play.status === "playing" ? `▶ 재생${pt}` : a.play.status === "paused" ? `⏸ 일시정지${pt}` : "대기";
  const state = a.problem ? PROBLEM_LABEL[a.problem] : a.singular ? "특이점 근처" : a.nearLimit ? "관절 한계 근처" : "정상";

  const chips: ChipData[] = [
    { id: "tip", name: "끝점", value: tip },
    { id: "joints", name: "관절", value: joints },
    { id: "mode", name: "모드", value: MODE_LABEL[a.mode] },
    { id: "play", name: "재생", value: play, tone: a.play.status === "idle" ? "muted" : "ok" },
    { id: "state", name: "상태", value: state, tone: state === "정상" ? "ok" : "ng" },
  ];
  const summary = `끝점 ${tip}, 관절 ${joints}, 모드 ${MODE_LABEL[a.mode]}, 재생 ${play}, 상태 ${state}`;
  return { chips, summary };
}
