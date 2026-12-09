# OEE 대시보드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/dashboard` 에서 공장 라인 8시간 교대 근무를 계산해 OEE(가동률 × 성능 × 품질)와 손실 원인을 보여 주고, 조건을 바꿔 다시 돌려 비교한다.

**Architecture:** 기존 공장 계산(`stepFactory`)을 바깥에서 감싸는 순수 함수 층 `src/lib/dashboard/` (정지 일정 → 교대 근무 실행 → OEE 계산)을 만들고, 화면은 그 결과만 그린다. 계산은 프레임마다 조금씩 나눠 돌려 화면이 얼지 않게 한다. 그래프는 SVG 직접.

**Tech Stack:** Next.js 16, TypeScript, React, Vitest, SVG (새 의존성 없음)

**Spec:** `docs/superpowers/specs/2026-12-09-dashboard-design.md`

## Global Constraints
- 새 npm 의존성 금지. 그래프는 SVG 직접.
- `src/lib/**` 와 테스트는 **상대 경로 import** (vitest 에 `@/` 별칭 없음). 컴포넌트는 `@/` 사용 가능.
- 주석·화면 문구는 한국어, 초보자도 읽히게.
- 같은 시드 = 같은 결과 (난수는 `src/lib/factory/line.ts` 의 `rand(state): [number, number]` 사용).
- 기존 공장 동작·테스트는 그대로 (`createFactory(seed)` 결과가 바뀌면 안 됨).
- **테스트 하나는 로컬에서 1초 미만** (CI 5초 제한 교훈). 많이 반복하는 검사는 일반 비교로 보고 끝에 `expect` 한 번.
- 다크 테마: 기존 CSS 변수(`globals.css`, `src/components/sim/*`) 재사용.
- 차트 작업(Task 6) 전에 `dataviz` 스킬을 읽고 따른다: 단일 축, 범례 또는 직접 라벨, 상태 색은 상태에만, 팔레트 검증 스크립트 실행.
- 각 Task 끝: `npx vitest run`, `npx tsc --noEmit`, `npx eslint src` 통과. 화면 Task 는 `npm run build` 도.

## Review Focus
1. 정지가 겹치거나 점심 중에 걸림이 오면 → 끝난 직후로 밀리고, 근무 끝을 넘는 정지는 잘림 (Task 2 테스트)
2. "다시 돌리기"를 계산 도중 또 누르면 → 앞 계산은 버려지고 새 계산만 결과가 됨 (Task 5 테스트: 실행 번호)
3. 재보정 "안 함" → 잡음이 상한 60에서 멈추고, 오판이 늘어 품질이 떨어짐 (Task 3·4 테스트)
4. 성능이 100% 를 넘지 않음: 이상 사이클을 같은 공장 설정·직선 100% 로 잼 (Task 4 테스트)
5. 계산 중 화면이 얼지 않음: 한 프레임 계산 예산 ≤ 약 30ms (Task 5, 브라우저 확인)

---

### Task 1: 공장 생성에 직선 속도 옵션

**Files:**
- Modify: `src/lib/factory/factory.ts` (`LIN_SPEED` 상수 사용부 `planMotions`, `createFactory`)
- Test: `src/lib/factory/factory.test.ts`

**Interfaces:**
- Produces: `createFactory(seed: number, camera?: CameraConfig, opts?: { linSpeed?: number }): FactoryState` — `linSpeed` 기본 50 (지금과 같음), `planMotions(P, linSpeed)` 로 전달

- [ ] **Step 1: 실패하는 테스트**
  - `"직선 속도 옵션: 안 주면 지금과 똑같음"` — `createFactory(7)` 와 `createFactory(7, DEFAULT_CAMERA, {})` 를 각각 600초 `stepFactory(…, 1/60)` 로 돌려 `stats` 와 `bins` 길이가 같음
  - `"직선 100% 는 사이클이 더 짧음"` — 각각 600초 돌린 평균 사이클: 100% < 50% 이고, 100% 평균이 5.0~6.2초
