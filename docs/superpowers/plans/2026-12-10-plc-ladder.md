# PLC 가상 시운전 (래더 시뮬레이터) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/factory` 화면에 PLC 탭을 추가한다. 래더가 공장과 나란히 돌고(따라 보기), 입력을 직접 켜고 끌 수 있고(직접 해 보기), 배선도로 신호 흐름을 보여 준다. 래더 출력이 공장 동작과 매 순간 일치함을 테스트로 증명한다.

**Architecture:** 래더는 데이터(줄 목록)이고, 실행기는 순수 함수 `scan`이다. `factoryIo`는 `FactoryState`에서 입력 X를 읽기만 하고, 공장 제어 코드(`factory.ts`, `line.ts`)는 바꾸지 않는다. `plcRun`은 따라 보기·직접 해 보기 상태를 다루는 순수 함수이고, 화면(`components/plc`)은 그 결과를 그리기만 한다.

**Tech Stack:** TypeScript, React 19 (Next.js 16), Vitest, CSS Modules

**Spec:** `docs/superpowers/specs/2026-12-10-plc-design.md`

## Global Constraints

- 공장 제어 코드(`src/lib/factory/*.ts`, `src/lib/line/*.ts`, `src/lib/dashboard/*.ts`)는 **수정 금지**. 각 Task 끝에 `git diff --stat <BASE> -- src/lib/factory src/lib/line src/lib/dashboard` 결과가 비어 있어야 함.
- 테스트 하나는 따로 돌렸을 때 **1초 미만** (CI 5초 제한 교훈). 반복 검사는 루프 안에서 일반 비교를 하고 `firstBad` 문자열에 모은 뒤 `expect` 한 번.
- `src/lib` 안의 테스트·코드는 **상대 경로 import**를 쓴다(vitest에는 `@/` 별칭이 없음). 컴포넌트는 `@/`를 써도 된다.
- 화면 글은 한국어다. 켜짐/꺼짐은 **색만으로 구분하지 않는다**(●/○, 굵기, "켜짐" 글자를 함께 씀).
- 특정 회사 PLC 소프트웨어의 화면·이름·로고를 흉내 내지 않는다. 표기는 X/Y/M/T와 IEC 61131-3 용어(a접점·b접점·코일·SET·RST·TON)만 쓴다.
- 래더 줄마다 한 문장 설명(`note`)을 단다.
- TDD: 테스트를 먼저 쓰고, 실패하는 것을 확인한 뒤 구현한다. Task마다 버그를 하나 일부러 넣어 테스트가 잡는지 확인한다.

## Review Focus

1. **직접 해 보기 → 따라 보기로 돌아올 때** 공장은 멈췄던 그 상태에서 이어져야 하고(시간·부품 그대로), 래더 기억(M)은 따라 보기 기준으로 다시 맞춰져야 한다(강제 입력이 남지 않음). → Task 3 테스트
2. **배속 4×·탭을 비웠다 돌아옴(dt 큼)**: 화면은 프레임마다 한 번 스캔한다. 큰 dt에서도 TON은 설정값에서 멈추고(넘치거나 음수 없음), Y0 표시는 실제 벨트와 같아야 한다. → Task 1·3 테스트
3. **비상정지를 풀기만 하고 운전 버튼을 안 누르면** 계속 멈춰 있어야 한다(자기유지가 저절로 살아나지 않음). → Task 2 테스트
4. **센서 고장이 계속되는 중에 알람을 리셋하면** 3초 뒤 다시 알람이 켜져야 한다. 고장을 없애고 리셋하면 꺼진 채로 유지된다. → Task 2 테스트
5. **Y1(집기 시작)은 한 스캔만 켜지는 펄스**라서 화면에서 안 보일 수 있다. 최근 0.5초 안에 켜졌던 출력은 "방금 켜짐"으로 표시한다. → Task 3 테스트

---

### Task 1: 래더 모델과 스캔 실행기

