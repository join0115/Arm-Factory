/**
 * 통합 라인 배치 (단위 m, 로봇 바닥 = 원점, y 위로 +). 크레인은 /crane 좌표에 CRANE_OFFSET 을 더해 그림.
 *
 *   불량함 희귀 보통 일반   🦾   카메라   하역칸  대기칸 ← 컨베이어 ← 출구(상자 채우기) ┃ 크레인
 *   -0.46 -0.34 -0.22 -0.1   0     0.14     0.28    0.42                   0.72
 */
export const CRANE_OFFSET = 0.3; // /crane 출구 0.42 → 0.72
export const FILL_X = 0.72; // 출구 아래 상자를 채우는 자리
export const UNLOAD = { x: 0.28, y: 0.03 } as const; // 로봇이 상자에서 꺼내는 자리 (y = 상자 바닥 윗면)
export const BOX_GAP = 0.14; // 컨베이어 위 상자 사이 간격 (중심 간)
export const WAIT_X = UNLOAD.x + BOX_GAP; // 앞 상자가 하역 중일 때 다음 상자가 서는 자리
export const BOX_W = 0.1;
export const CONVEYOR_SPEED = 0.06; // m/s

export const CAMERA = { x: 0.14, y: 0.06 } as const; // 위를 보는 카메라 (렌즈 위치)
export const SHOW_Y = 0.16; // 로봇이 인형을 카메라에 보여 주는 높이 (인형 중심)

export const BIN_X = { common: -0.1, uncommon: -0.22, rare: -0.34, reject: -0.46 } as const;
export const BIN_DROP_Y = 0.14; // 칸 위에서 놓는 높이
