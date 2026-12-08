# 통합 라인 `/line` 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 인형뽑기 → 상자(로트) → 컨베이어 → 로봇팔이 위를 보는 카메라에 보여 주고 → 판정대로 진열대 3칸/불량함, 이 흐름이 한 화면에서 동시에 돌아가는 `/line` 페이지를 만든다.

**Architecture:** 계산은 모두 순수 함수 모듈(`src/lib/line/*`)이에요. 같은 입력이면 같은 결과가 나오고(시드 난수), 상태는 바꾸지 않고 새로 만들어요. 화면(`LineLab.tsx`)은 `runPlant` 결과를 그리기만 해요. 카메라 판정은 픽셀 이미지만 받는 `inspectDoll(image)`이고, 기존 `vision.ts`의 분할 부분을 공용 함수로 꺼내 재사용해요.

**Tech Stack:** Next.js 16 + TypeScript, Canvas 2D, Vitest (기존 그대로, 새 의존성 없음)

**Spec:** `docs/superpowers/specs/2026-12-08-integrated-line-design.md`

## Global Constraints

- 기존 페이지 `/`, `/factory`, `/crane`의 동작은 바뀌지 않아요. 기존 테스트 265개가 **고치지 않은 채로** 계속 통과해야 해요.
- `inspectDoll`의 입력은 `Image`뿐이에요. 인형 정보(`kind`, `defect`)를 받는 판정 함수는 만들지 않아요.
- 오판은 잡음과 계산에서만 생겨요. 판정 단계에서 난수로 결과를 뒤집지 않아요.
- 시도 10번(`ATTEMPTS`), 점수 일반 1 · 보통 3 · 희귀 5, 최대 50점이에요.
- 상자 용량 3개, 불량 비율 0.2(눈 빠짐 · 찢김 반반), 카메라 잡음 10(고정)
- 기본 잡음에서 판정 정확도 ≥ 90%(종류와 불량을 모두 맞혀야 정답)
- 점수 = 통과(진열대로 간) 인형의 점수 합계예요. 불량함은 0점이고, 유출 불량도 통과로 계산해요.
- 빨리 감기 2×/4×는 게임이 끝난 뒤(정산 대기)에만 적용돼요.
- 화면 문구는 한국어로 쓰고, 색만으로 구분하지 않아요(아이콘이나 글자를 함께 써요). 키보드 포커스가 보여야 하고, 움직임 줄이기 설정을 존중해요.
- 단계마다 테스트를 먼저 쓰고 → 실패를 확인하고 → 구현 → 버그를 일부러 넣어 테스트가 잡는지 확인 → 원근님 확인 → 커밋해요.

## Review Focus

1. **게임 중 [↺ 새 게임]**: 상자, 로봇이 든 인형, 실적이 모두 처음 상태로 돌아가야 해요. → Task 6 테스트 `새 판은 라인 전체가 비어 있음`
2. **한 개도 못 뽑고 끝난 판**: 바로 정산되고 0점이에요. 영원히 "처리 중"으로 남으면 안 돼요. → Task 6 테스트 `빈손으로 끝나면 즉시 끝, 0점`
3. **탭을 오래 비웠다 돌아옴**: 한 프레임에 0.1초(× 배속)만 진행해요. → Task 6 테스트 `프레임 상한`
4. **로봇이 인형을 든 채 다음 상자가 도착**: 상자가 하역 칸 뒤에서 기다리고, 인형이 사라지거나 겹치지 않아요. → Task 4 테스트 `앞 상자가 하역 중이면 뒤 상자는 대기 칸에서 멈춤`
5. **소음이 큰 이미지에서 덩어리를 못 찾음**: `unknown` 판정으로 불량함에 가고, 예외가 나지 않아요. → Task 3 테스트 `빈 이미지·잡음뿐인 이미지 → kind null, defect unknown`

---

### Task 1: 인형 불량 정보 (prizes · game)

**Files:**
- Modify: `src/lib/crane/prizes.ts`, `src/lib/crane/game.ts`
- Test: `src/lib/crane/prizes.test.ts`, `src/lib/crane/game.test.ts` (기존 테스트는 고치지 않고 **추가만** 해요)

