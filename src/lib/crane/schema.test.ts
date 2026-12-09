/**
 * supabase/schema.sql 안전 검사 — 실제 DB 없이 "보안 규칙이 빠지지 않았는지"를 글자로 확인
 * (SQL 이 실제로 도는지는 Supabase SQL 편집기에서 확인: docs/supabase-setup.md)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ATTEMPTS, MAX_SCORE } from "./game";
import { PRIZES } from "./prizes";

const sql = readFileSync("supabase/schema.sql", "utf8").toLowerCase();
const TABLES = ["profiles", "games"];

describe("supabase/schema.sql 보안 규칙", () => {
  it("모든 테이블에 RLS(행 단위 보안)를 켬", () => {
    for (const t of TABLES) {
      expect(sql).toContain(`create table if not exists public.${t}`);
      expect(sql, t).toContain(`alter table public.${t} enable row level security`);
    }
  });

  it("쓰기는 로그인한 본인 것만: auth.uid() 로 검사", () => {
    expect(sql).toMatch(/create policy[^;]*on public\.profiles[^;]*for insert[^;]*auth\.uid\(\)/);
    expect(sql).toMatch(/create policy[^;]*on public\.profiles[^;]*for update[^;]*auth\.uid\(\)/);
    expect(sql).toMatch(/create policy[^;]*on public\.games[^;]*for insert[^;]*auth\.uid\(\)/);
  });

  it("판 결과는 고칠 수도 지울 수도 없음 (update·delete 규칙 없음)", () => {
    expect(sql).not.toMatch(/on public\.games[^;]*for (update|delete|all)/);
  });

  it("출하 점수 기준(/line): 검사 통과 인형만 점수, 불량함 포함 합계는 시도 수 이하", () => {
    expect(sql).toContain(`attempts = ${ATTEMPTS}`);
    expect(sql).toContain(`score between 0 and ${MAX_SCORE}`);
    expect(sql).toContain(
      `score = passed_common * ${PRIZES.common.points} + passed_uncommon * ${PRIZES.uncommon.points} + passed_rare * ${PRIZES.rare.points}`,
    );
    expect(sql).toContain(`passed_common + passed_uncommon + passed_rare + rejected <= ${ATTEMPTS}`);
  });

  it("인형 수 열은 모두 0 이상, 예전 열(common·uncommon·rare)은 없음", () => {
    for (const col of ["passed_common", "passed_uncommon", "passed_rare", "rejected"]) {
      expect(sql, col).toContain(`${col} int not null check (${col} >= 0)`);
    }
    expect(sql).not.toMatch(/^\s*(common|uncommon|rare) int/m);
  });

  it("랭킹 함수는 검색 경로를 고정 (security definer 함수의 알려진 위험 방지)", () => {
    expect(sql).toMatch(/function public\.top_scores[\s\S]*security definer[\s\S]*set search_path = ''/);
  });

  it("비밀 키(service_role)나 실제 키 값이 들어 있지 않음", () => {
    expect(sql).not.toContain("service_role");
    expect(sql).not.toMatch(/eyj[a-z0-9_-]{20,}|sb_(secret|publishable)_/);
  });
});