- [ ] **Step 2: 실행 → 실패 확인** `npx vitest run src/lib/factory/factory.test.ts`
- [ ] **Step 3: 구현** — `planMotions(P, linSpeed)` 로 바꾸고 `createFactory` 가 `opts?.linSpeed ?? LIN_SPEED` 전달
- [ ] **Step 4: 통과 확인** + 전체 테스트
- [ ] **Step 5: 커밋** `feat(factory): 직선 속도 옵션 (기본 50%, 대시보드 이상 사이클용)`

### Task 2: 정지 일정 (`stops.ts`)

**Files:**
- Create: `src/lib/dashboard/stops.ts`, Test: `src/lib/dashboard/stops.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type StopKind = "lunch" | "jam" | "recal";
  export interface Stop { kind: StopKind; start: number; end: number } // 근무 시작부터 초
  export interface ShiftConfig { seed: number; recalEvery: number | null; linSpeed: 50 | 100 } // recalEvery 초 (null = 안 함)
  export const SHIFT = { length: 8 * 3600, lunchStart: 4 * 3600, lunchLength: 3600,
    jamMeanGap: 45 * 60, jamMin: 60, jamMax: 180, recalLength: 5 * 60 } as const;
  export function planStops(cfg: ShiftConfig): Stop[] // start 순, 겹치지 않음, 모두 [0, SHIFT.length] 안
  ```
- 규칙: 점심 고정. 걸림 = 이전 걸림 끝(첫 번째는 0)부터 지수 분포 간격(`-mean·ln(1-u)`), 길이 균등 1~3분. 재보정 = `recalEvery` 배수 시각. 다른 정지와 겹치면 그 정지 끝 직후로 밀림. 근무 끝을 넘으면 잘리고, 시작이 근무 끝 이후면 버림.

- [ ] **Step 1: 실패하는 테스트**
  - 같은 시드 = 같은 일정, 다른 시드 = 다른 걸림
  - 점심이 정확히 4h~5h, kind "lunch" 1개
  - 시드 300개: 겹침 없음·정렬·범위 안 (일반 비교 후 `expect(firstBad).toBeNull()`)
  - 걸림 평균 간격이 시드 300개 평균으로 30~60분, 길이 60~180초
  - `recalEvery: 7200` → 재보정 시작이 2h, (4h 는 점심이라) 5h 직후, 6h … ; `null` → 재보정 0개
  - 점심 중에 오는 걸림은 5h 이후로 밀림 (시드를 찾아 고정한 사례 하나)
- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: 통과 + 전체**
- [ ] **Step 5: 커밋** `feat(dashboard): 정지 일정 — 점심·걸림·재보정`

### Task 3: 교대 근무 실행기 (`shift.ts`)

**Files:**
- Create: `src/lib/dashboard/shift.ts`, Test: `src/lib/dashboard/shift.test.ts`

**Interfaces:**
- Consumes: `planStops`, `Stop`, `ShiftConfig`, `SHIFT` (Task 2); `createFactory(seed, camera, {linSpeed})` (Task 1); `stepFactory`, `setCameraNoise`
- Produces:
  ```ts
  export const DT = 1 / 60;
  export const NOISE = { base: 10, perHour: 10, max: 60 } as const;
  export type MinuteState = "run" | StopKind;
  export interface HourStat { processed: number; okBin: number; ngBin: number; missorted: number; incomingDefects: number }
  export interface ShiftRun {
    cfg: ShiftConfig; stops: Stop[]; clock: number; factory: FactoryState;
    sinceRecal: number;              // 마지막 재보정 후 가동 초
    minutes: MinuteState[];          // 1분마다 그 분의 대표 상태 (480칸)
    hours: HourStat[];               // 1시간 단위 (8칸)
    runTime: number;                 // 실제 가동 초
  }
  export function createShift(cfg: ShiftConfig): ShiftRun
  export function advanceShift(run: ShiftRun, seconds: number): ShiftRun // 근무 끝을 넘지 않음
  export const shiftDone = (r: ShiftRun) => r.clock >= SHIFT.length;
  export function missorted(b: Binned): boolean // (verdict==="ok") !== (part.defect==="none")
  ```
- 규칙: 정지 중에는 공장을 멈추고 `clock` 만 진행. 가동 중에는 `stepFactory(factory, DT)`, `runTime`·`sinceRecal` 증가. 재보정이 끝나면 `sinceRecal = 0`. 잡음 = `min(max, base + perHour·sinceRecal/3600)` 을 1분마다 `setCameraNoise`. 처리된 부품(새로 bins 에 들어간 것)은 그 시각의 시간대에 집계.