**Interfaces:**
- Produces:
  - `type Defect = "none" | "eye" | "tear"`
  - `Doll`에 `defect: Defect` 추가
  - `generateDoll(rng, id, x, defectRate = 0)`
  - `fillPit(pit, rng, nextId, cfg = DEFAULT_CRANE, defectRate = 0)`
  - `createGame(seed, defectRate = 0)`
  - `GameState.defects: Record<number, Defect>`
  - `GameState.caught: { id: number; kind: DollKind; defect: Defect }[]`
- 핵심: `defectRate === 0`이면 난수를 **추가로 뽑지 않아요.** 그래야 `/crane`의 결과(같은 시드 → 같은 더미)가 그대로예요.

- [ ] **Step 1: 실패하는 테스트 작성** (`prizes.test.ts`, `game.test.ts`에 추가)
  - `불량 비율 0(기본)이면 모두 none이고, 같은 시드의 더미는 예전과 같음`: `fillPit([], 42, 1)`과 `fillPit([], 42, 1, DEFAULT_CRANE, 0)`의 결과가 `toEqual`이고, 모든 `defect === "none"`이에요.
  - `불량 비율 0.2: 인형 5000개 중 불량 17~23%, 눈 빠짐과 찢김이 각각 40~60%`
  - `createGame(seed, 0.2): 뽑힌 인형의 caught 항목에 defect가 실림, defects 맵이 더미와 일치`: `attempt` 도우미로 뽑아요. 기존 `game.test.ts`의 도우미를 재사용해요.
- [ ] **Step 2: 실행해서 실패 확인** — `npx vitest run src/lib/crane/prizes.test.ts src/lib/crane/game.test.ts` → 새 테스트만 실패해야 해요.
- [ ] **Step 3: 구현** — `generateDoll`은 `defectRate > 0`일 때만 `rand`를 한 번 더 써요. `u < defectRate`이면 불량이고, `u < defectRate / 2`이면 `"eye"`, 아니면 `"tear"`예요. `fillPit`은 `defectRate`를 `generateDoll`에 넘겨요. `createGame`과 `stepGame`은 `defects`를 `kinds`와 같은 방식으로 관리해요.
- [ ] **Step 4: 전체 테스트 실행** — `npx vitest run` → 기존 265개 + 새 테스트 모두 통과해야 해요.
- [ ] **Step 5: 버그 주입 확인** — `defectRate === 0`일 때도 `rand`를 쓰게 바꾸면 "예전과 같음" 테스트가 실패해야 해요. 확인한 뒤 원래대로 돌려요.
- [ ] **Step 6: 커밋** — `인형 불량 정보 추가 (/crane 은 불량 0 그대로)`

### Task 2: 비전 분할을 공용 함수로 꺼내기

**Files:**
- Modify: `src/lib/factory/vision.ts`
- Test: 기존 `src/lib/factory/vision.test.ts`(고치지 않음) + 새 `segment` 테스트 2개 추가

**Interfaces:**
- Produces: `segment(image: Image, minThreshold: number): Segmented | null`
  - `Segmented = { blob: boolean[]; minX: number; maxX: number; minY: number; maxY: number; count: number; meanRgb: [number, number, number] }`
  - 하는 일: 배경 추정(테두리 평균) → 오츠 기준(최소 `minThreshold`) → 가장 큰 덩어리 → 행·열 투영(MIN_LINE 3)으로 경계 → 경계 안의 덩어리 픽셀 수와 평균색
  - 덩어리가 없으면 `null`
  - `inspect()`는 내부에서 `segment`를 써요. 결과는 한 픽셀도 다르면 안 돼요.

- [ ] **Step 1: 테스트 추가** — `segment: 잡음 0 정상 부품 → 경계 20×20, count 400` / `segment: 전부 배경색 → null`
- [ ] **Step 2: 실패 확인** (`segment` 없음)
- [ ] **Step 3: `inspect` 본문 2-a~2-c를 `segment`로 옮기고, `inspect`가 이를 호출하게 바꾸기**
- [ ] **Step 4: `npx vitest run src/lib/factory`** — 기존 vision 14개, factory 18개, display 14개와 새 2개가 모두 통과해야 해요.
- [ ] **Step 5: 커밋** — `비전: 분할 단계를 segment() 로 분리 (동작 불변)`

