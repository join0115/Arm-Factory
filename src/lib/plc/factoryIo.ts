/**
 * 공장 상태 → PLC 입력 (읽기만, 공장 제어 코드는 바꾸지 않음) / 공장이 실제로 한 동작 (일치 검증용)
 */
import { type FactoryState } from "../factory/factory";
import { partAtSensor, stepLine } from "../factory/line";
import { type Bits } from "./scan";

export function readInputs(fs: FactoryState, panel: { start: boolean; estop: boolean }): Bits {
  const p = partAtSensor(fs.line);
  const shot = p ? fs.inspections[p.id] : undefined;
  return {
    X0: p !== null,
    X1: shot !== undefined,
    X2: shot?.verdict === "ok",
    X3: fs.cell.phase === "wait",
    X4: panel.estop,
    X5: panel.start,
    X6: fs.cell.held !== null,
  };
}

/**
 * 공장이 센서를 읽는 순간의 상태. 공장 계산(stepFactory)은 한 걸음 안에서
 * 벨트 이동 → 센서 확인 → 로봇 결정 순서라서, PLC 도 벨트가 움직인 직후에 입력을 읽어야 같은 결정을 함.
 * (벨트 이동 계산을 읽기용으로 한 번 더 할 뿐, 공장 상태는 바꾸지 않음)
 */
export const sensingView = (fs: FactoryState, dt: number): FactoryState => ({ ...fs, line: stepLine(fs.line, dt) });

/** prev → next 한 걸음 동안 공장이 실제로 한 일 */
export function actualOutputs(prev: FactoryState, next: FactoryState): { belt: boolean; pickStarted: boolean; toOk: boolean | null } {
  return {
    belt: next.line.moving,
    pickStarted: prev.cell.phase === "wait" && next.cell.phase === "approach",
    toOk: prev.cell.held ? prev.cell.held.verdict === "ok" : null, // 들고 있는 부품의 목적지 (래더와 같은 순간 기준)
  };
}