- [ ] **Step 1: 실패하는 테스트**
  - 점심 시간 동안 `factory.time` 이 변하지 않음, `clock` 은 3600 진행
  - `advanceShift` 를 1초씩 나눠 부른 결과 = 한 번에 부른 결과 (같은 처리 수)
  - 끝까지 돌리면 `minutes` 480칸, 점심 60칸 "lunch", `runTime = 8h − 정지 합계` (±1초)
  - 잡음: 재보정 없이 3시간 가동 후 잡음 40, 상한 60 을 넘지 않음; 재보정 직후 10
  - `hours` 처리 합계 = `factory.stats.processed`
  - **속도**: 8시간 전체 실행이 1초 미만이 아니면 이 테스트는 2시간만 돌려 위 성질 확인 (테스트 하나 1초 미만 규칙)
- [ ] **Step 2–4** 실패 확인 → 구현 → 통과 + 전체
- [ ] **Step 5: 커밋** `feat(dashboard): 교대 근무 실행기 — 정지 중 멈춤, 카메라 잡음 증가`

### Task 4: OEE 계산 (`oee.ts`)

**Files:**
- Create: `src/lib/dashboard/oee.ts`, Test: `src/lib/dashboard/oee.test.ts`

**Interfaces:**
- Consumes: `ShiftRun`, `missorted`, `SHIFT`, `createFactory`, `stepFactory`
- Produces:
  ```ts
  export interface Oee {
    shift: number; planned: number; runTime: number;          // 초
    downtime: { jam: number; recal: number };                  // 초
    processed: number; good: number; missorted: number; incomingDefectRate: number;
    idealCycle: number; actualCycle: number;                   // 초
    availability: number; performance: number; quality: number; oee: number; // 0~1
    losses: { kind: "jam" | "recal" | "speed" | "quality"; seconds: number }[]; // 큰 순
    diagnosis: string;                                         // 가장 큰 손실 한 줄
  }
  export function idealCycle(seed: number): number  // 직선 100% 로 1800초 돌린 평균 사이클 (같은 시드는 캐시)
  export function computeOee(run: ShiftRun, ideal: number): Oee
  ```
- 정의는 스펙 표 그대로: 계획 = 8h − 점심, 가동률 = runTime/계획, 성능 = ideal·processed/runTime (최대 1), 품질 = (processed − missorted)/processed (processed 0 이면 1), 속도 손실 초 = runTime − ideal·processed, 품질 손실 초 = ideal·missorted.
- 진단 문구 예: `"가장 큰 손실은 속도 손실(로봇 직선 50%) — 직선 100% 로 돌려 보세요"`, 걸림·재보정·품질 각각 한 문장.

- [ ] **Step 1: 실패하는 테스트**
  - 손으로 만든 `ShiftRun` 고정값으로 각 지표 정확히 (예: runTime 23400, processed 2000, missorted 20, ideal 5.6 → 가동률·성능·품질·OEE 값 손계산)
  - OEE = 세 요소 곱 (1e-12)
  - 손실 합 + 가치 있는 시간(ideal × good) = 계획 시간 (1e-6)
  - 실제 시드 2026 짧은 근무(2시간 설정 테스트용): 성능 ≤ 1
  - 재보정 "안 함" 의 품질 < "2시간" 의 품질 (같은 시드, 테스트 시간 1초 미만이 되도록 근무 길이를 줄인 설정으로)
- [ ] **Step 2–4** → **Step 5: 커밋** `feat(dashboard): OEE 계산 — 가동률·성능·품질, 손실 순위, 진단`

> Task 3·4 의 "짧은 근무" 테스트를 위해 `createShift(cfg, shiftLength?)` 처럼 길이를 바꿀 수 있게 해도 된다 (기본 8h). 그렇게 하면 Task 2 `planStops(cfg, length?)` 도 같은 방식.

### Task 5: 페이지·조건·계산 진행·핵심 숫자

