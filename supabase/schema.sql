-- ============================================================
-- Arm Factory 전체 라인(/line) — Supabase 테이블 + 보안 규칙
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run.
-- 여러 번 실행해도 안전하게 작성 (if not exists / drop ... if exists)
-- 점수 = 검사를 통과해 진열대에 놓인 인형만 (불량함은 0점)
-- 숫자 규칙은 src/lib/crane/game.ts·prizes.ts 와 같아야 함 (schema.test.ts 가 검사)
-- ============================================================

-- ── 1. 플레이어 (게스트 로그인 1명 = 1줄) ──
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 2 and 12),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "본인 프로필 읽기" on public.profiles;
create policy "본인 프로필 읽기" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "본인 프로필 만들기" on public.profiles;
create policy "본인 프로필 만들기" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists "본인 닉네임 바꾸기" on public.profiles;
create policy "본인 닉네임 바꾸기" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ── 2. 판 결과 (한 판 = 1줄, 저장 후 고치기·지우기 불가) ──
-- passed_* = 검사 통과(출하) 인형 수, rejected = 불량함에 간 인형 수
create table if not exists public.games (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  attempts int not null,
  score int not null,
  passed_common int not null check (passed_common >= 0),
  passed_uncommon int not null check (passed_uncommon >= 0),
  passed_rare int not null check (passed_rare >= 0),
  rejected int not null check (rejected >= 0),
  created_at timestamptz not null default now(),
  -- 서버 검사: 화면을 거치지 않고 직접 보내도 규칙에 안 맞으면 거절
  constraint games_attempts check (attempts = 10),
  constraint games_score_range check (score between 0 and 50),
  constraint games_caught_max check (passed_common + passed_uncommon + passed_rare + rejected <= 10),
  constraint games_score_sum check (score = passed_common * 1 + passed_uncommon * 3 + passed_rare * 5)
);

create index if not exists games_user_created on public.games (user_id, created_at desc);

alter table public.games enable row level security;

drop policy if exists "본인 판 읽기" on public.games;
create policy "본인 판 읽기" on public.games
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "본인 판 저장" on public.games;
create policy "본인 판 저장" on public.games
  for insert to authenticated with check (user_id = (select auth.uid()));

-- 도배 방지: 한 판은 최소 1분 넘게 걸리므로, 같은 사람이 30초 안에 또 저장하면 거절
create or replace function public.games_rate_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.games g
    where g.user_id = new.user_id and g.created_at > now() - interval '30 seconds'
  ) then
    raise exception '너무 빨리 저장했어요. 잠시 뒤에 다시 시도하세요.';
  end if;
  return new;
end;
$$;

drop trigger if exists games_rate_limit on public.games;
create trigger games_rate_limit before insert on public.games
  for each row execute function public.games_rate_limit();

-- ── 3. 랭킹 상위 10명 (닉네임·최고 점수·판 수만 공개, 다른 정보는 안 보임) ──
create or replace function public.top_scores(lim int default 10)
returns table (nickname text, best int, plays bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select p.nickname, max(g.score)::int as best, count(*) as plays
  from public.games g
  join public.profiles p on p.id = g.user_id
  group by p.id, p.nickname
  order by best desc, min(g.created_at) asc
  limit least(greatest(lim, 1), 50);
$$;

revoke all on function public.top_scores(int) from public;
grant execute on function public.top_scores(int) to anon, authenticated;