**Files:**
- Create: `src/lib/plc/ladder.ts`, `src/lib/plc/scan.ts`
- Test: `src/lib/plc/scan.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // ladder.ts
  export type Addr = `X${number}` | `Y${number}` | `M${number}` | `T${number}`;
  export type Cond =
    | { kind: "no"; addr: Addr }          // a접점: 1이면 통함
    | { kind: "nc"; addr: Addr }          // b접점: 0이면 통함
    | { kind: "and"; items: Cond[] }      // 직렬
    | { kind: "or"; items: Cond[] };      // 병렬
  export type Coil =
    | { kind: "out"; addr: Addr }
    | { kind: "set"; addr: Addr }
    | { kind: "rst"; addr: Addr }
    | { kind: "ton"; addr: Addr; preset: number }; // 초. 조건이 preset 초 이상 계속 참이면 T 비트 1
  export interface Rung { cond: Cond; coil: Coil; note: string }
  export type Program = Rung[];
  // 편의 생성기 (프로그램을 읽기 쉽게)
  export const no: (a: Addr) => Cond; export const nc: (a: Addr) => Cond;
  export const and: (...c: Cond[]) => Cond; export const or: (...c: Cond[]) => Cond;

  // scan.ts
  export type Bits = Record<string, boolean>;
  export interface PlcMemory { bits: Bits; timers: Record<string, number> } // timers: 경과 초
  export const EMPTY_MEMORY: PlcMemory;
  export interface ScanResult {
    memory: PlcMemory;            // 다음 스캔으로 넘길 상태 (Y·M·T 비트 + 타이머)
    rungs: { power: boolean; contacts: boolean[] }[]; // 줄마다: 코일까지 통했나, 접점마다 통했나(왼→오 순서, 그리기용)
  }
  export function scan(program: Program, inputs: Bits, memory: PlcMemory, dt: number): ScanResult;
  export function contactsOf(cond: Cond): { kind: "no" | "nc"; addr: Addr }[]; // 그리기 순서 = contacts 순서
  ```

- [ ] **Step 1: 실패하는 테스트 쓰기** (`scan.test.ts`)
  - `a접점·b접점`: X0=1이면 `no(X0)→out Y0` 켜짐, `nc(X0)→out Y1` 꺼짐.
  - `직렬·병렬`: `and(no X0, or(no X1, no X2))`의 진리표 8가지.
  - `위 줄 결과를 같은 스캔에서 아래 줄이 씀`: 1줄 `no X0 → out M0`, 2줄 `no M0 → out Y0` → 한 번 스캔으로 Y0=1.
  - `자기유지`: `or(no X5, no M0)` + `nc X4` → `out M0`. X5를 한 스캔만 1 → 다음 스캔(X5=0)에도 M0=1. X4=1 → M0=0. X4를 다시 0으로 → M0=0 유지(저절로 안 살아남).
  - `SET/RST`: set 뒤 조건이 꺼져도 1 유지, rst 줄이 통하면 0.
  - `TON`: preset 3. dt 1씩 2번 → T0=0, 3번째 → T0=1. 조건이 꺼지면 경과 0으로 리셋, T0=0. **dt=100 한 번** → T0=1이고 저장된 경과 ≤ preset(넘치지 않음).
  - `contacts`: `rungs[i].contacts`는 `contactsOf` 순서대로 각 접점이 통했는지(a접점=신호, b접점=!신호).
  - 입력에 없는 주소는 0으로 본다.
- [ ] **Step 2: 실행해서 실패 확인** — `npx vitest run src/lib/plc/scan.test.ts` → Expected: FAIL (모듈 없음)
- [ ] **Step 3: 구현** — `scan`은 `bits = {...memory.bits, ...inputs}`(입력이 덮어씀)로 시작해 줄을 위에서 아래로 계산한다. `out`은 그 주소를 power로 쓰고, `set`/`rst`는 power일 때만 쓴다. `ton`은 power면 `elapsed = min(preset, elapsed + dt)`, 아니면 0으로 하고, 비트 = `elapsed >= preset`이다. 돌려줄 memory.bits에는 X를 빼고 Y·M·T만 남긴다.
- [ ] **Step 4: 통과 확인** — 같은 명령 → Expected: PASS
- [ ] **Step 5: 버그 주입** — TON 리셋 줄을 지우면 테스트가 실패하는지 확인하고 되돌림
- [ ] **Step 6: 커밋** — `feat(plc): 래더 모델과 스캔 실행기 — 접점·직렬/병렬·코일·SET/RST·TON`

### Task 2: 공장용 래더 프로그램과 입력 읽기 + 일치 검증

**Files:**
- Create: `src/lib/plc/program.ts`, `src/lib/plc/factoryIo.ts`
- Test: `src/lib/plc/program.test.ts`

**Interfaces:**
- Consumes: Task 1 `Program`, `scan`, `EMPTY_MEMORY`; `factory.ts`의 `FactoryState`, `createFactory`, `stepFactory`; `line.ts`의 `partAtSensor`.
- Produces:
  ```ts
  // program.ts
  export const FACTORY_PROGRAM: Program;   // 스펙의 10줄 + 알람 리셋 1줄(맨 위): ┤X5├ → [RST M2]
  export interface IoPoint { addr: Addr; name: string; device: string; dir: "in" | "out" | "mem" }
  export const IO_TABLE: IoPoint[];         // X0~X6, Y0~Y4, M0~M2, T0 (스펙 신호 표의 이름 그대로)
  // factoryIo.ts
  export function readInputs(fs: FactoryState, panel: { start: boolean; estop: boolean }): Bits; // X0~X6
  export function actualOutputs(prev: FactoryState, next: FactoryState): { belt: boolean; pickStarted: boolean; toOk: boolean | null };
  //   belt = next.line.moving, pickStarted = prev.cell.phase==="wait" && next.cell.phase==="approach",
  //   toOk = next.cell.held ? next.cell.held.verdict==="ok" : null
  ```