### Task 3: 인형 카메라 (`dollVision.ts`)

**Files:**
- Create: `src/lib/line/dollVision.ts`, `src/lib/line/dollVision.test.ts`
- 임시: `src/lib/line/_measure.test.ts` (측정이 끝나면 삭제)

**Interfaces:**
- Consumes: `segment`, `otsuThreshold`, `Image`, `CameraConfig`, `DEFAULT_CAMERA`(Task 2), `rand`(`factory/line.ts`), `Defect`, `DollKind`, `PRIZES`(Task 1)
- Produces:
  - `DOLL_IMAGE_SIZE: number` — 측정으로 정해요. 48부터 시작해요.
  - `captureDoll(doll: { kind: DollKind; defect: Defect }, rng: number, cam?: CameraConfig): { image: Image; rng: number }`
  - `inspectDoll(image: Image): DollInspection`
  - `DollInspection = { kind: DollKind | null; defect: Defect | "unknown"; fill: number; holes: number; hue: number; mask: boolean[] }`
  - `isCorrect(truth: { kind: DollKind; defect: Defect }, r: DollInspection): boolean` (종류와 불량 모두 일치)
- 그리기 규칙: 카메라 거리는 고정이라 실제 크기 비율을 유지해요. 원 0.07 → 가장 큰 인형이 이미지 폭의 약 60%예요.
  - 색: 캔버스와 같은 색상(hue). 파랑 `#2563eb`, 분홍 `#db2777`, 주황 `#d97706`
  - 눈: 배경과 비슷한 어두운 색 `#16181d`, 위치는 `drawDoll`과 같아요(중심 ±0.17·size, −0.04·size, 반지름 0.07·size, 최소 1px).
  - 눈 빠짐: 오른쪽 눈이 없어요.
  - 찢김: 오른쪽 위에 파인 쐐기 모양이에요(넓이 약 12%). 화면 그리기와 같은 모양이에요.
- 판정 순서:
  1. `segment`가 `null`이면 `{kind: null, defect: "unknown"}`
  2. 종류: 채움률로 정해요(기준값은 측정으로).
  3. 구멍: 경계 안에서 덩어리가 아닌 픽셀 중, 경계 바깥과 상하좌우로 연결되지 않은 조각의 수예요. 크기 2px 미만은 무시하고, 정확한 값은 측정으로 정해요.
  4. 구멍 ≠ 2이면 `eye`
  5. 채움률이 그 종류 정상 하한보다 낮으면 `tear`
  6. 색상이 그 종류 기준에서 25°보다 멀면 `{kind: null, defect: "unknown"}`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `잡음 0·밝기 고정: 3종류 × 3불량 = 9가지 모두 정답`
  - `inspectDoll은 이미지만 받음`: `inspectDoll.length === 1`이고 시그니처는 타입으로 보장해요.
  - `기본 카메라(잡음 10): 종류·불량 비율대로 만든 인형 600개 정확도 ≥ 0.90`
  - `같은 인형·같은 난수 → 같은 이미지, 다른 난수 → 다른 잡음`
  - `빈 이미지·잡음뿐인 이미지 → kind null, defect unknown` (Review Focus 5)
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: `captureDoll` 구현 후 측정** (`_measure.test.ts`)
  - 해상도 48/56/64에서 정상 인형 종류별로 채움률 분포와 구멍 수 분포를 재요(잡음 0과 10, 각 200개).
  - 정상 인형의 눈 2개가 98% 이상 세지는 가장 작은 해상도를 골라요.
  - 채움률 경계값은 분포 사이 가운데로 정해요.
  - 결과 표는 `tasks/progress.md`에 기록해요.
