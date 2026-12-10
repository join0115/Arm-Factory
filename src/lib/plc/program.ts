/**
 * 공장 라인용 래더 프로그램 (스펙: docs/superpowers/specs/2026-12-10-plc-design.md)
 * PLC 는 순서·안전만 맡고, 움직임은 로봇 컨트롤러(factory.ts), 판정은 카메라가 맡음
 */
import { type Addr, type Program, and, nc, no, or } from "./ladder";

export const FACTORY_PROGRAM: Program = [
  { cond: no("X5"), coil: { kind: "rst", addr: "M2" }, note: "운전 버튼을 누르면 알람을 지움 — 원인이 남아 있으면 3초 뒤 다시 켜짐" },
  { cond: and(or(no("X5"), no("M0")), nc("X4"), nc("M2")), coil: { kind: "out", addr: "M0" }, note: "자기유지: 운전 버튼을 떼도 계속 운전, 비상정지나 알람이면 끊김" },
  { cond: and(no("M0"), nc("X0")), coil: { kind: "out", addr: "Y0" }, note: "센서에 부품이 없을 때만 벨트 운전 (부품이 오면 그 자리에 멈춤)" },
  { cond: and(no("M0"), no("X0"), no("X1"), no("X3")), coil: { kind: "out", addr: "Y1" }, note: "부품 도착 + 판정 끝 + 로봇 대기 → 로봇에게 집기 시작 신호" },
  { cond: and(no("Y1"), no("X2")), coil: { kind: "set", addr: "M1" }, note: "집기 시작할 때 판정이 OK면 기억 (부품을 내려놓을 때까지 필요)" },
  { cond: and(no("Y1"), nc("X2")), coil: { kind: "rst", addr: "M1" }, note: "집기 시작할 때 판정이 NG면 기억을 지움" },
  { cond: and(no("X6"), no("M1")), coil: { kind: "out", addr: "Y2" }, note: "부품을 들고 있고 OK 기억 → 정상 상자로" },
  { cond: and(no("X6"), nc("M1")), coil: { kind: "out", addr: "Y3" }, note: "부품을 들고 있고 NG → 불량 상자로" },
  { cond: and(no("X0"), nc("X1"), nc("M2")), coil: { kind: "ton", addr: "T0", preset: 3 }, note: "부품이 왔는데 판정이 3초간 안 옴 = 센서 이상 의심 (켜짐 지연 타이머, 알람 중에는 0부터 다시)" },
  { cond: no("T0"), coil: { kind: "set", addr: "M2" }, note: "센서 이상이면 알람을 기억 (원인이 사라져도 확인 전까지 유지)" },
  { cond: no("M2"), coil: { kind: "out", addr: "Y4" }, note: "알람 기억이 있으면 경광등" },
];

export interface IoPoint {
  addr: Addr;
  name: string;
  device: string; // 연결된 현장 기기
  dir: "in" | "out" | "mem";
}

export const IO_TABLE: IoPoint[] = [
  { addr: "X0", name: "부품 도착", device: "광센서", dir: "in" },
  { addr: "X1", name: "판정 끝", device: "카메라", dir: "in" },
  { addr: "X2", name: "판정 OK", device: "카메라", dir: "in" },
  { addr: "X3", name: "로봇 대기 중", device: "로봇 컨트롤러", dir: "in" },
  { addr: "X4", name: "비상정지", device: "비상정지 버튼", dir: "in" },
  { addr: "X5", name: "운전", device: "운전 버튼", dir: "in" },
  { addr: "X6", name: "부품 보유", device: "로봇 컨트롤러", dir: "in" },
  { addr: "Y0", name: "벨트 운전", device: "벨트 모터", dir: "out" },
  { addr: "Y1", name: "집기 시작", device: "로봇 컨트롤러", dir: "out" },
  { addr: "Y2", name: "정상 상자로", device: "로봇 컨트롤러", dir: "out" },
  { addr: "Y3", name: "불량 상자로", device: "로봇 컨트롤러", dir: "out" },
  { addr: "Y4", name: "알람", device: "경광등", dir: "out" },
  { addr: "M0", name: "운전 중", device: "", dir: "mem" },
  { addr: "M1", name: "OK 기억", device: "", dir: "mem" },
  { addr: "M2", name: "알람 기억", device: "", dir: "mem" },
  { addr: "T0", name: "센서 이상 3초", device: "", dir: "mem" },
];