- [ ] **Step 1: 실패하는 테스트 쓰기** (`program.test.ts`)
  - **일치 검증 (핵심):** `createFactory(2026)`. 첫 스캔만 `start: true`, 이후 `false`. 10분(36,000걸음, dt 1/60) 동안 매 걸음: `inputs = readInputs(prev)`, `r = scan(...)`, `next = stepFactory(prev, 1/60)`. 다음을 확인한다.
    - `Y0 === actualOutputs(prev,next).belt`
    - `Y1 === pickStarted`
    - `toOk !== null`이면 `Y2 === toOk && Y3 === !toOk`, 아니면 `Y2 === false && Y3 === false`
    - `Y4 === false`
    - 처리 수가 100개 이상(검사가 실제로 많이 돌았음)

    한 걸음의 시점 차이는 이 테스트를 돌려 보고 정한다. 맞추기 위해 비교를 바꾸면 그 이유를 ledger에 Ruling으로 적는다. 시간이 1초를 넘으면 5분으로 줄이되 처리 수 조건은 유지한다.
  - **비상정지:** 운전 중인 메모리에 X4=1 → Y0=0·Y1=0·M0=0. X4=0으로만 → M0=0 유지. X5 한 번 → M0=1.
  - **센서 고장:** X0=1, X1=0으로 2.9초 → Y4=0. 3초 → Y4=1, M0=0(벨트 정지). 고장이 계속되는 중에 X5로 리셋 → Y4=0, 다시 3초 뒤 Y4=1. 고장을 없애고(X0=0) 리셋 → 10초 동안 Y4=0.
  - **모든 줄에 note가 있고, `IO_TABLE`에 프로그램이 쓰는 모든 주소가 있음.**
- [ ] **Step 2: 실패 확인** — `npx vitest run src/lib/plc/program.test.ts` → Expected: FAIL
- [ ] **Step 3: 구현** — 스펙의 래더 그대로 만들고, 맨 위에 알람 리셋 줄(`no X5 → rst M2`, note "운전 버튼을 누르면 알람을 지움 — 원인이 남아 있으면 3초 뒤 다시 켜짐")을 추가한다. `readInputs`는 스펙 신호 표의 규칙대로 읽는다.
- [ ] **Step 4: 통과 확인** + 테스트 시간 확인(`--reporter=verbose`, 각 1초 미만)
- [ ] **Step 5: 버그 주입** — 3번 줄에서 `no X3`을 빼면 일치 검증이 실패하는지, 6번 줄의 `no M1`을 `nc M1`로 바꾸면 실패하는지 확인하고 되돌림
- [ ] **Step 6: 커밋** — `feat(plc): 공장 래더 프로그램 — 매 순간 공장 동작과 일치 검증`

### Task 3: 따라 보기 · 직접 해 보기 실행 상태

**Files:**
- Create: `src/lib/plc/plcRun.ts`
- Test: `src/lib/plc/plcRun.test.ts`

**Interfaces:**
- Consumes: Task 1·2 전부
- Produces:
  ```ts
  export type PlcMode = "follow" | "force";
  export interface PlcRun {
    mode: PlcMode;
    memory: PlcMemory;
    inputs: Bits;                 // 마지막 스캔의 입력 (화면 표시용)
    forced: Bits;                 // 직접 해 보기에서 켠 입력
    startPulse: number;           // 운전 버튼 눌림 남은 초 (짧게 눌렀다 떼는 버튼)
    last: ScanResult | null;
    scans: number;
    lastOnAt: Record<string, number>; // 출력·내부 비트가 마지막으로 켜진 시각(초) — "방금 켜짐" 표시
    clock: number;                // PLC 시계(초)
  }
  export const startFollow: () => PlcRun;                 // 첫 스캔에 운전 버튼 눌림
  export function followTick(r: PlcRun, fs: FactoryState, dt: number): PlcRun;   // 공장 상태에서 입력 읽어 한 번 스캔
  export function enterForce(r: PlcRun, fs: FactoryState): PlcRun; // 지금 입력을 forced 시작값으로
  export function forceTick(r: PlcRun, dt: number): PlcRun;        // forced(+startPulse)로 한 번 스캔
  export function toggleInput(r: PlcRun, addr: Addr): PlcRun;      // X5는 0.3초 펄스, 나머지는 토글
  export function backToFollow(r: PlcRun, fs: FactoryState): PlcRun; // forced 버림, 기억을 공장 기준으로 다시 맞춤
  export const recentlyOn: (r: PlcRun, addr: Addr, within?: number) => boolean; // 기본 0.5초
  ```
