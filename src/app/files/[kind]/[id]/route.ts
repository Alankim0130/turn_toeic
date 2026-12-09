import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { FILE_MESSAGE_HEADER } from "@/lib/file-download";
import { isShrunkPhotoPath, shrunkPathForWidth } from "@/lib/photo-paths";
import { isPastRetention, PURGED_NOTE } from "@/lib/student-file-retention";
import { isAudioType, isImageType } from "@/lib/upload";
import { COVER_REDIRECT_MAX_AGE, stableCoverUrl } from "@/lib/stable-signed-url";

/**
 * 비공개 파일 열기: /files/material/12 · /files/homework/34 · /files/audio/56 · /files/textbook/78 · /files/item/9 · /files/class/3 · /files/notice/5 · /files/board/7 · /files/lecture/8 · /files/teacher/9
 *  - item = 비대면 자료 회차 자료실(study_material_items, 스태프만 — 학생은 그 달에 적용된 material 로 받는다)
 *  - class = 수업자료실 파일(class_material_files, 2026-10-06 — 자료 하나에 파일 여러 개라 **id 는 파일 id** 다).
 *    파일 행은 부모 자료(class_materials)가 보이는 사람에게만 보여서, 남의 칸 · 아직 안 열린 회차의 id 는 404 다.
 *    2026-10-05 에 올린 파일은 자료와 같은 id 로 옮겼다 — 그날 받은 링크가 그대로 같은 파일이다 (마이그레이션 20261006100000)
 *  - checkin = 비대면 스터디 인증 사진(study_checkin_files, 2026-10-08 비대면스터디 인증 게시판). 본인 · 강사 · 관리자 · 조교만 보인다
 *  - notice = 수업자료실 공지의 첨부 파일(class_notice_files, 2026-10-13 — "공지사항에서도 파일올리기"). 저장소는 class-materials 의 notices/ 폴더.
 *    파일 행은 부모 공지(class_notices)가 보이는 사람에게만 보여서, 남의 범위 · 내린 공지의 id 는 404 다
 *  - board = 직원 게시판 글의 첨부 파일(staff_post_files, 2026-10-21). 저장소는 staff-board 의 files/ 폴더.
 *    강사 · 관리자 · 조교에게만 보인다 — 학생 · 회원 · 테스트 등급은 id 를 알아도 404 다
 *  - lecture = 특강 자료실 파일(special_lecture_material_files, 2026-10-30 — "신청한 사람들만 보이는 자료실"). 저장소는 class-materials 의 lectures/ 폴더.
 *    파일 행은 부모 자료(special_lecture_materials)가 보이는 사람 — 그 특강을 신청한 학생 · 강사 · 관리자 — 에게만 보여서, 신청하지 않은 특강의 id 는 404 다
 *  - teacher = 강사 자료 게시판 파일(teacher_folder_files, 2026-11-03). 저장소는 class-materials 의 teacher/ 폴더.
 *    파일 행은 부모 자료(teacher_folder_items)가 보이는 사람 — 그 폴더를 쓰는 달 · 과정 반의 그 회차 수업일이 된 학생 · 강사 · 관리자 — 에게만 보인다
 *  - transfer = 교재주문의 이체 화면 캡처(textbook_orders.transfer_*, 2026-11-04 — **id 는 주문 id**). 저장소는 textbook-transfers 의 {학생 id}/ 폴더.
 *    주문 행이 보이는 사람 — 본인 · 조교 · 강사 · 관리자 — 에게만 보인다. ?w=400 썸네일
 *  - 사용자 세션으로 행을 조회하므로 RLS 가 접근 권한을 정한다 (못 보면 404).
 *  - 저장소 서명 URL 도 사용자 세션으로 만들어 storage 정책을 한 번 더 통과한다.
 *    **LC 교재 표지만 예외** (2026-10-09 Alan "Lc음원듣기에서도 교재 이미지 불러오는게 시간이 쫌 걸려") — 하루 동안 모두가 같은 서명 주소를 쓴다
 *    (`stableCoverUrl`, 서비스 롤). 볼 수 있는지는 그 전에 사용자 세션으로 하는 행 조회(RLS)가 정한다. 까닭은 src/lib/stable-signed-url.ts 머리말.
 *  - ?download=1 은 원본 파일명으로 내려받기, 숙제 사진·인증 사진·교재 이미지는 ?w=400 으로 썸네일 (숙제 음성 파일은 ?w 를 무시하고 그대로 준다).
 *    **2026-12-09 부터 숙제 · 인증 사진은 브라우저에서 줄여 올린다** — 그 사진(`{uuid}-c.jpg`)은 변환 없이 썸네일 파일(`-c.t.jpg`) · 본 사진을 준다 (`photo-paths.ts`).
 *  - 숙제 · 인증 파일은 올린 지 30일이 지나면 지운다 (`student-file-retention.ts`) — 올린 시각으로 가려 그 id 는 410 과 "보관 기간 30일이 지나 지웠어요".
 *  - 로그인 확인은 접속 토큰의 서명(`getClaims`)이다 — 화면과 같다 (CLAUDE.md "화면 전환 속도" 3). 볼 수 있는지는 행 조회와 저장소 정책이 정한다.
 */
