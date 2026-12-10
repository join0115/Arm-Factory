/// <reference lib="webworker" />
/**
 * 작업 공간(Web Worker): 교대 근무 계산을 화면과 따로 돌림 → 계산이 느려도 화면은 멈추지 않음.
 * 계산 로직은 runner.ts (테스트됨). 여기는 반복과 메시지 주고받기만.
 */
import { IDLE, type RunMessage, type RunRequest, type RunnerState, progress, startRun, summarize, tick } from "../../lib/dashboard/runner";

const BUDGET_MS = 40; // 한 번에 계산하는 시간 (그 사이에 새 요청을 받을 수 있게 쉬어 감)
let state: RunnerState = IDLE;
let current = -1; // 지금 계산 중인 요청 번호
const post = (m: RunMessage) => postMessage(m);

function loop(id: number) {
  if (id !== current) return; // 더 새 요청이 왔으면 이 계산은 버림
  state = tick(state, state.id, BUDGET_MS, () => performance.now());
  if (state.result && state.finalRun) {
    post({ id, type: "done", result: state.result, summary: summarize(state.finalRun) });
    return;
  }
  post({ id, type: "progress", progress: state.run ? progress(state.run) : 0, clock: state.run?.clock ?? 0, measuringIdeal: typeof state.ideal !== "number" });
  setTimeout(() => loop(id), 0);
}

addEventListener("message", (e: MessageEvent<RunRequest>) => {
  current = e.data.id;
  state = startRun(IDLE, e.data.cfg);
  loop(current);
});
