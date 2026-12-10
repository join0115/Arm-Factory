# 🦾 Arm Factory — 로봇팔 · 공장 라인 3D 시뮬레이터

> 브라우저에서 돌아가는 **작은 스마트팩토리**입니다. 3관절 로봇팔이 **가상 카메라의 판정대로** 부품과 인형을 분류하고,
> 공장을 8시간 돌려 **OEE(설비 종합 효율)** 를 계산하며, 같은 신호를 **PLC 래더**로 나란히 계산해 검증합니다.

[![CI](https://github.com/join0115/Arm-Factory/actions/workflows/ci.yml/badge.svg)](https://github.com/join0115/Arm-Factory/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?logo=threedotjs&logoColor=white)
![Vitest](https://img.shields.io/badge/tests-547%20passed-brightgreen?logo=vitest&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-yellow)

### 👉 [사이트 바로 가기 — arm-factory.vercel.app](https://arm-factory.vercel.app/line)

![Arm Factory 데모: 전체 라인, 공장 라인, PLC 래더, OEE 대시보드](docs/demo/demo.gif)

<sub>🎬 37초 데모: 전체 라인 → 공장 라인 → PLC 가상 시운전 → OEE 대시보드 · [스크린샷 더 보기](docs/SCREENSHOTS.md)</sub>

<br>

## 📌 화면 5개

| 화면 | 하는 일 |
|---|---|
| [🦾 로봇팔 랩](https://arm-factory.vercel.app) | 그리퍼를 끌면 **역기구학**으로 따라옴. 위치를 저장(티칭)하고 **PTP·LIN + 사다리꼴 속도**로 재생 |
| [🏭 공장 라인](https://arm-factory.vercel.app/factory) | 컨베이어 → **가상 카메라 이미지 분석**(깨짐·색 불량) → 로봇팔이 정상/불량 상자로 분류 |
| [🔌 PLC 가상 시운전](https://arm-factory.vercel.app/factory) | 공장 신호를 **11줄 래더**에 넣어 나란히 계산, 배선도·래더 모니터·비상정지/센서 고장 흉내 |
| [🔗 전체 라인](https://arm-factory.vercel.app/line) | 직접 조종하는 **인형뽑기** → 상자(로트) → 컨베이어 → 인형 검사 → 분류, 출하 점수로 **서버 랭킹** |
| [📊 대시보드](https://arm-factory.vercel.app/dashboard) | 8시간 교대 근무 시뮬레이션 → **OEE = 가동률 × 성능 × 품질**, 손실 폭포·원인 순위 |

모든 화면은 **Three.js 3D 시뮬레이터**(상태 칩 · 회전되는 3D 장면 · 탭 패널)이고, 버튼 하나로 2D로 바꿀 수 있습니다.

<br>

## ✨ 핵심 포인트

- **계산과 화면을 완전히 분리** — 기구학·궤적·공장·비전·PLC는 전부 `src/lib`의 순수 함수. 3D는 계산 상태를 **옮겨 그리기만** 해서 2D·테스트와 어긋날 수 없음
- **진짜 이미지 분석** — 카메라가 픽셀 이미지를 만들고, 판정 함수는 **이미지만** 받음(덩어리 분석 · 오츠 이진화). 잡음을 올려 오판이 생기는 지점을 직접 볼 수 있음
- **산업 현장 개념을 코드로** — PTP/LIN 이동, 티칭 펜던트, 로트 추적, OEE 손실 분석, PLC 래더 스캔과 **섀도 운전**(10분 동안 매 걸음 공장과 일치 확인)
- **가짜 숫자 없는 대시보드** — 실제 공장 계산을 8시간 돌린 결과. 같은 시드 = 같은 결과, 계산은 **Web Worker**에서 해서 화면이 멈추지 않음
- **테스트 547개 + 버그 주입** — 일부러 버그를 넣어 테스트가 잡는지 확인하는 방식으로 테스트 자체도 검증. 서버 점수 규칙은 DB 제약으로 다시 검사(Supabase RLS)

<br>

## 🔍 문제 해결 사례 (대표 2개)

**① 팔이 반대편으로 넘어가면 관절이 354° 튐**
측정해 보니 오른쪽·왼쪽의 "아래 방향" 자세가 각도로 **한 바퀴 차이**여서, 코드로는 해결할 수 없고 그리퍼가 반드시 360° 돌아야 했습니다.
→ 손목 범위를 ±270°로 넓히고(산업용 로봇 수준), 지금 자세에 가까운 각도 표현을 고르도록 바꿔 **기울기 0°, 끊김 없이** 넘어가게 했습니다.

**② 화면이 조금 느려지면 PLC "집기" 신호가 사라짐**
화면은 한 프레임에 공장을 여러 걸음 진행하는데 PLC는 프레임 끝에 한 번만 스캔해서, 한 걸음만 켜지는 신호를 건너뛰었습니다(50fps에서 18번 집었는데 표시 **0번**).
→ 공장과 PLC를 묶어 **걸음마다 스캔**. 20·50fps, 4배속에서도 집을 때마다 신호가 켜지는 것을 테스트로 확인했습니다.

👉 [전체 트러블슈팅 29개 보기](docs/TROUBLESHOOTING.md)

<br>

## 🏗 구조

```mermaid
graph LR
    UI["🖱 화면<br/>src/components<br/>3D·2D · 탭 · 차트"] -->|상태 읽기| LIB
    subgraph LIB["📐 src/lib — 순수 로직 (테스트 547개)"]
        ROB["robotics<br/>기구학 · 궤적 · 티칭"]
        FAC["factory<br/>컨베이어 · 비전 · 로봇 셀"]
        LINE["line · crane<br/>인형뽑기 · 로트 · 검사"]
        DASH["dashboard<br/>교대 근무 · OEE"]
        PLC["plc<br/>래더 · 스캔"]
    end
    FAC --> ROB
    LINE --> ROB
    LINE --> FAC
    DASH --> FAC
    PLC -->|신호 읽기| FAC
    LINE --> SB[("☁ Supabase<br/>게스트 로그인 · 랭킹")]
```

👉 [전체 구조도 보기](docs/ARCHITECTURE.md)

<br>

## 🛠 Tech Stack

| 분류 | 기술 |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Graphics | Three.js (3D) · HTML Canvas 2D |
| Test / CI | Vitest, GitHub Actions (타입 검사 · 린트 · 테스트 · 빌드) |
| Backend | Supabase (게스트 로그인, Postgres RLS · check 제약) |
| Deploy | Vercel |

<br>

## 🚀 실행 방법

```bash
git clone https://github.com/join0115/Arm-Factory.git
cd Arm-Factory
npm install
npm run dev      # http://localhost:3000
```

랭킹 서버는 선택입니다. `.env.example`을 `.env.local`로 복사하고 Supabase 주소·공개용 키를 넣으면 됩니다
([설정 순서](docs/supabase-setup.md)). 비워 두면 기록은 브라우저에만 저장됩니다.

<br>

## 📚 자세한 문서

| 문서 | 내용 |
|---|---|
| [프로젝트 상세](docs/FEATURES.md) | 개요·수치, 핵심 기능 19개의 동작과 계산 방법, 로드맵 |
| [트러블슈팅](docs/TROUBLESHOOTING.md) | 시뮬레이션·측정으로 원인을 찾은 기록 29개 |
| [기술적 의사결정](docs/DECISIONS.md) | 무엇을 왜 그렇게 골랐는지 |
| [테스트 현황](docs/TESTING.md) | 테스트 파일별 내용과 개수 |
| [전체 구조](docs/ARCHITECTURE.md) | 파일 단위 구조도 |

<br>

## 📈 진행 상황

6주 개인 프로젝트 (2026.12~) · AI 코딩 도구를 활용해 개발하고, 설계·검증·튜닝은 직접 했습니다.

| 1주 | 2주 | 3주 | 4주 | 5주 | 6주 |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 기구학 · 배포 ✅ | 궤적 · 티칭 ✅ | 공장 라인 ✅ | 인형뽑기 · 통합 라인 · 랭킹 ✅ | 3D 시뮬레이터 ✅ | 대시보드 · PLC · 데모 ✅ |

다음 과제: 래더가 실제로 공장을 제어하도록 전환(지금은 나란히 계산만) · 포트폴리오 연결