- [ ] **Step 1: 실패하는 테스트 쓰기**
  - 따라 보기 첫 tick 뒤 M0=1, 부품 없으면 Y0=1.
  - `followTick`을 큰 dt(5초)로 불러도 T0 경과 ≤ 3 (Review Focus 2).
  - Y1은 한 스캔만 켜지지만 `recentlyOn(r,"Y1")`은 0.5초 동안 참, 0.6초 뒤 거짓 (Review Focus 5).
  - `enterForce`: forced = 그 순간 입력. `toggleInput(X4)` 뒤 `forceTick` → Y0=0. `toggleInput(X5)` → 0.3초 동안만 X5=1.
  - `backToFollow`: forced가 비고, 비상정지로 꺼진 M0가 다시 1, 다음 `followTick`의 Y0 = 공장 벨트 상태 (Review Focus 1).
- [ ] **Step 2: 실패 확인** — `npx vitest run src/lib/plc/plcRun.test.ts` → FAIL
- [ ] **Step 3: 구현** — `backToFollow`는 `startFollow()`의 기억에서 다시 시작한다(공장은 섀도 대상이라 기억을 이어 갈 이유가 없음). 이유를 주석으로 적는다.
- [ ] **Step 4: 통과 확인**, **Step 5: 버그 주입**(backToFollow에서 forced를 남기면 실패), **Step 6: 커밋** `feat(plc): 따라 보기·직접 해 보기 실행 상태`

### Task 4: PLC 탭 화면 (배선도 · 래더 · 입력 버튼)

**Files:**
- Create: `src/components/plc/PlcPanel.tsx`, `src/components/plc/LadderView.tsx`, `src/components/plc/WiringView.tsx`, `src/components/plc/plc.module.css`
- Modify: `src/components/FactoryLab.tsx` (탭 목록에 `{ id: "plc", label: "PLC", content: <PlcPanel … /> }`, 직접 해 보기 중에는 `running=false`)

**Interfaces:**
- Consumes: Task 2 `FACTORY_PROGRAM`, `IO_TABLE`; Task 3 전부
- Produces: `PlcPanel({ fs, running, setRunning })` — 따라 보기에서는 `fs`가 바뀔 때마다 `followTick(dt = fs.time 차이)`. 직접 해 보기에서는 자체 rAF로 `forceTick(dt = 화면 시간)`. 들어갈 때 `running`을 기억했다가 돌아올 때 되돌림.

- [ ] **Step 1:** 화면 구성 (스펙의 스케치대로)
  - 위: [따라 보기 | 직접 해 보기] 전환, "스캔 n회 · 16.7ms", 운전/알람 표시(●/○ + 글자)
  - 배선도: 왼쪽 기기 → X 단자, 오른쪽 Y 단자 → 기기. 켜진 신호선은 굵고 밝게 + 단자 옆 ●
  - 래더: 줄 번호, 접점(`┤ ├`/`┤/ ├`, 주소, 이름 작게), 코일. 통한 접점·코일은 초록 + 굵게. 줄 아래 note. 펄스 출력은 "방금 켜짐"
  - 직접 해 보기: 입력 버튼 X0~X6(aria-pressed), 비상정지는 따로 크게, "해 볼 것" 3가지 안내
- [ ] **Step 2:** `npx tsc --noEmit`, `npx eslint src`, `npx vitest run`, `npm run build` 통과
- [ ] **Step 3:** 완성본 서버 + 헤드리스 캡처로 확인한다. 따라 보기 중에 Y0가 벨트와 같이 켜지고 꺼지는지, 직접 해 보기에서 X4를 켰을 때 Y0가 꺼지는지, 센서 고장 3초 뒤 알람이 켜지는지, 좁은 패널에서 잘림·겹침이 없는지, 3D/2D 전환과 배속이 그대로인지 본다.
- [ ] **Step 4:** 원근님 브라우저 확인 → 확인 후 커밋 `feat(plc): 공장 화면 PLC 탭 — 배선도·래더 모니터·강제 입력`

### Task 5: 마무리

- [ ] README에 다음을 추가한다.
  - 기능 19번 "PLC 가상 시운전": 역할 나누기, 신호 표, 래더 줄 설명, "섀도 운전으로 매 순간 일치 검증"
  - 스크린샷, 트러블슈팅(생겼다면), 테스트 수와 목록, 기술 결정 표 1~2줄
  - 로드맵 6주차 갱신, "다음 과제: 래더가 실제로 제어하도록 전환"
- [ ] 전체 검사를 한다. 테스트별 시간이 1초 미만인지, 공장·대시보드 코드의 diff가 비어 있는지 확인한다.
- [ ] 커밋 `docs: PLC 래더 시뮬레이터 README`. 최종 검토 뒤 푸시한다(원근님 허락 후).