- [ ] **Step 4: `inspectDoll` 구현** — 측정한 기준값을 상수로 두고, 근거를 주석으로 적어요(`vision.ts` 방식).
- [ ] **Step 5: `npx vitest run src/lib/line`** → 통과. 정확도 실측값을 기록하고 `_measure.test.ts`는 삭제해요.
- [ ] **Step 6: 버그 주입 확인** — 구멍 세기에서 "바깥과 연결된 조각 제외"를 빼면, 9가지 정답 테스트가 실패해야 해요.
- [ ] **Step 7: 커밋** — `인형 카메라: 픽셀 촬영 + 종류·눈·찢김·색 판정`

### Task 4: 상자와 컨베이어 (`boxes.ts`) + 배치 상수 (`layout.ts`)

**Files:**
- Create: `src/lib/line/layout.ts`, `src/lib/line/boxes.ts`, `src/lib/line/boxes.test.ts`

**Interfaces:**
- Produces (`layout.ts`, 단위 m, 로봇 바닥 = 원점):
  - `CRANE_OFFSET = 0.3` — `/crane`의 크레인 좌표에 더해서 그려요. 출구는 x ≈ 0.72예요.
  - `FILL_X = 0.72`, `WAIT_X = 0.42`, `UNLOAD = { x: 0.28, y: 0.03 }`, `BOX_W = 0.1`
  - `CONVEYOR_SPEED = 0.06` (m/s)
  - `CAMERA = { x: 0.14, y: 0.06 }`(위를 봄), `SHOW_Y = 0.16`(인형을 보여 주는 높이)
  - `BIN_X = { common: -0.1, uncommon: -0.22, rare: -0.34, reject: -0.46 }`, `BIN_DROP_Y = 0.14`
  - 이 값들은 Task 5의 "모든 자세가 풀림" 테스트로 검증해요. 실패하면 이 파일 값만 조정해요.
- Produces (`boxes.ts`):
  - `LineDoll = { id: number; kind: DollKind; defect: Defect; lot: number }`
  - `Box = { lot: number; items: LineDoll[]; x: number; closed: boolean }`
  - `BoxLine = { boxes: Box[]; nextLot: number }`
  - `BOX_CAPACITY = 3`
  - `createBoxLine(): BoxLine` — 빈 상자(L-1) 하나가 `FILL_X`에 있어요.
  - `addDoll(b: BoxLine, d: { id: number; kind: DollKind; defect: Defect }): BoxLine` — 채우는 상자에 넣고, 3개가 차면 닫고 새 빈 상자를 놓아요.
  - `closeFilling(b: BoxLine): BoxLine` — 게임 끝. 내용물이 있으면 닫고, 비어 있으면 상자를 치워요.
  - `stepBoxes(b: BoxLine, dt: number): BoxLine` — 닫힌 상자는 `UNLOAD.x`로 움직여요. 앞 상자가 하역 칸에 있으면 `WAIT_X`에서 멈춰요.
  - `unloading(b: BoxLine): Box | null` — 하역 칸에 도착한 상자예요.
  - `takeDoll(b: BoxLine): { line: BoxLine; doll: LineDoll | null }` — 하역 상자에서 넣은 순서대로 하나씩 꺼내요. 비면 상자를 치워요.
  - `boxCount(b: BoxLine): number` — 상자 안 인형 수의 합

- [ ] **Step 1: 실패하는 테스트**
  - `3개가 차면 닫히고 새 빈 상자, 로트 번호 1·2`
  - `닫힌 상자는 컨베이어로 하역 칸까지 이동해 멈춤(거리 ÷ 속도 시간 근처)`
  - `앞 상자가 하역 중이면 뒤 상자는 대기 칸에서 멈춤` (Review Focus 4)
  - `takeDoll은 넣은 순서대로, 다 꺼내면 상자 제거`
  - `closeFilling: 덜 찬 상자도 출발, 빈 상자는 치움`
  - `어떤 순서로 해도 넣은 수 = 상자 안 + 꺼낸 수`
- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: 통과 확인**
- [ ] **Step 5: 버그 주입** — 대기 칸 멈춤을 빼면 버퍼 테스트가 실패해야 해요.
- [ ] **Step 6: 커밋** — `통합 라인: 상자(로트)·컨베이어·버퍼`

