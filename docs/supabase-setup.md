# Supabase 준비 안내 (직접 하실 부분)

전체 라인(`/line`) 기록을 **서버에 저장하고 랭킹을 보여 주려면** Supabase(무료 데이터베이스 서비스)가 필요해요.
계정·키는 원근님만 다루고, Claude 는 키 값을 보지 않아요. 아래 순서대로 하시면 돼요 (약 15분).

> 메뉴 이름은 Supabase 화면이 바뀌면서 조금 다를 수 있어요. 비슷한 이름을 찾으시면 돼요.

---

## 1. 계정과 프로젝트 만들기

1. https://supabase.com 에서 **Start your project** → GitHub 계정으로 가입
2. **New project**
   - Name: `arm-factory`
   - Database Password: **Generate** 눌러 만든 뒤 비밀번호 관리자에 저장 (앱에서는 안 씀, 채팅에 붙여넣지 마세요)
   - Region: **Northeast Asia (Seoul)**
   - Plan: Free
3. 1~2분 기다리면 프로젝트 화면이 열려요.

> 무료 프로젝트는 **1주일 동안 아무도 안 쓰면 잠들어요**. 대시보드에서 Restore 를 누르면 다시 깨어나요.

## 2. 게스트(익명) 로그인 켜기

**Authentication → Sign In / Providers** (또는 Providers) → **Allow anonymous sign-ins** 켜기 → Save

- 방문자가 회원가입 없이 닉네임만 정하고 바로 기록을 남길 수 있게 하는 설정이에요.

## 3. 테이블과 보안 규칙 만들기

1. 왼쪽 **SQL Editor → New query**
2. 프로젝트의 `supabase/schema.sql` 파일 내용을 **전부 복사해서 붙여넣기 → Run**
3. 아래쪽에 `Success. No rows returned` 가 나오면 성공

### 제대로 됐는지 확인 (같은 SQL Editor 에서 한 줄씩 Run)

```sql
-- ① 두 테이블 모두 rowsecurity 가 true 여야 해요 (행 단위 보안 켜짐)
select tablename, rowsecurity from pg_tables where schemaname = 'public';

-- ② 점수 규칙 위반은 거절돼야 해요 → 오류 "games_score_range" 가 나오면 정상
insert into public.games (user_id, attempts, score, passed_common, passed_uncommon, passed_rare, rejected)
values (gen_random_uuid(), 10, 99, 0, 0, 0, 0);

-- ③ 랭킹 함수: 아직 기록이 없으니 빈 결과가 나오면 정상
select * from public.top_scores();
```

결과(오류 문구 포함)를 캡처해서 보여 주시면 제가 확인할게요. **키 값은 캡처에 넣지 마세요.**

## 4. 키를 내 컴퓨터에 넣기 (`.env.local`)

1. **Project Settings → API Keys** (또는 Data API)에서 두 가지를 찾아요
   - **Project URL** (`https://xxxx.supabase.co`)
   - **Publishable key** (`sb_publishable_...`) — 없으면 Legacy 탭의 **anon public** 키
2. 프로젝트 폴더의 `.env.example` 을 복사해서 이름을 `.env.local` 로 바꾸고, `=` 뒤에 붙여넣기
3. 저장

⚠️ 지켜 주세요
- **service_role / secret 키는 절대 쓰지 않아요.** 모든 보안 규칙을 건너뛰는 관리자 열쇠예요.
- 키를 채팅에 붙여넣지 마세요. 저는 "값이 들어 있는지"만 확인할게요.
- publishable(anon) 키는 원래 브라우저에 공개되는 키예요. 대신 3번의 보안 규칙(RLS)이
  "본인 기록만 쓰기, 점수 규칙 검사, 고치기·지우기 금지"를 서버에서 지켜 줘요.

## 5. Vercel 에도 넣기 (배포된 사이트용)

Vercel → `arm-factory` 프로젝트 → **Settings → Environment Variables** 에서 두 개 추가
(Production, Preview 둘 다 체크):

| 이름 | 값 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 4번의 Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 4번의 publishable(anon) 키 |

다시 배포는 7단계에서 코드를 올릴 때 같이 돼요.

## 6. 끝나면

Claude 에게 **"Supabase 설정 다 했어"** 라고 말해 주세요. 6단계(실제 연결)를 시작해요.
키를 안 넣어도 사이트는 브라우저 저장 방식으로 계속 동작해요.

---

### 만들어지는 것 한눈에

| 이름 | 내용 | 누가 볼 수 있나 |
|---|---|---|
| `profiles` | 게스트 1명 = 닉네임 1개 (2~12자) | 본인만 |
| `games` | 한 판 = 출하 점수·통과 인형 수(종류별)·불량함 수 1줄 | 본인만 (저장 후 수정·삭제 불가) |
| `top_scores()` | 상위 10명의 닉네임·최고 점수·판 수 | 누구나 (다른 정보는 안 나옴) |

서버가 거절하는 것: 시도 10번이 아님 / 점수 0~50 밖 / 통과 + 불량함 합계 10개 초과 /
점수 ≠ 통과한 일반×1 + 보통×3 + 희귀×5 (불량함은 0점) / 30초 안에 또 저장(도배 방지)
