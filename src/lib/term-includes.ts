import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/**
 * 기수들의 **품는 관계** — 반 → 그 반이 품는 반 (DB `public.term_section_includes` → `private.section_includes`, 도메인 규칙 1 "반 권한").
 * 승인 · 반 배정이 "품는 반과 품기는 반을 함께 배정하지 않는다"(`includedOverlapError`, 2026-12-31)를 볼 때 쓴다.
 *
 * **하나라도 못 읽으면 null** — 읽기 오류를 "품는 반 없음" 으로 판정하지 않는다 (부르는 쪽이 배정하지 않는다).
 * 반 목록은 공개라 학생 세션 · 서비스 롤 어느 쪽으로도 읽힌다 (security invoker).
 */
export async function readTermIncludes(client: SupabaseClient<Database>, termIds: readonly (number | null | undefined)[]): Promise<Map<number, number[]> | null> {
  const ids = [...new Set(termIds.filter((t): t is number => typeof t === "number"))];
  const out = new Map<number, number[]>();
  const results = await Promise.all(ids.map((t) => client.rpc("term_section_includes", { p_term_id: t })));
  for (const { data, error } of results) {
    if (error || !data) return null;
    for (const r of data) out.set(r.section_id, [...(out.get(r.section_id) ?? []), r.included_id]);
  }
  return out;
}