### Task 5: 검사 로봇 (`inspector.ts`)

**Files:**
- Create: `src/lib/line/inspector.ts`, `src/lib/line/inspector.test.ts`

**Interfaces:**
- Consumes: `solveDown`, `planMove`, `endOf`(`robotics/cell.ts`), `sampleProfile` 등 `sorter.ts`와 같은 재생 방식, `captureDoll`/`inspectDoll`(Task 3), `layout.ts`·`LineDoll`(Task 4)
- Produces:
  - `Bin = DollKind | "reject"`
  - `binFor(r: DollInspection): Bin` — `defect === "none"`이고 `kind`가 있으면 그 칸, 아니면 `"reject"`
  - `InspectPhase = "wait" | "approach" | "descend" | "grip" | "lift" | "show" | "shoot" | "move" | "release" | "return"`
  - `ShotRecord = { doll: LineDoll; result: DollInspection; bin: Bin; correct: boolean; at: number }`
  - `InspectorState = { time; phase; q; gripper: "open" | "closed"; held: LineDoll | null; target: Bin | null; lastShot: { image: Image; result: DollInspection } | null; records: ShotRecord[]; bins: Record<Bin, LineDoll[]>; rng; motion; timer; poses; motions }`
  - `SHOOT_TIME = 0.4` (카메라 위 정지·촬영)
  - `createInspector(seed: number, cam?: CameraConfig): InspectorState`
  - `stepInspector(s: InspectorState, dt: number, take: () => LineDoll | null): { state: InspectorState; took: boolean }`
    - `wait`일 때만 `take()`를 불러요. 인형이 있으면 `approach`로 가요.
    - `shoot`이 끝나는 순간 `captureDoll(held, rng, cam)` → `inspectDoll` → `binFor`로 `target`을 정하고, 그 목적지로 갈 `move_<bin>` 동작을 시작해요.
    - `correct`는 기록용이에요. 정답과 비교하지만 목적지 결정에는 쓰지 않아요.
  - 실제 함수 모양은 "상자에서 꺼내기"를 `plant`가 넘겨주는 방식이에요. 구현할 때 더 단순한 형태(예: 대기 중인 인형 하나를 인자로 받기)가 낫다면 바꿔도 되지만, Task 6과 맞춰야 해요.

- [ ] **Step 1: 실패하는 테스트**
  - `모든 자세(하역 집기 3종류 높이·카메라 위·4개 칸 위)가 풀리고 팔꿈치가 위(공장과 같은 기준)`
  - `잡음 0: 인형 9가지 각각 정답 칸으로, records 1개씩, correct 모두 true`
  - `목적지는 판정을 따름: 잡음 200 카메라로 인형 30개 → 모든 기록에서 bin === binFor(result), 그중 하나 이상은 correct false` (실패 기준 2번을 증명)
  - `단계 순서: wait → approach → descend → grip → lift → show → shoot → move → release → return → wait`
  - `한 사이클 시간 측정치 기록` — 기대값 범위는 첫 측정 뒤에 고정해요. `sorter`의 9.7초 근처로 예상해요.
- [ ] **Step 2: 실패 확인** → **Step 3: 구현** (`sorter.ts`를 복사해 시작하고 `show`/`shoot`/`reject` 추가) → **Step 4: 통과 확인**
- [ ] **Step 5: 버그 주입** — 목적지를 `doll.kind`(정답)로 정하게 바꾸면 "목적지는 판정을 따름" 테스트가 실패해야 해요.
- [ ] **Step 6: 커밋** — `통합 라인: 카메라 판정을 따르는 검사 로봇`

### Task 6: 전체 라인 (`plant.ts`) + 실적

**Files:**
- Create: `src/lib/line/plant.ts`, `src/lib/line/plant.test.ts`, `src/lib/line/stats.ts`, `src/lib/line/stats.test.ts`

