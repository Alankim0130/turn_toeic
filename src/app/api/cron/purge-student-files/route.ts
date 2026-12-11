import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizedCron } from "@/lib/cron-auth";
import { pruneChatLogs } from "@/lib/chat-log";
import { withThumbPaths } from "@/lib/photo-paths";
import { CHECKIN_BUCKET } from "@/lib/study-checkin";
import { STUDENT_FILE_RETENTION_DAYS, studentFilePurgeCutoff } from "@/lib/student-file-retention";

/** 밀린 것(첫날은 10월 ~ 11월 초 전부)을 한 번에 지우려고 넉넉히 — 시간 안에 못 끝낸 것은 다음 날 이어서 지운다 */
export const maxDuration = 300;

/** 한 번에 집는 줄 수. 썸네일까지 1,000개 — 저장소 삭제 한 번의 한도 안이다 */
const BATCH = 500;
/** `.in("id", …)` 한 번에 넣는 수 — 요청 주소가 길어지지 않게 (purge-receipts 와 같은 까닭) */
const IN_CHUNK = 100;
/** 이 시간을 넘기면 새 묶음을 집지 않는다 (함수 한도 300초 안에서 마무리) */
const BUDGET_MS = 240_000;

const TARGETS = [
  { table: "homework_files", bucket: "homework" },
  { table: "study_checkin_files", bucket: CHECKIN_BUCKET },
] as const;
type Target = (typeof TARGETS)[number];
type Admin = ReturnType<typeof createAdminClient>;

/** 한 묶음: 집기 → 저장소에서 지우기 → 지운 표시. 지운 줄 수, 더 남았는지 */
async function purgeBatch(admin: Admin, { table, bucket }: Target, cutoff: string): Promise<{ purged: number; more: boolean }> {
  const { data: rows, error } = await admin
    .from(table)
    .select("id, file_path")
    .is("purged_at", null)
    .lt("created_at", cutoff)
    .order("created_at")
    .order("id")
    .limit(BATCH);
  if (error) throw new Error(`${table} 대상을 못 읽었어요: ${error.message}`);
  if (!rows?.length) return { purged: 0, more: false };

  // 줄여 올린 사진은 썸네일도 같이 (`photo-paths.ts`). 없는 파일 삭제는 오류 없이 지나간다
  const { error: removeError } = await admin.storage.from(bucket).remove(withThumbPaths(rows.map((r) => r.file_path)));
  // 표시를 남기지 않는다 — 다음 날 그대로 다시 시도한다 (지운 척하는 것이 가장 나쁘다)
  if (removeError) throw new Error(`${bucket} 파일을 못 지웠어요: ${removeError.message}`);

  const now = new Date().toISOString();
  let marked = 0;
  for (let i = 0; i < rows.length; i += IN_CHUNK) {
    const ids = rows.slice(i, i + IN_CHUNK).map((r) => r.id);
    const { data: done, error: markError } = await admin.from(table).update({ purged_at: now }).in("id", ids).is("purged_at", null).select("id");
    // 파일은 이미 없다 — 표시만 실패했으므로 다음 날 다시 집지만, 없는 파일 삭제는 조용히 지나간다
    if (markError) throw new Error(`${table} 지운 표시를 못 남겼어요: ${markError.message}`);
    marked += done?.length ?? 0;
  }
  // 하나도 못 적었으면 같은 줄을 또 집게 된다 — 이번 실행은 여기서 멈춘다 (바뀐 줄을 센다, CLAUDE.md 코드 규칙)
  if (marked === 0) throw new Error(`${table} 지운 표시가 한 줄도 남지 않았어요`);
  return { purged: marked, more: rows.length === BATCH };
}

/**
 * **숙제 · 비대면 인증 파일 30일 삭제** (2026-12-09 Alan "저장하는거는 한달이 지나면 삭제해버리자").
 * Vercel Cron 이 매일 03:30 KST 에 부른다 (`vercel.ts`). 숙제 사진 · 숙제 음성 · 인증 사진을 올린 지 30일이 지나면 **파일만** 지우고
 * 줄에 `purged_at` 을 적는다 — 제출 · 점검 · 인증 기록과 개수는 그대로다 (`student-file-retention.ts`).
 *
 * **pg_cron 이 아니라 여기서 하는 까닭**: 수강증 삭제(`purge-receipts`)와 같다 — 저장소 행만 지우면 실제 파일이 남는다.
 */
export async function GET(req: NextRequest) {
  if (!authorizedCron(req)) return NextResponse.json({ ok: false }, { status: 401 });

  const admin = createAdminClient();
  const cutoff = studentFilePurgeCutoff();
  // 같은 새벽에 90일 지난 수업 도우미 대화도 지운다 (2026-12-11 — 적을 때만 지우면 챗봇이 쉬는 동안 남았다). 실패해도 파일 삭제는 한다
  const chatLogsPruned = await pruneChatLogs(admin);
  const started = Date.now();
  const purged: Record<string, number> = {};
  let more = false;

  try {
    for (const target of TARGETS) {
      purged[target.table] = 0;
      for (;;) {
        if (Date.now() - started > BUDGET_MS) {
          more = true;
          break;
        }
        const r = await purgeBatch(admin, target, cutoff);
        purged[target.table] += r.purged;
        if (!r.more) break;
      }
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[purge-student-files] ${message}`);
    return NextResponse.json({ ok: false, purged, chatLogsPruned, error: message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, purged, more, days: STUDENT_FILE_RETENTION_DAYS, chatLogsPruned });
}
