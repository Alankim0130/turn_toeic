import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadChatTerms } from "@/lib/chat-context";
import { todayKST } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * **수업 도우미 일정표 그림의 자료** — `GET /api/chat/schedule?month=YYYY-MM` (2026-12-10 Alan — "강사가 설정한 일정표 그걸 이미지형태 그대로 보여주는건 안될까?").
 * 챗봇이 답 첫 줄에 `[[일정표:YYYY-MM]]` 을 쓰면 화면(`ChatSchedule`)이 여기서 그 달 반 편성 달력(수업일 · 특강) · 시간표를 받아 그린다.
 * 챗봇과 **같은 자료**(`loadChatTerms` — 지금 기수와 그다음 달, 학생 정보 없음)라 그 두 달만 준다 — 다른 달은 404.
 * 공개해도 되는 일정이라 로그인 없이 받고, 5분 동안 같은 답을 캐시한다. 못 읽으면 503 (빈 일정표를 그리지 않는다).
 */
export async function GET(request: NextRequest) {
  const m = /^(\d{4})-(\d{2})$/.exec(request.nextUrl.searchParams.get("month") ?? "");
  if (!m) return NextResponse.json({ error: "잘못된 요청이에요." }, { status: 400 });
  let terms;
  try {
    terms = await loadChatTerms(createAdminClient(), todayKST());
  } catch (e) {
    console.error(`[chat] 일정표를 읽지 못했어요: ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "일정표를 읽지 못했어요." }, { status: 503 });
  }
  const term = terms.find((t) => t.year === Number(m[1]) && t.month === Number(m[2]));
  if (!term) return NextResponse.json({ error: "그 달 일정표가 없어요." }, { status: 404 });
  return NextResponse.json({ term }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