**Interfaces:**
- Consumes: `createGame(seed, 0.2)`, `stepGame`(Task 1), Task 4, Task 5, `noticeFor` 방식(`crane/display.ts`)
- Produces:
  - `DEFECT_RATE = 0.2`
  - `PlantState = { time; game; boxes: BoxLine; inspector: InspectorState; finished: boolean; notice: (Notice & { seq: number }) | null }`
  - `createPlant(seed: number): PlantState`
  - `stepPlant(p, dt, input: GameInput): PlantState` — 크레인의 `delivered` 사건이 생기면 `addDoll`로 넣어요. 게임이 처음 끝나는 걸음에서 `closeFilling`을 불러요. 그다음 `stepBoxes`, `stepInspector`(take = `takeDoll`) 순서예요. `finished` = 게임 끝 && 상자 비어 있음 && 로봇 대기 중 && 든 것 없음. 1/60초 이하로 나눠서 진행해요.
  - `runPlant(p, realDt, input, speed: 1 | 2 | 4): PlantState` — `min(realDt, 0.1) × (game.over ? speed : 1)`. `realDt ≤ 0`이면 그대로 돌려줘요.
  - `shippedScore(p): number` — 진열대 3칸에 간 인형의 점수 합계
  - 알림: 기존 크레인 알림에 더해, 판정이 나올 때마다 `"L-2 반짝별 → 📷 눈 빠짐 → 불량함"` 형식으로 알려요.
  - `summarizeLine(p): LineSummary = { shipped, rejected, escaped, falseReject, misjudged, accuracy: number | null, yieldRate: number | null, perMinute: number, lots: { lot, total, shipped, rejected, status: "filling" | "moving" | "waiting" | "unloading" | "done" }[] }`
    - `escaped`: 실제로는 불량인데 통과한 수
    - `falseReject`: 정상인데 불량함으로 간 수
- [ ] **Step 1: 실패하는 테스트** (`attempt` 도우미는 `arcade.test.ts`와 같은 방식)
  - `어느 순간에도 인형 보존: 잡은 수 = 상자 + 로봇이 든 것 + 4개 칸`
  - `파이프라인: 게임이 끝나기 전에 검사 기록이 생김` (시드 고정, 10번 시도 중 처음 기록 시점 < 게임 끝 시점)
  - `finished가 되면 점수 = shippedScore, 그 뒤로 변하지 않음`
  - `빈손으로 끝나면 즉시 끝, 0점` (Review Focus 2: 아무것도 없는 곳에 10번 집기)
  - `새 판은 라인 전체가 비어 있음` (Review Focus 1: `createPlant` 결과의 상자는 빈 것 1개, 기록 0, 점수 0)
  - `프레임 상한: runPlant(p, 5, IDLE, 1).time ≈ 0.1, 게임 끝 뒤 speed 4면 ≈ 0.4, 게임 중 speed 4는 무시(≈ 0.1)` (Review Focus 3)
  - `stats`: 정답과 판정을 손으로 만든 기록 → 유출·정상 폐기·정확도·수율 값 / 기록 0이면 `accuracy`·`yieldRate`는 `null`
- [ ] **Step 2: 실패 확인** → **Step 3: 구현** → **Step 4: 통과 확인**
- [ ] **Step 5: 측정** — 사람처럼 정조준하는 플레이어로 시드 40개를 돌려 평균 출하 점수, 수율, 정산 대기 시간을 재고 `progress.md`에 기록해요.
- [ ] **Step 6: 버그 주입 2개** — (a) 게임 끝에 `closeFilling` 빠뜨림 → 끝나지 않는 판 테스트 실패. (b) 게임 중에도 배속 적용 → 프레임 상한 테스트 실패.
- [ ] **Step 7: 커밋** — `통합 라인: 크레인·상자·검사 로봇 연결 + 실적 계산`

### Task 7: 화면 (`/line`)

**Files:**
- Create: `src/components/draw/dolls.ts` (`CraneLab`의 `drawDoll`을 옮기고 `defect` 인자 추가), `src/components/LineLab.tsx` + `.module.css`, `src/components/LineCards.tsx` + `.module.css`, `src/app/line/page.tsx`
- Modify:
  - `src/components/CraneLab.tsx` — `drawDoll`을 새 파일에서 불러오기만 하고, 그림은 바뀌지 않아요.
  - `src/components/CraneCards.tsx` — `DollIcon`에 `defect` 선택 인자를 추가해요.
  - `src/components/SiteNav.tsx` — 맨 앞에 `{ href: "/line", label: "🔗 전체 라인" }`을 추가해요.

