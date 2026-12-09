# 3D 시뮬레이터 전환 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 네 화면(`/line`, `/crane`, `/factory`, `/`)을 "3D 장면 + 상태 칩 + 오른쪽 탭 패널" 시뮬레이터로 바꾸고, 인형뽑기 크레인에 앞뒤 움직임을 넣는다.

**Architecture:** 계산(`src/lib`)은 지금처럼 순수 함수. 3D는 Three.js 직접 사용 — 화면마다 `buildXxx(scene) → 부품 묶음`, `updateXxx(부품, 상태)` 두 함수 (2D의 `draw(ctx, state)`와 같은 모양). 공용 틀 `SimulatorShell`이 상태 칩·장면 칸(3D/2D 전환)·탭을 그린다. 크레인만 계산이 2차원 평면(x, z)으로 바뀐다.

**Tech Stack:** Next.js 16, React 19, TypeScript, Vitest(node 환경), `three` (새로 설치), Canvas 2D(기존 2D 보기).

**Spec:** `docs/superpowers/specs/2026-12-09-3d-simulator-design.md` · 시안: `.superpowers/brainstorm/2541-1796812896/content/simulator-layout.html` (값·모양을 여기서 옮겨 옴)

## Global Constraints

- 좌표: x 라인 방향, y 높이(위 +), z 앞뒤(+z = 화면 앞쪽). 2D (x, y) = 3D (x, y, 0). 단위 m.
- 3D는 계산 상태를 그대로 보여 줌 — 3D 전용 움직임·시간 없음 (롤러 회전·촬영 번쩍임 같은 장식만 예외, 움직임 줄이기 설정이면 끔).
- 서버 규칙 불변: 시도 10번(`ATTEMPTS`), 점수 0~50, 통과 + 불량함 ≤ 10. `supabase/schema.sql` 수정 금지.
- 출구 이후(상자·컨베이어·검사 로봇·점수·랭킹) 계산 불변. 검사·정리·공장 로봇은 평면(z = 0) 그대로.
- 로봇팔 3D 모형 맨 아래 "허리" 묶음은 항상 0° (자리만).
- `three`는 브라우저에서만, 동적 `import()`로. 불러오는 중·실패 시 2D 보기.
- 3D 영역 색은 사이트 밝은/어두운 모드와 무관한 시뮬레이터 색 (시안 `:root` 값: 배경 #0f1216, 패널 #161a20, 선 #2a313a, 글자 #e6e9ee, 흐림 #8b95a3, 강조 #3b82f6, OK #22c55e, NG #ef4444, 경고 #f2c230). 인형 색 #3b82f6 · #db2777 · #d97706.
- 3D/2D 선택 저장 키: `arm-factory:view:v1` (값 `"3d" | "2d"`, 없거나 깨지면 `"3d"`).
- 크레인 조작: ← → 좌우, ↑ = 안쪽(−z), ↓ = 앞쪽(+z), 스페이스 집기. 화면 버튼 4방향은 누르고 있는 동안.
- 매 태스크 끝: `npx vitest run`, `npm run typecheck`, `npx eslint src`, 화면 태스크는 `npm run build` + 원근님 브라우저 확인 후 커밋.

## Review Focus

1. **크레인을 대각선으로 움직이며 레일 끝(x·z 모서리)에 부딪힘** → 두 축 모두 범위 안에서 멈추고 속도 0, 다른 축은 계속 움직임. (Task 4 테스트)
2. **3D 불러오기 실패·WebGL 없음(오래된 휴대폰)** → 오류 없이 2D 보기로, 전환 버튼은 3D를 못 고르게. (Task 2 테스트 + 수동)
3. **떨어진 인형이 다른 인형 위·더미 밖에 놓임** → 더미 범위 안 가장 가까운 빈자리, 꽉 차도 무한 반복 없음. (Task 5 테스트)
4. **3D 화면을 열어 둔 채 페이지 이동 반복** → 렌더러·도형·재질이 정리되어 메모리가 계속 늘지 않음. (Task 2 테스트: `disposeGroup`가 모든 도형·재질의 `dispose`를 한 번씩 부름)
5. **`/`에서 3D 화면을 비스듬히 돌린 채 팔 끝을 끌기** → 마우스 광선이 z = 0 평면과 만나는 점으로 끌기, 평면과 거의 평행이면 무시. (Task 11 테스트)

---

## 파일 구조

| 파일 | 하는 일 |
|---|---|
| `src/lib/sim/viewMode.ts` (+test) | 3D/2D 선택 읽기·쓰기 검증, 탭 키보드 이동 계산 |
| `src/components/sim/SimulatorShell.tsx` + `.module.css` | 공용 틀 (칩, 장면 칸, 작은 창, 안내, 전환 버튼, 탭) |
| `src/components/sim/useViewMode.ts` | 선택 기억 (`useSyncExternalStore`, `useLineRecord` 와 같은 방식) |
| `src/components/three/stage.ts` | 렌더러·카메라·조명·바닥·격자·OrbitControls·크기 맞추기·정리 |
| `src/components/three/labels.ts` (+test) | 3D 위치 → 화면 px 표지판 |
| `src/components/three/parts.ts` (+test) | 공용 부품과 `setArmPose`·`setCrane` 등 갱신 함수, `disposeGroup` |
| `src/components/three/Scene3D.tsx` | 동적 import, 프레임마다 `update` 호출, 실패 시 `onFail` |
| `src/components/three/scenes/{line,crane,factory,arm}Scene.ts` (+test) | 화면별 `build`/`update` |
| `src/lib/crane/crane.ts`, `prizes.ts`, `game.ts`, `arcade.ts` | 크레인 2차원 |
| `src/components/draw/scene.ts` | `drawPitMap` (2D 보기의 위에서 본 지도) |
| `src/components/{Line,Crane,Factory,Arm}Lab.tsx` | 각 화면을 공용 틀로 |

---

### Task 1: `three` 설치 + 보기 선택 + 공용 틀

**Files:**
- Create: `src/lib/sim/viewMode.ts`, `src/lib/sim/viewMode.test.ts`, `src/components/sim/useViewMode.ts`, `src/components/sim/SimulatorShell.tsx`, `src/components/sim/SimulatorShell.module.css`
- Modify: `package.json` (`three`, `@types/three` 개발용)

**Interfaces:**
- Produces:
  - `type ViewMode = "3d" | "2d"`, `VIEW_KEY = "arm-factory:view:v1"`, `parseViewMode(raw: string | null): ViewMode`
  - `nextTab(ids: string[], current: string, key: string): string` (ArrowRight/ArrowLeft 순환, Home/End, 그 외 키는 current)
  - `useViewMode(): [ViewMode, (m: ViewMode) => void]` (서버 스냅숏 `"3d"`)
  - `SimulatorShell` props: `{ chips: { id: string; label: ReactNode; tone?: "ok" | "ng" | "muted" }[]; chipsSummary: string; view3d: ReactNode; view2d: ReactNode; can3d: boolean; inset?: ReactNode; hints?: string[]; tabs: { id: string; label: string; content: ReactNode }[] }`

- [ ] **Step 1: 실패하는 테스트 작성** — `viewMode.test.ts`
  - `parseViewMode(null) === "3d"`, `("2d") === "2d"`, `("3D") === "3d"`(대소문자 다름 = 깨짐 → 기본), `("{}") === "3d"`
  - `nextTab(["a","b","c"],"c","ArrowRight") === "a"`, `("a","ArrowLeft") === "c"`, `("b","Home") === "a"`, `("b","End") === "c"`, `("b","x") === "b"`
- [ ] **Step 2:** `npx vitest run src/lib/sim` → FAIL (모듈 없음)
- [ ] **Step 3:** `viewMode.ts` 구현 → PASS
- [ ] **Step 4:** `npm install three` , `npm install -D @types/three` (설치 전 원근님께 무엇을 설치하는지 알림). `npm audit` 결과 기록.
- [ ] **Step 5:** `useViewMode` + `SimulatorShell` 작성. 배치·색·글자는 시안 CSS 그대로(칩 위 왼쪽, 작은 창 왼쪽 아래, 안내 그 옆, 전환 버튼 오른쪽 아래, 패널 폭 340px). 900px 미만은 패널이 아래로, 장면 높이 60vh. 탭은 `role="tablist"`/`tab`/`tabpanel`, `nextTab`로 키보드 이동. 칩 묶음에 `aria-label={chipsSummary}`. `can3d === false`면 3D 버튼 비활성 + 2D 표시.
- [ ] **Step 6:** 검사 4종 통과 → 커밋 `feat: 시뮬레이터 공용 틀과 3D/2D 선택 저장`

### Task 2: 3D 무대 + 표지판 + `Scene3D`

**Files:**
- Create: `src/components/three/stage.ts`, `src/components/three/dispose.ts`, `src/components/three/dispose.test.ts`, `src/components/three/labels.ts`, `src/components/three/labels.test.ts`, `src/components/three/Scene3D.tsx`

**Interfaces:**
- Consumes: Task 1 `SimulatorShell` (`view3d` 칸에 넣음)
- Produces:
  - `createStage(host: HTMLElement, opts: { target: [number, number, number]; camera: [number, number, number]; reducedMotion: boolean }): Stage` — `Stage = { scene; camera; controls; render(): void; resize(): void; dispose(): void }`
  - `disposeGroup(o: THREE.Object3D): void` (`dispose.ts`)
  - `toScreen(ndc: { x: number; y: number; z: number }, w: number, h: number): { left: number; top: number; visible: boolean }`
  - `Scene3D<P, S>` props: `{ build: (scene: THREE.Scene) => P; update: (parts: P, state: S, dt: number) => void; state: () => S; labels?: (parts: P) => { text: string; cls: string; at: THREE.Vector3 }[]; view: { target; camera }; onFail: () => void; ariaLabel: string }`
- [ ] **Step 1: 실패하는 테스트** — `dispose.test.ts`: 메시 3개(재질 2개 공유)인 그룹에 `disposeGroup` → 도형 `dispose` 3번, 재질 `dispose` 2번 (`vi.spyOn`). `labels.test.ts`: `toScreen({x:0,y:0,z:0.5},800,600)` → `{left:400, top:300, visible:true}`; `({x:-1,y:1,...})` → `{0,0}`; `z > 1`(카메라 뒤) → `visible:false`
- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 → PASS
- [ ] **Step 4:** `stage.ts` — 시안 값 그대로: 배경·안개(3~7m), 반구광 0.9 + 해 1.6 (그림자 2048, 휴대폰(`matchMedia("(max-width: 900px)")`)은 1024), 바닥 6×4, 격자 4m/40칸, `maxPolarAngle = π·0.49`, 감쇠. `ResizeObserver`로 크기 맞추기. `dispose()`는 반복 중지·컨트롤·렌더러 해제·`disposeGroup(scene)` 호출.
- [ ] **Step 5:** `Scene3D.tsx` — `useEffect`에서 `import("./stage")` 등 동적 불러오기, WebGL 만들기 실패나 import 실패면 `onFail()`. 반복은 `requestAnimationFrame`, `state()`를 매 프레임 읽음(React 다시 그리기 없음). 정리 함수에서 `dispose()`.
- [ ] **Step 6:** 검사 4종 → 커밋 `feat: 3D 무대·표지판·Scene3D`

### Task 3: 공용 3D 부품

**Files:**
- Create: `src/components/three/parts.ts`, `src/components/three/parts.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_ARM`, `forwardKinematics`, `jointPositions` (`src/lib/robotics/kinematics.ts`), `DollKind`, `Defect` (`prizes.ts`), `CABINET` (`draw/scene.ts`)
- Produces (모두 `THREE.Group` 기반, 이름 붙은 자식):
  - `makeArm(): ArmModel` (`{ root, waist, links: [Group, Group, Group], grip, fingers: [Mesh, Mesh] }`), `setArmPose(m: ArmModel, q: Joints, gripper: "open" | "closed"): void`
  - `makeDoll(kind: DollKind, defect: Defect): THREE.Group`
  - `makeLotBox(): THREE.Group`, `makeConveyor(x0: number, x1: number): { root; rollers: Mesh[] }`, `makeOpenBin(w, h, d, tone: "shelf" | "reject"): THREE.Group`
  - `makeUpCamera(): { root; flash: PointLight }`, `makeSignalTower(): SignalTower`, `setSignal(t, s: "run" | "stop" | "idle")`, `makeAxes(len: number): THREE.Group`, `makeSafetyZone(w: number, d: number): THREE.LineSegments`
  - `makeCabinet(cfg: CraneConfig, offsetX: number): CabinetModel` (`{ root, trolley, cable, claw, fingers }`), `setCrane(c: CabinetModel, s: CraneState, cfg: CraneConfig, offsetX: number): void`
- [ ] **Step 1: 실패하는 테스트** (Three.js는 WebGL 없이 node에서 장면 구성 가능)
  - `팔 끝 = 순기구학`: q 3세트(`[0.3,-0.8,-1.0]`, `[1.2,0.4,-2.0]`, `[2.5,-1.5,0.5]`)에서 `setArmPose` 후 `grip.getWorldPosition()` 의 (x, y)가 `forwardKinematics(DEFAULT_ARM, q)` 와 1e-9 안, z = 0
  - `허리 0°`: `waist.rotation.y === 0` 항상
  - `그리퍼`: 닫힘일 때 손가락 사이 간격 < 열림일 때
  - `대차 = 상태` (Task 4 이후 활성화할 테스트를 `it.todo`로 자리만): trolley.position.x = `s.x + offsetX`, z = `s.z`; 집게 끝 높이 = `s.clawY`
  - `불량 눈`: `makeDoll("common","eye")` 의 눈 메시 1개, `"none"` 2개
- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 (모양·색은 시안 `makeDoll`·`openBin`·`lotBox`·로봇 링크 코드 옮김; 재질은 종류별 1개 공유) → PASS
- [ ] **Step 4:** 버그 주입 확인: `setArmPose`에서 `links[1]` 회전에 `q[2]` 를 넣으면 "팔 끝 = 순기구학"이 실패하는지 (python으로 바꾸고 `assert count==1`, 되돌림)
- [ ] **Step 5:** 검사 → 커밋 `feat: 공용 3D 부품 (팔 = 순기구학 테스트)`

### Task 4: 크레인 앞뒤 — 대차·흔들림·잡기·운반

**Files:**
- Modify: `src/lib/crane/crane.ts`, `src/lib/crane/crane.test.ts`

**Interfaces:**
- Produces:
  - `PitItem` 에 `z: number` 추가
  - `CraneConfig` 에 `railZMin: -0.12`, `railZMax: 0.12`, `pitHalfDepth: 0.12`, `exitZ: 0` 추가 (기존 값 불변)
  - `CraneInput = { dir: -1|0|1; depth: -1|0|1; drop: boolean }` (`depth` −1 = 안쪽 −z)
  - `CraneState` 에 `z, vz, az, thetaZ, omegaZ` 추가. `carry = { fromX, fromZ, ux, uz, t, profile }` (직선 거리 하나로 사다리꼴 → 두 축 동시 도착)
  - `gripChance(item, x, z, cfg)` — r = 평면 거리 / (w/2)
- [ ] **Step 1: 실패하는 테스트** (기존 테스트의 입력에 `depth: 0`, 인형에 `z: 0` 을 붙여 컴파일되게 한 뒤 추가)
  - `↓ 를 누르면 앞으로(+z) 가고 railZMax 에서 멈춤, 속도 0`
  - `대각선으로 모서리에 부딪혀도 두 축 모두 범위 안` (dir 1, depth 1, 20초)
  - `앞뒤로 가속하면 thetaZ 가 흔들리고, theta 는 0 그대로`
  - `잡기 확률: 인형 바로 위 = grip×gripStrength, (dx,dz)=(w/4,w/4) → 1-0.5 배`
  - `z 가 어긋나 인형 반폭 밖이면 내려가도 바닥까지 (집지 못함)`
  - `운반: (x,z) 어디서 출발해도 출구 (exitX, exitZ) 에 x·z 동시 도착`
  - `미끄러짐 판정은 합친 각 hypot(theta, thetaZ)` — 앞뒤로만 크게 흔들어도 미끄러짐이 일어남 (시드 고정)
  - 기존 `재현성`·`인형 수 보존` 테스트는 2차원 입력으로 다시 돌려 그대로 통과
- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 (흔들림은 두 축 독립 진자, 같은 감쇠·길이; 떨굼 위치 = (x + L sin θ, z + L sin θz)) → PASS
- [ ] **Step 4:** 버그 주입 2개: 잡기에서 `dz` 무시 / 운반에서 z 축 무시 → 각각 해당 테스트 실패 확인 후 되돌림
- [ ] **Step 5:** 커밋 `feat: 크레인 앞뒤 움직임 (2축 대차·흔들림·잡기·운반)`

### Task 5: 인형 더미 2차원 + 게임·측정

**Files:**
- Modify: `src/lib/crane/prizes.ts`, `prizes.test.ts`, `crane.ts` (`placeItem`), `game.ts`, `game.test.ts`, `arcade.test.ts`, `src/lib/line/testPlayer.ts`, `src/lib/line/plant.test.ts`

**Interfaces:**
- Consumes: Task 4
- Produces: `fillPit(...)` 시그니처 그대로, 인형마다 `(x, z)`. `placeItem(pit, item, cfg)` 은 `(x, z)` 기준 가장 가까운 빈자리. `PIT_COUNT` 는 측정 후 결정(시작 9). 겹침 = 중심 거리 < (wa + wb)/2.
- [ ] **Step 1: 실패하는 테스트**
  - `fillPit: 시드 200개 × 20번 채우기, 모두 범위 안(x: pitMin+w/2 ~ pitMax−w/2, |z| ≤ pitHalfDepth − w/2), 서로 겹치지 않음`
  - `placeItem: 다른 인형 위로 떨어지면 겹치지 않는 가장 가까운 자리`, `더미 밖으로 떨어지면 안으로`
  - 시드 42 기록 테스트: **2차원 결과로 새로 기록** (테스트 주석에 "2026-12-09 크레인 2차원 전환으로 다시 기록" 명시)
  - `game`: 입력 `depth` 가 대기 중에만 크레인에 전달, 시도 끝나면 채우기 (기존 테스트 유지)
- [ ] **Step 2:** FAIL → **Step 3:** 구현 (자리 찾기: 난수 후보 40개 중 첫 빈자리, 없으면 0.005m 격자 전체에서 원래 위치에 가장 가까운 빈자리; 격자에도 없으면 고르게 다시 배치 — 무한 반복 금지) → PASS
- [ ] **Step 4:** `testPlayer.attempt` 를 두 축 정조준으로 (x 먼저, 그다음 z — 각 축 같은 멈춤거리 규칙). `plant.test`·`game.test`·`arcade.test` 의 조준 도우미도 같게.
- [ ] **Step 5: 측정** (임시 스크립트, 커밋 안 함): 시드 50개 정조준 플레이 → 크레인 점수 평균, 출하 점수 평균, 잡기 성공률, 떨굼률. 기준(지금): 크레인 15.4, 출하 11.6. ±20% 밖이면 `PIT_COUNT`·`pitHalfDepth` 조정 후 다시 측정. **결과를 원근님께 보고하고 OK 받은 뒤** 다음 단계.
- [ ] **Step 6:** 전체 테스트·검사 → 커밋 `feat: 인형 더미 2차원 + 정조준 측정`

### Task 6: 2D 보기에서 앞뒤 조작 (지도 + ↑↓)

**Files:**
- Modify: `src/components/draw/scene.ts`, `src/components/CraneLab.tsx`, `src/components/LineLab.tsx`

**Interfaces:**
- Produces: `drawPitMap(ctx, rect: { x; y; w; h }, crane: CraneState, cfg: CraneConfig, color: (id: number) => string): void` — 더미 위에서 본 모습(테두리, 인형 원, 집게 십자, 출구 표시)
- [ ] **Step 1:** 두 화면의 키 입력에 ↑↓ (`depth`), 화면 버튼 ▲▼ 추가 (누르고 있기, 기존 ◀▶ 방식 그대로). 대기 중이 아니면 무시.
- [ ] **Step 2:** 2D 크레인 그림 오른쪽 위 구석에 `drawPitMap`. 옆모습의 인형은 앞(+z)일수록 조금 아래·크게 그려 깊이감 (선택).
- [ ] **Step 3:** 검사 + `npm run build` → 원근님 브라우저 확인 (`/crane`·`/line`에서 앞뒤로 움직여 잡기) → 커밋 `feat: 2D 보기 앞뒤 조작과 위에서 본 지도`

### Task 7: `/line` 3D 장면

**Files:**
- Create: `src/components/three/scenes/lineScene.ts`, `lineScene.test.ts`

**Interfaces:**
- Consumes: Task 3 부품, `PlantState` (`plant.ts`), `BIN_X`, `CAMERA`, `CRANE_OFFSET`, `UNLOAD` (`layout.ts`)
- Produces: `buildLine(scene: THREE.Scene): LineParts`, `updateLine(p: LineParts, s: PlantState, dt: number): void`, `lineLabels(p: LineParts, s: PlantState)`
- [ ] **Step 1: 실패하는 테스트**
  - `검사 로봇 팔 끝 = forwardKinematics(DEFAULT_ARM, s.inspector.q)` (playAll 중간 상태 여러 개)
  - `상자 모형 개수·x = s.boxes.boxes` (L-n 순서), `칸별 인형 모형 수 = s.inspector.bins[*].length`
  - `대차 = s.game.crane.x + CRANE_OFFSET, z = s.game.crane.z`
  - `들고 있는 인형(held)은 그리퍼에 붙어 있음 (월드 위치 거리 < 0.05)`
  - `같은 상태로 update 두 번 → 모형 수 늘지 않음` (인형 모형은 id로 재사용, 사라진 id는 정리)
- [ ] **Step 2:** FAIL → **Step 3:** 구현 (배치는 시안: 안전 구역 0.78×0.44 @ x −0.19, 신호등 (0.2, −0.2), 좌표축 (−0.62, 0, 0.3)) → PASS
- [ ] **Step 4:** 버그 주입: 대차 z 에 `crane.x` 사용 → 실패 확인 → 커밋 `feat: 통합 라인 3D 장면`

### Task 8: `/line` 시뮬레이터 화면

**Files:**
- Modify: `src/components/LineLab.tsx`, `src/components/LineCards.tsx` (필요 시 카드 겉 테두리만 탭용으로), `src/app/line/page.tsx`

- [ ] **Step 1:** `LineLab`을 `SimulatorShell`로: `view2d` = 기존 캔버스, `view3d` = `Scene3D(buildLine, updateLine)`.
  - 칩: 운전(진행/끝) · 크레인 시도 n/10 · 상자 L-n 상태 · 로봇 단계 · 사이클 · 비전 판정 · 출하 점수 · 수율
  - 탭: 운전(조작 버튼·배속·공정 단계·출하 점수·검사 결과 10칸) / 카메라(`LineCameraCard`) / 실적(`LineStatsCard`) / 로트(`LotCard`) / 🏆(`RankingCard`, `gameKey` 그대로)
  - 작은 창: 비전 카메라 48×48 + 판정 글자
  - 안내: "왼쪽 드래그: 회전", "오른쪽 드래그: 이동", "휠: 확대", "← → ↑ ↓ 이동 · 스페이스 집기"
- [ ] **Step 2:** 키보드 입력은 3D 캔버스에 초점이 있어도 동작 (지금처럼 창 전체에서 받되 입력칸 안에서는 무시).
- [ ] **Step 3:** 검사 + build → 원근님 브라우저 확인 체크리스트: 처음 3D, 전환·새로고침 후 유지, 한 판 끝까지, 랭킹 저장, 휴대폰 폭(개발자 도구 390px) → 커밋 `feat: /line 3D 시뮬레이터 화면`

### Task 9: `/crane` 3D 장면 + 화면

**Files:**
- Create: `src/components/three/scenes/craneScene.ts`, `craneScene.test.ts`
- Modify: `src/components/CraneLab.tsx`, `src/components/CraneCards.tsx`
- Interfaces: `buildCrane(scene)`, `updateCrane(p, s: ArcadeState, dt)`
- [ ] **Step 1: 테스트** — 대차 = `s.game.crane.(x, z)` (offset 0), 정리 로봇 팔 끝 = 순기구학(`s.sorter.q`), 미끄럼틀 인형 위치가 `t / CHUTE_TIME` 따라 위→아래, 칸별 인형 수 = `s.sorter.shelves`
- [ ] **Step 2:** FAIL → 구현 → PASS → 버그 주입 1개
- [ ] **Step 3:** 화면: 칩(시도·점수·정리 로봇 단계), 탭(가방 / 정리 로봇 / 도감 / 기록) — 지금 카드 재사용 → 원근님 확인 → 커밋 `feat: /crane 3D 시뮬레이터`

### Task 10: `/factory` 3D 장면 + 화면

**Files:**
- Create: `src/components/three/scenes/factoryScene.ts`, `factoryScene.test.ts`
- Modify: `src/components/FactoryLab.tsx`, `src/components/FactoryCards.tsx`
- Interfaces: `buildFactory(scene)`, `updateFactory(p, s: FactoryState, dt)`
- [ ] **Step 1: 테스트** — 로봇 팔 끝 = 순기구학(`s.cell.q`), 컨베이어 부품 모형 x = `s.line` 부품 x, 정상/불량 상자 개수 = `s.bins.ok/ng.length`
- [ ] **Step 2:** FAIL → 구현 → PASS → 버그 주입 1개
- [ ] **Step 3:** 화면: 칩(운전·처리 수·로봇 단계·비전 판정), 탭(운전: 시작·배속·잡음 / 카메라 / 로봇 상태 / 집계), 작은 창 비전 → 원근님 확인 → 커밋 `feat: /factory 3D 시뮬레이터`

### Task 11: `/` 로봇팔 3D + 평면 끌기

**Files:**
- Create: `src/lib/robotics/pick.ts`, `pick.test.ts`, `src/components/three/scenes/armScene.ts`, `armScene.test.ts`
- Modify: `src/components/ArmLab.tsx`, `src/components/three/Scene3D.tsx` (선택: 포인터 콜백)

**Interfaces:**
- Produces: `rayToPlaneZ0(origin: [number, number, number], dir: [number, number, number]): { x: number; y: number } | null` (|dir.z| < 1e-6 이거나 교점이 카메라 뒤면 null); `buildArm(scene)`, `updateArm(p, view: { q; gripper; points; preview })`
- [ ] **Step 1: 테스트** — `rayToPlaneZ0([0,0,1],[0,0,-1]) → {0,0}`, `([0.2,0.3,1],[0.1,0,-1]) → {0.3,0.3}`, 평행 → null, 뒤쪽 → null; `armScene`: 팔 끝 = 순기구학, 티칭 포인트 표시 수 = 포인트 수
- [ ] **Step 2:** FAIL → 구현 → PASS
- [ ] **Step 3:** `Scene3D`에 `onPointer(kind: "down" | "move" | "up", ray)` 추가: 팔 끝 근처(화면 거리 24px 안)를 누르면 끌기 시작 + `controls.enabled = false`, 놓으면 다시 켬. 교점은 지금의 끌기 계산(`planDrag`)에 그대로.
- [ ] **Step 4:** 화면: 칩(끝점 X·Y, 관절 각도, 모드, 재생 상태), 탭(조그 / 티칭 펜던트 / 속도 그래프) → 원근님 확인(끌기·재생·전환) → 커밋 `feat: / 로봇팔 3D 시뮬레이터`

### Task 12: 마무리

- [ ] README: 3D 시뮬레이터 소개, 크레인 앞뒤, 테스트 수, 문제 해결 기록(겪은 것만), 화면 캡처는 원근님이 찍어 주시면 넣음
- [ ] 전체 검사 + build, 사이트 용량(`three` 포함 첫 화면 JS 크기) 기록
- [ ] `tasks/progress.md` 기록, 원근님 허락 후 푸시 → Vercel 배포 확인
