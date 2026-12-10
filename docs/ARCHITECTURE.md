# 🏗 전체 구조

[← README로 돌아가기](../README.md)


```mermaid
graph LR
    subgraph SCREEN["🖱 src/components"]
        UI["ArmLab.tsx<br/>캔버스 · 슬라이더 · 드래그"]
        TP["TeachPendant.tsx<br/>포인트 목록 · ▶⏸⏭⏹🔁"]
        SC["SpeedChart.tsx<br/>관절 속도 그래프"]
        HK["usePlayback · useTeachProgram<br/>재생 시계 · 브라우저 저장"]
    end
    subgraph CORE["📐 src/lib/robotics (화면과 분리된 순수 로직 → 테스트)"]
        KIN["kinematics.ts<br/>FK · IK · 관절 제한 · 바닥 · 특이점"]
        MOT["motion.ts<br/>드래그 자세 전환"]
        TRJ["trajectory.ts<br/>사다리꼴 속도 · PTP 동기화"]
        LIN["linear.ts<br/>LIN 직선 경로 미리 검사"]
        PRG["program.ts<br/>구간 계산 · 재생 진행 · 저장 형식"]
    end
    subgraph FAC["🏭 src/lib/factory (순수 로직 → 테스트)"]
        LINE["line.ts<br/>부품 생성 · 컨베이어 · 센서"]
        VIS["vision.ts<br/>가상 카메라 · 이미지 검사"]
        CELL["factory.ts<br/>로봇 셀 상태 머신 · 집계"]
    end
    subgraph CR["🧸 src/lib/crane (순수 로직 → 테스트)"]
        CRN["crane.ts<br/>크레인 물리 · 흔들리는 집게"]
        GAME["game.ts · prizes.ts<br/>한 판 규칙 · 인형 · 불량"]
    end
    subgraph LN["🔗 src/lib/line (순수 로직 → 테스트)"]
        PLANT["plant.ts<br/>라인 전체 · 파이프라인"]
        BOX["boxes.ts<br/>상자 = 로트 · 컨베이어 버퍼"]
        INS["inspector.ts<br/>검사 로봇 셀"]
        DV["dollVision.ts<br/>인형 이미지 검사"]
        RANK["score.ts · ranking.ts<br/>저장 규칙 · 랭킹 판단"]
    end
    subgraph TD["🎮 src/components/sim · three (3D 시뮬레이터)"]
        SH["SimulatorShell<br/>상태 칩 · 3D/2D 전환 · 탭"]
        S3["Scene3D · stage<br/>three 를 나중에 불러옴 · 회전 · 손잡이 끌기"]
        SCN["scenes/*Scene.ts<br/>계산 상태 → 3D 모형 (테스트)"]
    end
    SH --> S3
    S3 --> SCN
    SCN -->|상태를 읽기만| PLANT
    SCN -->|상태를 읽기만| CELL
    SB[("☁ Supabase<br/>RLS · 점수 규칙 · 랭킹 함수")]
    LL["LineLab · LineCards · LineRanking<br/>전체 라인 화면 · 🏆 랭킹"]
    LL --> PLANT
    LL --> RANK
    RANK --> SB
    PLANT --> GAME
    GAME --> CRN
    PLANT --> BOX
    PLANT --> INS
    INS --> DV
    DV -->|덩어리 분석 재사용| VIS
    INS -->|경로 미리 계산| PRG
    FL["FactoryLab · FactoryCards<br/>공장 캔버스 · 카메라 · 상태 · 집계"]
    FL --> CELL
    PLC["src/lib/plc · PlcPanel<br/>래더 · 스캔 · 섀도 운전 (테스트)"]
    FL --> PLC
    PLC -->|신호를 읽기만| CELL
    CELL --> LINE
    CELL --> VIS
    CELL -->|경로 미리 계산| PRG
    UI -->|드래그| KIN
    UI --> MOT
    TP --> HK
    HK --> PRG
    PRG --> TRJ
    PRG --> LIN
    LIN --> KIN
    HK -->|관절 속도| SC
```
