/**
 * 래더 프로그램 = 데이터 (줄 목록). 실행은 scan.ts.
 * 표기: X = 입력, Y = 출력, M = 내부 기억, T = 타이머 (IEC 61131-3 용어: a접점·b접점·코일·SET·RST·TON)
 */
export type Addr = `X${number}` | `Y${number}` | `M${number}` | `T${number}`;

export type Cond =
  | { kind: "no"; addr: Addr } // a접점: 신호 1이면 통함
  | { kind: "nc"; addr: Addr } // b접점: 신호 0이면 통함
  | { kind: "and"; items: Cond[] } // 직렬
  | { kind: "or"; items: Cond[] }; // 병렬

export type Coil =
  | { kind: "out"; addr: Addr } // 출력 코일: 줄이 통하면 1, 아니면 0
  | { kind: "set"; addr: Addr } // 래치: 통하면 1로 (꺼져도 유지)
  | { kind: "rst"; addr: Addr } // 래치 해제: 통하면 0으로
  | { kind: "ton"; addr: Addr; preset: number }; // 켜짐 지연 타이머: preset 초 이상 계속 통하면 1

export interface Rung {
  cond: Cond;
  coil: Coil;
  note: string; // 이 줄이 하는 일 (한 문장)
}
export type Program = Rung[];

export const no = (addr: Addr): Cond => ({ kind: "no", addr });
export const nc = (addr: Addr): Cond => ({ kind: "nc", addr });
export const and = (...items: Cond[]): Cond => ({ kind: "and", items });
export const or = (...items: Cond[]): Cond => ({ kind: "or", items });
