import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayKST, formatDate, formatTimeRange, formatWon, cn, TRACK_LABEL } from "@/lib/utils";
import { PageHeader } from "@/components/ui/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { StatusBadge } from "@/components/admin/StatusBadge";
import type { PickerSection } from "@/components/admin/SectionPicker";
import { sectionSummary, termLabel } from "../../_lib/queries";
import { DecisionForms, type Candidate, type OrderInfo } from "./DecisionForms";
import { isStaff, requireCrew } from "@/lib/auth";
import { RETENTION_LABEL } from "@/lib/receipt-retention";
import { blockerLines } from "@/lib/auto-approve";
import { heldMonth as heldMonthOf } from "@/lib/verify-decision";
import { preselectForApproval, receiptMonthOf } from "@/lib/final-assignment";
import { getProfileNames, getStaffPhones } from "../../_lib/profile-names";
import { missingClassOf } from "@/lib/missing-class";
import { KIND_CHOICE_LABEL, kindOfSections } from "@/lib/enroll-options";

export const metadata: Metadata = { title: "등업 검토", robots: { index: false } };

const DONE_MSG: Record<string, string> = {
  approved: "승인 처리되었습니다. 체크한 반이 그 달의 최종 배정으로 저장됐어요.",
  rejected: "반려 처리되었습니다.",
  updated: "배정이 수정되었습니다.",
};