**Interfaces:**
- Consumes: `runPlant`, `summarizeLine`, `shippedScore`, `layout.ts`, `InspectorState.lastShot`
- `drawDoll(ctx, kind, defect, x, y, size, color, eye)` — 눈 빠짐은 오른쪽 눈 없음, 찢김은 오른쪽 위 쐐기 모양이에요. 카메라 그림과 같아야 해요.

- [ ] **Step 1: `drawDoll` 옮기기** → `/crane`을 열어 그림이 그대로인지 확인해요(응답 200, 원근님 눈으로 확인).
- [ ] **Step 2: `LineLab` 캔버스** — 크레인(`CRANE_OFFSET`만큼 이동), 출구 아래 상자(로트 번호), 컨베이어, 대기 칸, 하역 칸, 위를 보는 카메라(촬영 순간 짧게 빛남, 움직임 줄이기 설정이면 생략), 로봇팔, 진열대 3칸, 불량함(✖ 표시). 화면 폭에 맞춰 그림 전체를 줄이고(가로 스크롤 없음), 좁은 화면에서는 카드를 한 줄에 하나씩
- [ ] **Step 3: 조작** — `CraneLab`과 같아요: ← → 누르고 있기, 스페이스, 화면 버튼, 남은 시도, 출하 점수, 새 게임. 게임이 끝나면 1×/2×/4× 버튼이 켜져요.
- [ ] **Step 4: 카드**
  - 📷 카메라: 마지막 촬영 픽셀을 확대해서 보여 주고, 덩어리 윤곽, 채움률, 구멍 수, 색상, 판정, 실제와 비교를 함께 보여 줘요.
  - 📦 로트 추적: 상자마다 개수, 통과 수, 불량 수, 상태를 보여 줘요.
  - 📊 라인 실적: 출하, 불량함, 유출, 정상 폐기, 정확도, 수율, 분당 처리를 보여 줘요.
  - 🏁 판 결과: 끝나면 출하 점수와 다시 하기 버튼을 보여 줘요.
- [ ] **Step 5: 확인** — 전체 `npx vitest run`, `npx tsc --noEmit`, `npx eslint src`를 실행하고, `/`, `/factory`, `/crane`, `/line`이 모두 응답 200인지 봐요. 그다음 원근님께 확인 체크리스트를 드려요.
- [ ] **Step 6: 원근님 확인 뒤 커밋** — `통합 라인 화면 /line`

### Task 8: Supabase 규칙을 새 점수에 맞추기

**Files:**
- Modify: `supabase/schema.sql`, `src/lib/crane/schema.test.ts`, `docs/supabase-setup.md`

**Interfaces:**
- `games` 열: `common/uncommon/rare` 대신 `passed_common`, `passed_uncommon`, `passed_rare`, `rejected` (모두 `int not null check (>= 0)`)
- 제약 조건:
  - `score = passed_common * 1 + passed_uncommon * 3 + passed_rare * 5`
  - `passed_common + passed_uncommon + passed_rare + rejected <= 10`
  - `attempts = 10`, `score between 0 and 50`
- [ ] **Step 1: `schema.test.ts`의 점수 규칙 기대값을 새 열 이름으로 바꾸기** → 실패 확인 → **Step 2: SQL 수정** → 통과 확인
- [ ] **Step 3: 버그 주입** — `rejected`를 합계에서 빼면 실패해야 해요.
- [ ] **Step 4: 안내서의 확인 쿼리 ②와 표 갱신** → 커밋 `Supabase: 통합 라인 출하 점수 기준으로`

---

이후 4주차 순서: Supabase 준비(원근님) → Supabase 연결(`/line`의 닉네임·저장·랭킹, 키가 없으면 브라우저 저장) → 테스트·CI·README·배포