**Files:**
- Create: `src/app/dashboard/page.tsx`, `src/components/dashboard/Dashboard.tsx`, `Dashboard.module.css`, `src/components/dashboard/useShiftRun.ts`, `src/lib/dashboard/runner.ts`, Test: `src/lib/dashboard/runner.test.ts`
- Modify: `src/components/SiteNav.tsx` (링크 `{ href: "/dashboard", label: "📊 대시보드" }`)

**Interfaces:**
- Produces:
  ```ts
  // runner.ts (순수, 테스트됨)
  export function runSlice(run: ShiftRun, budgetMs: number, now: () => number): ShiftRun // 예산 동안 60초씩 진행
  export function progress(run: ShiftRun): number // 0~1
  // useShiftRun.ts
  export function useShiftRun(cfg: ShiftConfig): { progress: number; result: Oee | null; previous: Oee | null; rerun(cfg: ShiftConfig): void }
  ```
- 다시 돌리기 도중 또 누르면 실행 번호를 올려 앞 실행의 결과를 버림. 끝나면 이전 결과를 `previous` 로 옮김.
- 화면: 제목, 조건(재보정 2h/4h/안 함, 직선 50/100%, 시드 숫자), [▶ 다시 돌리기], 진행 막대, OEE 큰 숫자 = 가동률 × 성능 × 품질 (이전 대비 ▲▼ 포인트), 품질 정의 한 줄 설명, 입고 불량률.

- [ ] **Step 1: 실패하는 테스트** (`runner.test.ts`): `runSlice` 가 예산을 넘기면 멈춤(가짜 시계), 여러 조각 = 한 번에 같은 결과, `progress` 0→1
- [ ] **Step 2–4** → 화면 구현 → `npm run build`
- [ ] **Step 5: 브라우저 확인** (헤드리스 캡처 또는 원근님): 열자마자 계산 진행 → 숫자 표시, 다시 돌리기 비교, 계산 중 화면이 안 멈춤
- [ ] **Step 6: 커밋** `feat(dashboard): /dashboard 페이지 — 조건·진행·OEE 숫자`

### Task 6: 그래프

**Files:**
- Create: `src/components/dashboard/charts.tsx` (+ css), `src/lib/dashboard/chartData.ts`, Test: `src/lib/dashboard/chartData.test.ts`

**Interfaces:**
- Produces (순수 데이터 → 테스트):
  ```ts
  export function timelineSegments(minutes: MinuteState[]): { state: MinuteState; from: number; to: number }[] // 같은 상태 이어 붙임
  export function waterfall(o: Oee): { label: string; seconds: number; kind: "total" | "loss" | "result" }[] // 근무 → 계획 정지 → 정지 손실 → 속도 손실 → 품질 손실 → 가치 있는 시간
  export function hourlyBars(run: ShiftRun): { hour: number; good: number; missorted: number }[]
  export function defectMix(run: ShiftRun): { kind: "chipped" | "color"; count: number }[]
  ```
- 그래프 4개: 시간 흐름 막대, 손실 폭포, 시간대별 생산량(쌓은 막대: 바른 분류 / 오분류), 손실 원인 순위(가로 막대). 입고 불량 종류는 작은 표/막대.
- 각 그래프: 마우스 올리면 값 표시, "표로 보기" 토글, 진단 한 줄.

- [ ] **Step 0:** `dataviz` 스킬 읽기, 팔레트 검증 스크립트 실행 (밝은·어두운 표면)
- [ ] **Step 1–4:** chartData 테스트 먼저 (세그먼트 합 = 480분, 폭포 합 맞음, 시간대 합 = 처리 수) → 구현 → 통과
- [ ] **Step 5:** 그래프 구현 → 헤드리스 캡처로 겹침·잘림 확인 → 원근님 확인
- [ ] **Step 6: 커밋** `feat(dashboard): 그래프 — 시간 흐름·손실 폭포·시간대별·원인 순위`

### Task 7: 마무리

- [ ] README: 대시보드 소개, 지표 정의 표, 스크린샷, 테스트 수, 로드맵 6주차 진행
- [ ] `tasks/progress.md` 기록, 전체 검사 + 테스트별 시간 1초 미만 확인
- [ ] 커밋 `docs: 대시보드 README` (푸시는 원근님 확인 후)
