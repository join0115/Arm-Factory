/**
 * Supabase 연결 (브라우저 전용). 주소·키는 환경변수에서만 읽는다 (코드에 적지 않음).
 * - 값이 없으면 null → 화면은 브라우저 기록만 씀
 * - 공개용(publishable/anon) 키만 사용. service_role/secret 키는 절대 쓰지 않음
 */
import { type SupabaseClient, createClient } from "@supabase/supabase-js";

let client: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  // Next.js 는 NEXT_PUBLIC_ 값을 빌드 때 이 자리에 넣어 줌 (그래서 process.env.이름 을 그대로 써야 함)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  client = typeof window !== "undefined" && url && key ? createClient(url, key) : null;
  return client;
}
