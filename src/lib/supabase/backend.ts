/**
 * 실제 Supabase 호출만 얇게 담당 (판단은 lib/line/ranking.ts, 거기서 테스트).
 * 오류는 그대로 던지고, ranking.ts 의 friendlyError 가 쉬운 말로 바꾼다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LineBackend } from "../line/ranking";

export function supabaseBackend(sb: SupabaseClient): LineBackend {
  return {
    async currentUserId() {
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      return data.session?.user.id ?? null;
    },
    async signInGuest() {
      const { data, error } = await sb.auth.signInAnonymously();
      if (error) throw error;
      if (!data.user) throw new Error("게스트 로그인 결과에 사용자가 없어요");
      return data.user.id;
    },
    async saveNickname(userId, nickname) {
      const { error } = await sb.from("profiles").upsert({ id: userId, nickname }, { onConflict: "id" });
      if (error) throw error;
    },
    async insertGame(row) {
      const { error } = await sb.from("games").insert(row); // user_id 는 서버가 auth.uid() 로 채움
      if (error) throw error;
    },
    async topScores(limit) {
      const { data, error } = await sb.rpc("top_scores", { lim: limit });
      if (error) throw error;
      return data;
    },
  };
}