export default async function VerificationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  // 조교도 쓴다 — 수강증을 보고 승인 · 반려 · 배정 수정 (2026-10-03 Alan "수동등업 수락을 확인 후 할 수 있다").
  // 레이아웃이 조교를 통과시키므로 화면마다 막는다 — 그 밖의 등급은 여기서 튕긴다
  const { profile: me } = await requireCrew();
  // 학생 전화번호는 강사 · 관리자에게만 (2026-10-03 Alan "등업화면은 전화번호 안보이게 해줘" — 조교에게서 학생명단을 뺀 까닭이 개인정보다).
  // 조교 화면에서는 번호를 아예 읽지 않는다 — 조교는 DB 에서도 profiles 를 못 읽는다(같은 날 "응 이것도 막아줘", 20261003110000).
  // 같은 학생의 계정 둘을 가리는 대조(ownTwin)는 DB 함수(verification_twins)가 안에서 하고 번호는 돌려주지 않는다
  const showPhone = isStaff(me.role);
  const { id: idParam } = await params;
  const { done } = await searchParams;
  const id = Number(idParam);
  if (!Number.isInteger(id)) notFound();

  const supabase = await createClient();
  const today = todayKST();

  // 판정 기록(candidates · ocr_raw · file_hash · confidence)은 2026-10-09 부터 학생이 못 읽는 칸이라(마이그레이션 20261009110000) **서비스 롤로** 읽는다 —
  // 위의 requireCrew 가 먼저다. 그 밖의 표(반 · 등록 · 이름)는 그대로 로그인한 사람의 세션이다
  const admin = createAdminClient();
  const { data: v } = await admin.from("enrollment_verifications").select("*").eq("id", id).maybeSingle();
  if (!v) notFound();

  const [{ data: signed }, { data: sections }, { data: order }, { data: myEnrollments }, names, phones, { data: twinRows }, { data: courseRows }, { data: otherPending }] = await Promise.all([
    // 보관 기간이 지나 지운 파일은 서명 URL 을 만들 이유가 없다 (2026-09-20)
    v.file_deleted_at
      ? Promise.resolve({ data: null as { signedUrl: string } | null })
      : supabase.storage.from("receipts").createSignedUrl(v.file_path, 600),
    supabase
      .from("class_sections")
      .select("id, term_id, track, start_time, end_time, time_block, subject, tuition, live_tuition, enrollment_opens_at, closes_at, term:terms(year, month), course:courses(id, name, program, target_score, course_type)")
      .eq("status", "open")
      .gte("closes_at", today)
      .order("enrollment_opens_at")
      .order("time_block"),
    supabase
      .from("enrollment_orders")
      .select("id, status, activates_on, access_until, enrollments(id, mode, status, section_id, section:class_sections!enrollments_section_id_fkey(track, start_time, time_block, term:terms(year, month), course:courses(name, program, target_score)))")
      .eq("verification_id", id)
      .maybeSingle(),
    // 이 학생의 지금 배정 — 승인은 체크한 반이 그 달의 최종 배정이 되므로(2026-09-23) 같은 달 배정을 미리 체크해 두고 보여 준다
    supabase
      .from("enrollments")
      .select(
        "id, mode, section:class_sections!enrollments_section_id_fkey(id, term_id, track, start_time, end_time, time_block, enrollment_opens_at, closes_at, term:terms(year, month), course:courses(name, program, target_score)), order:enrollment_orders!enrollments_order_id_fkey(verification_id)",
      )
      .eq("student_id", v.user_id),
    // 학생 이름 · 등급 — 이름 · 등급만 주는 함수로 (`profile-names.ts`)
    getProfileNames(supabase, [v.user_id]),
    showPhone ? getStaffPhones(supabase, [v.user_id]) : Promise.resolve(new Map<string, string>()),
    // 같은 파일 · 같은 초 캡처를 올린 다른 계정과, 그 계정이 이름 · 전화번호가 같은 사람인지 (업로드 때 남긴 신호가 있을 때만 찾는다)
    supabase.rpc("verification_twins", { p_id: id }),
    // 강좌 이름 — 수강증의 반이 아직 안 열렸을 때 그 반을 이름으로 적는다 (열린 반 목록에는 없으니까, 2026-10-06 `missingClassOf`)
    supabase.from("courses").select("name, program, target_score").eq("is_active", true),
    // 같은 학생의 다른 확인 중 수강증 — 단과를 둘 산 학생은 수강증이 두 장이고 하나씩 승인한다 (2026-10-06 RC단과 두 장)
    admin.from("enrollment_verifications").select("id, candidates").eq("user_id", v.user_id).is("result", null).neq("id", id).order("id"),
  ]);
  const student = names.get(v.user_id);
  const phone = phones.get(v.user_id);

  const candidates: Candidate[] = (sections ?? []).map((s) => ({
    id: s.id,
    label: [
      termLabel(s.term),
      s.course?.name ?? "강좌",
      TRACK_LABEL[s.track] ?? s.track,
      formatTimeRange(s.start_time, s.end_time),
      s.time_block,
      // 수강료는 선택이라 비어 있을 수 있다 (2026-09-16 Alan). 둘 다 없으면 이 칸은 아예 뺀다
      s.tuition != null || s.live_tuition != null
        ? [s.tuition != null ? `현장 ${formatWon(s.tuition)}` : null, s.live_tuition != null ? `불라방 ${formatWon(s.live_tuition)}` : null]
            .filter(Boolean)
            .join(" / ")
        : null,
    ]
      .filter(Boolean)
      .join(" · "),
  }));
  // 승인 화면의 반 고르기 — 강좌 · 시간대별 월수금 / 화목금 / 주5일
  const pickerSections: PickerSection[] = (sections ?? []).map((s) => ({ id: s.id, track: s.track, time_block: s.time_block, course: s.course, term: s.term }));

  const orderInfo: OrderInfo | null = order
    ? {
        id: order.id,
        status: order.status,
        activates_on: order.activates_on,
        access_until: order.access_until,
        enrollments: (order.enrollments ?? []).map((e) => ({
          id: e.id,
          section_id: e.section_id,
          mode: e.mode,
          status: e.status,
          label: sectionSummary(e.section, null),
        })),
      }
    : null;

  // 수동 등업신청 — 학생이 직접 고른 반 (2026-09-17). 신청 기록일 뿐 확정이 아니다
  const requestedManual = (v.requested_section_ids ?? []).filter((n): n is number => typeof n === "number");
  // OCR 이 반을 찾았는데 자동 승인 조건(이름 일치 등)에 못 미친 건 — 찾은 반을 미리 골라 둔다 (2026-09-18)
  const matchLog = v.candidates as {
    /** 반 대조 결과 — 못 맞췄으면 까닭 문장(reason)이 있다 (`MatchResult`) */
    result?: { kind?: string; sectionIds?: number[]; reason?: string } | null;
    flags?: {
      duplicateImage?: boolean;
      staleCapture?: boolean;
      sameCapture?: boolean;
      alreadyEnrolled?: number[];
      decidedBefore?: "approved" | "rejected" | null;
    };
    correctionOf?: number;
    /** 다음 달 수강증을 받아 뒀다 — 그 달 반이 열리면 다시 맞춘다 (2026-09-22). 다시 맞춘 뒤에는 heldFor */
    hold?: number;
    heldFor?: number;
    /** 올릴 때 열린 반 목록을 읽지 못했다 — 반 대조 · 받아 두기를 하지 않고 검토로 넘겼다 (2026-10-29) */
    sectionsUnread?: boolean;
    /** 긴급 스위치가 꺼져 있을 때(또는 읽지 못했을 때) 올라왔다. 켜져 있었다면 거절했을 사유는 wouldReject */
    autoOff?: "off" | "unreadable";
    wouldReject?: { code?: string; reason?: string };
    /** 자동 승인을 막은 까닭 (`autoApproveBlockers`, 2026-09-22) */
    blockers?: string[];
    /** 반을 바꾼 수강증인지 본 기록 (2026-10-06 — `class-change.ts`). replace = 이전 등록을 빼고 바꿔 넣었다 · review = 강사에게 넘겼다 */
    classChange?: { kind?: string; reason?: string; receipts?: number[]; removed?: number[]; kept?: number[] };
  } | null;
  // 자동 승인 뒤 학생이 "반이 달라요" 로 낸 정정 요청 — 새로 승인하면 등록이 두 건 생기니 기존 승인의 배정 수정으로 보낸다 (2026-09-18)
  const correctionOf = typeof matchLog?.correctionOf === "number" ? matchLog.correctionOf : null;
  // 같은 파일 · 같은 초 캡처를 올린 다른 계정이 **이름 · 전화번호가 같은** 계정이면 돌려쓰기가 아니라 한 학생의 계정 둘이다
  // (2026-10-02 운영 점검 — 10월 수강증 두 건이 이렇게 막혀 있었다). 그때는 위조 경고 대신 계정 합치기를 안내한다
  // 대조는 DB 함수가 한다(위 verification_twins) — 화면이 번호를 읽어 견주면 조교 화면에도 번호가 지나간다 (2026-10-03)
  const twins = twinRows ?? [];
  const ownTwin = twins.length > 0 && twins.every((t) => t.same_person);
  // 위조·돌려쓰기 의심 — 자동 승인이 막힌 이유. 스태프가 수강증을 더 자세히 본다 (2026-09-18)
  const suspicious = [
    ownTwin
      ? `이름 · 전화번호가 같은 다른 계정이 같은 수강증을 올렸어요 — 한 학생이 계정을 둘 만든 것으로 보여요 (돌려쓰기가 아니에요). ${isStaff(me.role) ? "학생 관리의 「계정 합치기」로 두 계정을 합친 뒤 승인해 주세요." : "강사 · 관리자에게 계정 합치기를 부탁한 뒤 승인해 주세요."}`
      : null,
    !ownTwin && matchLog?.flags?.duplicateImage
      ? `다른 계정이 같은 이미지 파일을 올렸어요 — 수강증을 돌려 쓰는 것일 수 있어요. ${showPhone ? "두 계정의 이름·전화번호를 확인해 주세요." : "강사 · 관리자에게 두 계정 확인을 부탁해 주세요."}`
      : null,
    matchLog?.flags?.staleCapture ? "수강증 캡처 시각이 45일 넘게 오래됐어요 — 지난 수강증을 다시 올린 것일 수 있어요. 이번 달 등록이 맞는지 확인해 주세요." : null,
    // 같은 초 = 같은 캡처다. 글자를 고쳐도 남으므로 "친구 수강증에 내 이름만 얹은" 경우가 여기 걸린다 (2026-09-19)
    !ownTwin && matchLog?.flags?.sameCapture
      ? `다른 계정에 같은 초에 캡처된 수강증이 있어요 — 한쪽이 상대의 그림을 받아 쓴 것일 수 있어요 (글자를 고쳐도 캡처 시각은 남아요). ${showPhone ? "두 계정을 확인해 주세요." : "강사 · 관리자에게 두 계정 확인을 부탁해 주세요."}`
      : null,
    // 화면 색(팔레트) 경고는 2026-10-06 에 뺐다 (Alan — "화면색상으로 위조를 잡아내는거는 안해도 괜찮을 것 같아"). 옛 기록에 남은 값도 적지 않는다
  ].filter((s): s is string => !!s);
  const suggested = matchLog?.result?.kind === "match" ? (matchLog.result.sectionIds ?? []).filter((n) => typeof n === "number") : [];
  const requested = requestedManual.length > 0 ? requestedManual : suggested;
  const requestedLabels = requested.map((id) => candidates.find((c) => c.id === id)?.label ?? `반 #${id}`);
  // 학생이 고른 종합 · 단과 (2026-10-06 — 수동 등업신청에서 단과를 고를 수 있게 됐다). **단과만 적는다** — 학생명단 이름표와 같은 규칙 (종합이 대부분이다)
  const requestedKind = requestedManual.length ? kindOfSections(sections ?? [], (sections ?? []).filter((s) => requestedManual.includes(s.id))) : null;
  const requestedSingle = requestedKind === "rc" || requestedKind === "lc" ? KIND_CHOICE_LABEL[requestedKind] : null;
  // 승인 칸에 **실제로 미리 골라 둔다** (2026-09-22 — 예전에는 "미리 골라 뒀습니다" 라고 적어 놓고 값을 넘기지 않아 늘 빈 칸이었다).
  // 지금 열려 있어 목록에 보이는 반만 — 안 보이는 반이 숨은 칸으로 함께 승인되면 안 된다.
  // **같은 달 기존 배정도 함께 체크한다** (2026-09-23) — 승인은 체크한 반이 그 달의 최종 배정이라, 안 체크해 두면 그대로 눌렀을 때 빠진다
  const mine = (myEnrollments ?? []).flatMap((e) =>
    e.section
      ? [
          {
            section_id: e.section.id,
            term_id: e.section.term_id,
            opens_at: e.section.enrollment_opens_at,
            closes_at: e.section.closes_at,
            label: sectionSummary(e.section, e.mode),
            // 이 반을 준 수강증 (스태프 배정이면 null) — 단과를 둘 산 학생의 첫째 수강증 반은 둘째를 승인해도 그 등록에 그대로 남는다 (2026-10-06)
            receipt: e.order?.verification_id ?? null,
          },
        ]
      : [],
  );
  const preselected = preselectForApproval({
    suggested: requested,
    existing: mine,
    selectable: (sections ?? []).map((s) => ({ id: s.id, term_id: s.term_id, month: s.term?.month ?? null })),
    today,
    // 수강증의 달을 알면 그 달 반만 체크한다 — 1월 수강증에 지금 듣는 12월 반이 체크돼 있지 않게 (2026-12-08)
    receiptMonth: receiptMonthOf(v.parsed, v.candidates),
  });
  const currentLabels = mine.filter((e) => e.closes_at >= today).map((e) => e.label);
  // 이미 그 달 반에 배정돼 있다 — 새로 승인하면 등록이 두 건 생긴다 (2026-09-22). 정정 요청은 아래 안내가 따로 있다
  const alreadyEnrolled = correctionOf ? [] : (matchLog?.flags?.alreadyEnrolled ?? []).filter((n) => typeof n === "number");
  // 같은 학생의 다른 확인 중 수강증 — 받아 둔 다음 달 수강증(반 개설 대기)은 빼고
  const waiting = (otherPending ?? []).filter((o) => (o.candidates as { hold?: unknown } | null)?.hold == null);
  // 이미 있는 반 중 다른 수강증으로 승인된 반 — 단과 두 장처럼 반을 **더하는** 수강증일 수 있다 (2026-10-06 Alan — 한 학생이 RC단과를 두 개 등록했다)
  const otherReceipts = [...new Set(mine.filter((e) => alreadyEnrolled.includes(e.section_id) && e.receipt != null && e.receipt !== v.id).map((e) => e.receipt as number))];
  // 같은 캡처를 전에 사람이 판정했다 (2026-09-22, firsttoeic 사고 5). 승인됐던 캡처인데 지금 배정이 없으면 환불·회수일 수 있다
  const decidedBefore = matchLog?.flags?.decidedBefore;
  const humanNotes = [
    decidedBefore === "approved" && !correctionOf && alreadyEnrolled.length === 0 && v.result === null
      ? "이 학생이 같은 수강증(같은 캡처)으로 전에 승인된 적이 있는데 지금은 이 달 반에 배정이 없어요 — 환불·회수로 배정을 풀었다면 승인하지 마세요."
      : null,
    decidedBefore === "rejected" && v.result === null ? "강사가 전에 반려한 수강증(같은 캡처)을 다시 올렸어요 — 지난 반려 사유를 확인해 주세요." : null,
  ].filter((s): s is string => !!s);

  // 기계가 왜 판정하지 않았나 — 스위치 · 받아 둔 다음 달 수강증 · 자동 승인을 막은 까닭 (2026-09-22). 위조 신호와 달리 경고가 아니라 안내다
  const heldMonthNow = heldMonthOf(matchLog?.hold);
  // 반을 못 맞췄으면 그 까닭 문장을 적는다 — "딱 맞는 반을 못 찾음" 만으로는 반이 없어서인지 둘이라 못 고른 것인지 모른다 (2026-10-02 운영 #17)
  const blockerLabels = blockerLines(matchLog?.blockers ?? [], typeof matchLog?.result?.reason === "string" ? matchLog.result.reason : null);
  // 반을 바꾼 수강증 (2026-10-06 Alan "마지막에 올린 수강증을 기반으로 등업처리") — 무엇을 뺐는지 · 왜 강사에게 넘겼는지
  const change = matchLog?.classChange;
  const removedLabels = (change?.removed ?? []).map((id) => candidates.find((c) => c.id === id)?.label ?? `반 #${id}`);
  const fromReceipts = (change?.receipts ?? []).filter((n) => typeof n === "number" && n !== v.id);
  const changeNote =
    change?.kind === "replace"
      ? v.result === "approved"
        ? `반을 바꾼 수강증으로 보고 자동 등업했어요 — 이 달 이전 등록${fromReceipts.length > 0 ? `(수강증 ${fromReceipts.map((r) => `#${r}`).join(", ")})` : ""}${
            removedLabels.length > 0 ? `의 ${removedLabels.join(" / ")} 을 빼고` : "을"
          } 이 수강증의 반으로 바꿨어요. 두 반을 함께 듣는 학생이면 학생 관리에서 이전 반을 다시 배정해 주세요.`
        : v.result === null
          ? "반을 바꾼 수강증으로 보고 바꿔 넣으려 했지만 승인 단계에서 막혔어요 — 지금 배정을 보고 직접 처리해 주세요."
          : null
      : change?.kind === "add" && v.result === "approved"
        ? // 시간이 겹치지 않는 다른 반의 수강증 — 더했다 (2027-01-01). 반을 옮긴 학생이었다면 옛 반이 남으니 강사가 알 수 있게 적는다
          `그 달 다른 반${(() => {
            const kept = (change.kept ?? []).map((id) => candidates.find((c) => c.id === id)?.label ?? `반 #${id}`);
            return kept.length > 0 ? `(${kept.join(" / ")})` : "";
          })()}이 이미 있는 학생이에요 — 시간이 겹치지 않아 이 수강증의 반을 더해 자동 등업했어요. 반을 옮긴 학생이면 학생 관리에서 이전 반을 해제해 주세요.`
        : change?.kind === "review" && change.reason && v.result === null
          ? `반을 바꾼 수강증인지 기계가 가리지 못했어요 — ${change.reason}.`
          : null;
  const systemNotes = [
    changeNote,
    matchLog?.sectionsUnread && v.result === null
      ? "올릴 때 열린 반 목록을 읽지 못해 기계가 반을 찾지 않았어요 — 수강증을 보고 반을 골라 승인해 주세요."
      : null,
    matchLog?.autoOff
      ? `자동 판정이 ${matchLog.autoOff === "off" ? "멈춰" : "읽히지 않아 멈춰"} 있어 기계가 승인도 거절도 하지 않았어요.${
          matchLog.wouldReject?.reason ? ` 켜져 있었다면 이 사유로 자동 거절했을 거예요: “${matchLog.wouldReject.reason}”` : ""
        }`
      : null,
    // 왜 자동 등업이 안 됐나 — 받아 둔 동안은 반이 없어 늘 "반 없음" 이라 적지 않는다
    v.result === null && heldMonthOf(matchLog?.hold) == null && blockerLabels.length > 0 ? `자동 등업하지 않은 까닭: ${blockerLabels.join(" · ")}` : null,
    heldMonthNow != null && v.result === null
      ? `${heldMonthNow}월 수강증이라 받아 뒀어요 — 강사님이 ${heldMonthNow}월 반을 열면 저절로 다시 맞춰 예비등록생으로 배정해요. 지금은 승인할 ${heldMonthNow}월 반이 없어요.`
      : null,
    typeof matchLog?.heldFor === "number" && heldMonthNow == null && v.result === null
      ? `${matchLog.heldFor}월 반이 열려 다시 맞춰 봤지만 자동으로 배정하지 못했어요 — 아래 까닭을 보고 직접 처리해 주세요.`
      : null,
  ].filter((s): s is string => !!s);

  const isImage = /\.(png|jpe?g|webp|gif)$/i.test(v.file_path);
  const parsed = v.parsed as Record<string, unknown> | null;
  // 수강증에 적힌 반이 아직 열리지 않아 아래 반 고르기에 없다 (2026-10-06 Alan "850 2주 수강증 올라왔어. 근데 수동등업에서 선택란이 없어" —
  // 10월 2주완성 반을 안 열어서였다). 반 고르기 위에 그 반을 적고 강사 · 관리자에게는 그 달 새 반 개설로 가는 길을 준다.
  // 받아 둔 다음 달 수강증은 반이 열리면 저절로 다시 맞추므로(위 안내) 적지 않는다
  const missingClass = v.result !== "approved" && heldMonthNow == null ? missingClassOf(parsed, sections ?? [], courseRows ?? [], today) : null;
  const missing = missingClass
    ? { label: missingClass.label, href: isStaff(me.role) ? `/admin/sections/new${missingClass.term ? `?term=${missingClass.term}` : ""}` : null }
    : null;
  // OCR 이 실패했으면 사유가 ocr_raw.error 에 있다 (2026-09-18 — 조용히 비어 있으면 원인을 알 수 없다)
  const ocrErrorRaw = (v.ocr_raw as { error?: unknown } | null)?.error;
  const ocrError = typeof ocrErrorRaw === "string" ? ocrErrorRaw : null;
  // 강의실 줄을 못 읽어 기본값(현장)으로 둔 것은 판독이 아니다 (2026-09-22 `modeEvidence`) — 스태프가 수강증에서 고르게 비워 둔다.
  // 그 칸이 없는 예전 기록은 그대로 읽는다
  const modeEvidence = parsed && "modeEvidence" in parsed ? parsed.modeEvidence : undefined;
  const ocrMode = modeEvidence === null ? null : parsed?.mode === "live" || parsed?.mode === "onsite" ? parsed.mode : null;
  const MODE_EVIDENCE_LABEL: Record<string, string> = { online: "강의실 온라인 강의", room: "강의실 호실", tba: "강의실 별도공지", live: "라이브방송" };
  // 스태프가 한눈에 보는 줄 — 자세한 값은 아래 JSON 에 그대로 있다
  const ocrFacts: [string, string][] = parsed
    ? [
        [
          "수강 방식",
          modeEvidence === null
            ? "강의실 줄을 못 읽음 — 수강증에서 확인"
            : `${ocrMode === "live" ? "불라방" : ocrMode === "onsite" ? "현장" : "-"}${typeof modeEvidence === "string" && MODE_EVIDENCE_LABEL[modeEvidence] ? ` (${MODE_EVIDENCE_LABEL[modeEvidence]})` : ""}`,
        ],
        // 반 대조가 쓴 수강월 — 배지 `NN월 과정` → 수강요일 줄의 개강일. 캡처한 날은 수강월이 아니다 (2026-09-22)
        [
          "수강월",
          typeof parsed.courseMonth === "number"
            ? `${parsed.courseMonth}월 (배지)`
            : typeof parsed.startMonth === "number"
              ? `${parsed.startMonth}월 (개강일)`
              : "-",
        ],
        ["레벨 · 과정", [parsed.level ?? "-", parsed.program === "sparta" ? "프리미어(스파르타)" : parsed.program === "combo" ? "합반 속성반(650+750)" : parsed.program === "twoweek" ? "2주완성" : "점수보장반"].join(" · ")],
        // 수강요일 줄의 기간 숫자 `[4주-` · `[2주-` — 한 달 과정과 2주완성이 이 숫자로 갈린다 (2026-10-05). 그 전 기록에는 칸이 없다
        ["수강 기간", typeof parsed.weeks === "number" ? `${parsed.weeks}주` : "weeks" in parsed ? "숫자를 못 읽음" : "-"],
        ["주 · 트랙", [parsed.weekly ? `주${parsed.weekly}일` : "-", (parsed.tracks as string[] | undefined)?.map((t) => (t === "mwf" ? "월수금" : "화목금")).join("+") || "-"].join(" · ")],
        ["수강 시간", (parsed.time as { timeBlock?: string } | null)?.timeBlock ?? "-"],
        ["이름 일치", parsed.nameMatches === true ? "일치" : parsed.nameMatches === false ? "다름 — 확인 필요" : "확인 못 함"],
        ["캡처 시각", typeof parsed.capturedAt === "string" ? parsed.capturedAt.replace("T", " ") : typeof parsed.capturedOn === "string" ? parsed.capturedOn : "-"],
      ]
    : [];

  return (
    <>
      <PageHeader icon="verify" title={`등업 검토 #${v.id}`} description={`${student?.name ?? "이름 없음"} · ${formatDate(v.created_at, { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })} 신청`}>
        <Link href="/admin/verifications" className="btn-secondary !py-2">목록으로</Link>
      </PageHeader>

      {done && DONE_MSG[done] && <Alert kind="success" className="mb-6">{DONE_MSG[done]}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        {/* 수강증 & 로그 */}
        <div className="space-y-6">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-black text-ink">수강증 원본</h2>
              <StatusBadge status={v.result ?? "pending"} />
            </div>
            {signed?.signedUrl ? (
              isImage ? (
                // 서명 URL 은 10분 유효. 외부 호스트라 next/image 대신 img 사용
                // eslint-disable-next-line @next/next/no-img-element
                <img src={signed.signedUrl} alt="업로드된 수강증" className="max-h-[70vh] w-full rounded-xl border border-line object-contain" />
              ) : (
                <a href={signed.signedUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary">PDF 열기</a>
              )
            ) : v.file_deleted_at ? (
              <p className="text-sm text-slate">
                보관 기간({RETENTION_LABEL})이 지나 <b className="text-ink">원본을 삭제했습니다</b>. 아래 OCR 기록과 판정 결과는 그대로 남아 있습니다.
              </p>
            ) : (
              <p className="text-sm text-slate">파일을 불러올 수 없습니다. (삭제되었거나 경로 오류)</p>
            )}
            {v.source === "manual" && (
              <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3">
                <p className="text-sm font-black text-brand-700">
                  학생이 직접 고른 반 (수동 등업신청)
                  {requestedSingle && <span className="ml-1.5 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[11px] text-white">{requestedSingle}</span>}
                </p>
                {requestedLabels.length === 0 ? (
                  <p className="mt-1 text-sm text-slate">고른 반을 찾을 수 없습니다 (반이 지워졌을 수 있어요).</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-sm text-ink">
                    {requestedLabels.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                )}
                <p className="mt-2 text-xs text-mist">
                  {preselected.length === requested.length
                    ? "아래 승인 칸에 미리 골라 뒀습니다."
                    : "고른 반 중 지금 열려 있지 않은 반은 미리 고르지 못했어요 — 아래에서 다시 골라 주세요."}{" "}
                  <b>수강증과 맞는지 확인한 뒤</b> 승인해 주세요.
                </p>
              </div>
            )}

            <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate">가입 실명</dt><dd className="font-bold">{student?.name ?? "-"}</dd>
              {showPhone && (<><dt className="text-slate">연락처</dt><dd>{phone ?? "-"}</dd></>)}
              <dt className="text-slate">현재 등급</dt><dd><StatusBadge status={student?.role} /></dd>
              <dt className="text-slate">신뢰도</dt><dd>{v.confidence != null ? `${Math.round(Number(v.confidence))}점` : "-"}</dd>
              {v.reject_reason && (<><dt className="text-slate">반려 사유</dt><dd className="text-red-700">{v.reject_reason}</dd></>)}
            </dl>
          </section>

          <section className="card p-5">
            {alreadyEnrolled.length > 0 && v.result === null && (
              <Alert kind="warning" className="mb-3">
                이 학생은 이 달 반에 <b>이미 배정</b>돼 있어요 ({alreadyEnrolled.map((id) => candidates.find((c) => c.id === id)?.label ?? `반 #${id}`).join(" / ")}
                {otherReceipts.length > 0 && (
                  <>
                    {" "}— 승인된 수강증{" "}
                    {otherReceipts.map((r, i) => (
                      <span key={r}>
                        {i > 0 && ", "}
                        <Link href={`/admin/verifications/${r}`} className="font-bold underline">#{r}</Link>
                      </span>
                    ))}
                  </>
                )}
                ). 그래서 자동 등업하지 않았습니다. 아래에서 승인하면 <b>체크한 반이 이 달의 최종 배정</b>이 돼요 — 지금 배정은 미리 체크해 두었어요.
                {otherReceipts.length > 0 ? (
                  <>
                    {" "}<b>단과를 두 개 산 것처럼 반을 더하는 수강증이면 그대로 승인</b>하세요 — 두 반이 모두 남고, 먼저 승인된 반은 그 수강증의 등록 · 수강 방식 그대로예요.
                    반을 바꾼 것이면 옛 반의 체크를 풀고 승인하세요.
                  </>
                ) : (
                  <> 반을 바꾸는 것이면 옛 반의 체크를 풀고 새 반을 고르세요.</>
                )}
              </Alert>
            )}
            {v.result === null && waiting.length > 0 && (
              <Alert kind="info" className="mb-3">
                이 학생이 올린 수강증이 하나 더 확인을 기다리고 있어요 (
                {waiting.map((o, i) => (
                  <span key={o.id}>
                    {i > 0 && ", "}
                    <Link href={`/admin/verifications/${o.id}`} className="font-bold underline">#{o.id}</Link>
                  </span>
                ))}
                ). 단과를 두 개 산 학생처럼 강좌마다 수강증이 따로 있으면 <b>하나씩 승인</b>해 주세요 — 하나를 승인해도 다른 강좌의 수강증은 닫히지 않아요.
              </Alert>
            )}
            {correctionOf && (
              <Alert kind="warning" className="mb-3">
                이 학생은 이 달 반에 <b>이미 자동 배정</b>돼 있고, 「반이 달라요」로 정정을 요청했어요. 아래에서 맞는 반을 체크하고 승인하면
                <b> 그 반이 이 달의 최종 배정</b>이 돼요 — 기존 자동 배정도 미리 체크해 두었으니 틀린 반은 체크를 풀어 주세요.
                (<Link href={`/admin/verifications/${correctionOf}`} className="font-bold underline">기존 승인 #{correctionOf}</Link>의 배정 수정에서 고쳐도 돼요.)
              </Alert>
            )}
            <h2 className="mb-3 font-black text-ink">OCR 판독 결과</h2>
            {systemNotes.map((s) => (
              <Alert key={s} kind="info" className="mb-3">{s}</Alert>
            ))}
            {[...humanNotes, ...suspicious].map((s) => (
              <Alert key={s} kind="warning" className="mb-3">{s}</Alert>
            ))}
            {ownTwin && isStaff(me.role) && (
              <p className="-mt-1 mb-3 text-sm">
                <Link href={`/admin/students/${v.user_id}`} className="font-black text-brand-600 hover:underline">이 학생 관리 · 계정 합치기 →</Link>
              </p>
            )}
            {parsed ? (
              <>
                <dl className="mb-3 grid grid-cols-2 gap-2 text-sm">
                  {ocrFacts.map(([k, val]) => (
                    <div key={k} className="contents">
                      <dt className="text-slate">{k}</dt>
                      <dd className={cn("font-bold text-ink", k === "이름 일치" && parsed.nameMatches === false && "text-red-700")}>{val}</dd>
                    </div>
                  ))}
                </dl>
                <details>
                  <summary className="cursor-pointer text-xs font-bold text-slate">읽은 값 전체</summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-surface p-3 text-xs leading-relaxed text-ink-soft">{JSON.stringify(parsed, null, 2)}</pre>
                </details>
              </>
            ) : (
              <p className="text-sm text-slate">
                수강증에서 글자를 읽지 못했습니다 (이미지가 아니거나 OCR 실패). 수강증을 보고 수동으로 승인해 주세요.
                {ocrError && (
                  <>
                    {" "}
                    실패 사유: <code className="rounded bg-surface px-1 text-xs">{ocrError}</code>
                  </>
                )}
              </p>
            )}
            {/* 반 대조 기록(JSON 원문)은 2026-10-02 Alan 요청으로 뺐다 — 코드가 그대로 보여 스태프에게 쓸모가 없었다.
                "왜 자동 등업이 안 됐나" 는 위의 줄들과 판정 카드가 말해 준다. 기록 자체는 candidates 에 그대로 있다 */}
          </section>
        </div>

        {/* 판정 */}
        <div className="space-y-6">
          {orderInfo && (
            <section className="card p-5">
              <h2 className="mb-3 font-black text-ink">생성된 등록</h2>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-slate">상태</dt><dd><StatusBadge status={orderInfo.status} /></dd>
                <dt className="text-slate">개강일</dt><dd>{formatDate(orderInfo.activates_on, { year: "numeric", month: "long", day: "numeric" })}</dd>
                <dt className="text-slate">시청 만료일</dt><dd>{formatDate(orderInfo.access_until, { year: "numeric", month: "long", day: "numeric" })}</dd>
              </dl>
            </section>
          )}
          <DecisionForms
            verificationId={v.id}
            result={v.result}
            candidates={candidates}
            pickerSections={pickerSections}
            order={orderInfo}
            requested={preselected}
            current={currentLabels}
            ocrMode={ocrMode}
            missing={missing}
          />
        </div>
      </div>
    </>
  );
}