const BUCKET = {
  material: "study-materials",
  item: "study-materials",
  homework: "homework",
  audio: "lc-audio",
  textbook: "lc-textbooks",
  class: "class-materials",
  notice: "class-materials",
  checkin: "study-checkins",
  board: "staff-board",
  lecture: "class-materials",
  teacher: "class-materials",
  transfer: "textbook-transfers",
} as const;
type Kind = keyof typeof BUCKET;

/** 30일이 지나 지운 숙제 · 인증 파일 (2026-12-09) — 없는 파일과 달리 까닭을 알려 준다. 받기 버튼이 글을 띄우도록 `x-file-message` */
const purged = () =>
  new NextResponse(`${PURGED_NOTE}.`, {
    status: 410,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", [FILE_MESSAGE_HEADER]: "1" },
  });

const notFound = () =>
  new NextResponse("파일을 찾을 수 없거나 열람 권한이 없어요.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind: kindParam, id: idParam } = await params;
  const id = Number(idParam);
  if (!(kindParam in BUCKET) || !Number.isInteger(id) || id <= 0) return notFound();
  const kind = kindParam as Kind;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }

  const cols = "file_path, file_name, content_type";
  // 숙제 · 인증 파일은 30일이 지나면 지운다 (2026-12-09 Alan, `student-file-retention.ts`) — 올린 시각을 같이 읽는다.
  // 지운 표시(`purged_at`)가 아니라 시각으로 가른다: 배포 사이(칸이 아직 없을 때)에도 사진이 깨지지 않고, 화면 · 크론이 같은 날짜로 판정한다
  const purgeCols = `${cols}, created_at`;
  const { data: row } =
    kind === "material"
      ? await supabase.from("study_materials").select(cols).eq("id", id).maybeSingle()
      : kind === "item"
        ? await supabase.from("study_material_items").select(cols).eq("id", id).maybeSingle()
      : kind === "class"
        ? await supabase.from("class_material_files").select(cols).eq("id", id).maybeSingle()
      : kind === "notice"
        ? await supabase.from("class_notice_files").select(cols).eq("id", id).maybeSingle()
      : kind === "checkin"
        ? await supabase.from("study_checkin_files").select(purgeCols).eq("id", id).maybeSingle()
      : kind === "board"
        ? await supabase.from("staff_post_files").select(cols).eq("id", id).maybeSingle()
      : kind === "lecture"
        ? await supabase.from("special_lecture_material_files").select(cols).eq("id", id).maybeSingle()
      : kind === "teacher"
        ? await supabase.from("teacher_folder_files").select(cols).eq("id", id).maybeSingle()
      : kind === "transfer"
        ? await supabase.from("textbook_orders").select("file_path:transfer_path, file_name:transfer_name, content_type:transfer_type").eq("id", id).maybeSingle()
      : kind === "homework"
        ? await supabase.from("homework_files").select(purgeCols).eq("id", id).maybeSingle()
        : kind === "textbook"
          ? await supabase.from("lc_books").select("file_path:cover_path, file_name:cover_name, content_type:cover_type").eq("id", id).maybeSingle()
          : await supabase.from("lc_audio_tracks").select(cols).eq("id", id).maybeSingle();
  if (!row?.file_path || !row.file_name) return notFound();
  if ((kind === "homework" || kind === "checkin") && isPastRetention((row as { created_at?: string | null }).created_at)) return purged();

  const sp = request.nextUrl.searchParams;
  const width = Number(sp.get("w"));
  const thumb = (kind === "homework" || kind === "checkin" || kind === "textbook" || kind === "transfer") && isImageType(row.content_type) && width >= 80 && width <= 1200;

  // 브라우저에서 줄여 올린 사진(2026-12-09, `photo-paths.ts`) — 변환을 부르지 않고 썸네일 · 본 사진 파일을 그대로 준다.
  // 썸네일이 없으면(올리다 끊긴 경우 등) 본 사진으로 — 사진이 깨지지 않게
  if ((kind === "homework" || kind === "checkin") && isShrunkPhotoPath(row.file_path)) {
    const bucket = supabase.storage.from(BUCKET[kind]);
    const want = thumb ? shrunkPathForWidth(row.file_path, width) : row.file_path;
    let signed = await bucket.createSignedUrl(want, 10 * 60);
    if ((signed.error || !signed.data?.signedUrl) && want !== row.file_path) signed = await bucket.createSignedUrl(row.file_path, 10 * 60);
    if (signed.error || !signed.data?.signedUrl) return notFound();
    const shrunkUrl = sp.get("download") === "1" && !thumb ? `${signed.data.signedUrl}&download=${encodeURIComponent(row.file_name)}` : signed.data.signedUrl;
    return NextResponse.redirect(shrunkUrl, { status: 302, headers: { "Cache-Control": "private, no-store" } });
  }
  // LC 교재 표지 — 하루 동안 같은 서명 주소 · 브라우저가 12시간 기억 (stable-signed-url.ts 머리말). 위에서 로그인한 사람의 세션으로
  // 표지 행을 읽었다 = 볼 수 있다. 캐시나 서명이 실패하면 아래 예전 길(그 자리에서 서명)로 간다 — 표지가 깨지지 않게.
  // 크기는 정수만 — 480.0001 처럼 끝없이 다른 값으로 캐시 칸을 늘리지 못하게 (화면은 늘 정수를 쓴다)
  if (kind === "textbook" && thumb && Number.isInteger(width)) {
    try {
      const url = await stableCoverUrl(row.file_path, width);
      return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": `private, max-age=${COVER_REDIRECT_MAX_AGE}` } });
    } catch (e) {
      console.error("[files] 표지 주소", e);
    }
  }

  // 음원은 재생 중 구간 요청이 이어지므로 넉넉히, 나머지는 짧게 — 숙제 음성 파일(2026-10-07)도 플레이어로 듣는 음원이다
  const expiresIn = kind === "audio" || (kind === "homework" && isAudioType(row.content_type)) ? 6 * 60 * 60 : 10 * 60;

  const { data, error } = await supabase.storage.from(BUCKET[kind]).createSignedUrl(row.file_path, expiresIn, {
    transform: thumb ? { width, resize: "contain", quality: 70 } : undefined,
  });
  if (error || !data?.signedUrl) return notFound();

  // storage-js 의 download 옵션은 한글 파일명을 두 번 인코딩해서 %EC… 그대로 저장된다 → 직접 한 번만 인코딩
  const url = sp.get("download") === "1" && !thumb ? `${data.signedUrl}&download=${encodeURIComponent(row.file_name)}` : data.signedUrl;
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}
