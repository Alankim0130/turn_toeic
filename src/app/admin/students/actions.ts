"use server";

import { revalidatePath } from "next/cache";
import { canAssignRole, requireStaff, ROLE_LABEL, type UserRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assignableError, orderWindow } from "@/lib/enrollment-window";
import { promoteToStudent } from "@/lib/student-role";
import { todayKST } from "@/lib/utils";
import { hiddenFromRoster } from "@/lib/roster-accounts";
import { includedOverlapError, spartaOverlapError, type PickedSection } from "@/lib/sparta-assignment";
import { readTermIncludes } from "@/lib/term-includes";
import { closeSettledPendingReceipts } from "@/lib/pending-receipts";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { recheckAfterRename } from "@/app/my/account/recheck";

export type StudentActionState = { ok?: boolean; error?: string; message?: string };

const ROLES = Object.keys(ROLE_LABEL) as UserRole[];
const isRole = (v: string): v is UserRole => (ROLES as string[]).includes(v);

function revalidateStudent(id: string) {
  revalidatePath("/admin/students");
  revalidatePath(`/admin/students/${id}`);
  revalidatePath("/admin");
  revalidatePath("/my", "layout");
}

/**
 * 등급(profiles.role) 변경 — **강사·관리자만** (2026-09-16 Alan 요청. 2026-09-19 ~ 10-02 에는 조교도 학생 등급끼리 바꿨는데
 * 2026-10-03 Alan 이 조교에게서 학생명단 · 반 배정을 빼며 함께 빠졌다).
 *
 * 누가 바꿀 수 있나는 `canAssignRole()` 한곳이 정하고, DB 정책 "profiles: 본인·스태프 수정" 이 같은 집합을 한 번 더 본다.
 *
 * 일부러 서비스 롤을 쓰지 않고 **로그인한 사람의 세션으로** 쓴다. 그래야 RLS 가 한 번 더 막아 준다.
 */
export async function updateStudentRole(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  const { profile } = await requireStaff();
  // 테스트 중에는 RLS 가 이 관리자를 학생으로 보므로 세션 UPDATE 가 막힌다 — 먼저 끄게 안내한다
  if (profile.test_role) return { error: "테스트 중에는 등급을 바꿀 수 없어요. 화면 위 띠에서 테스트를 먼저 끝내 주세요." };

  const id = String(formData.get("id") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!id || !isRole(role)) return { error: "잘못된 요청이에요." };

  const supabase = await createClient();
  const { data: target } = await supabase.from("profiles").select("id, name, role, test_role").eq("id", id).maybeSingle();
  if (!target) return { error: "학생을 찾을 수 없어요." };

  // 누가 바꿀 수 있나는 canAssignRole 한곳이 정한다 (DB 정책과 같은 집합)
  if (!canAssignRole(profile.role)) return { error: "등급 변경은 강사·관리자만 할 수 있어요." };
  if (target.role === role) return { ok: true, message: `이미 ${ROLE_LABEL[role]}이에요.` };

  // 마지막 관리자를 내리면 아무도 등급을 되돌릴 수 없다 — 합쳐진 옛 계정은 로그인할 수 없으니 세지 않는다
  if (target.role === "admin" && role !== "admin") {
    const { count } = await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").is("merged_into", null).neq("id", id);
    if (!count) return { error: "마지막 관리자예요. 다른 사람을 먼저 관리자로 올린 뒤 바꿔 주세요." };
  }

  // 테스트 중인 테스터를 강사·관리자가 아닌 등급으로 내리면 test_role 이 남아 DB check(테스트 등급은 스태프만)에 걸린다.
  // test_role 은 서비스 롤만 바꿀 수 있어서 여기서 먼저 끈다 (호출한 사람이 관리자인지는 위에서 확인했다)
  const endsTest = !!target.test_role && role !== "instructor" && role !== "admin";
  if (endsTest) {
    const { error: clearError } = await createAdminClient().from("profiles").update({ test_role: null }).eq("id", id);
    if (clearError) return { error: "테스트 중인 계정이라 등급을 바꾸지 못했어요. 그 계정의 테스트를 먼저 끝내 주세요." };
  }

  const { data, error } = await supabase.from("profiles").update({ role }).eq("id", id).select("id");
  if (error) {
    if (error.code === "42501") return { error: "권한이 없어요. 강사·관리자만 등급을 바꿀 수 있어요." };
    // 새 등급(조교)을 넣었는데 DB 마이그레이션이 아직 안 올라간 동안 — 무슨 일인지 알려 준다
    if (error.code === "22P02") return { error: `${ROLE_LABEL[role]} 등급이 아직 서버에 올라가지 않았어요. 잠시 뒤 다시 해 주세요.` };
    if (error.code === "23514") return { error: "테스트 중인 계정이라 등급을 바꾸지 못했어요. 그 계정의 테스트를 먼저 끝내 주세요." };
    return { error: `등급을 바꾸지 못했어요. ${error.message}` };
  }
  if (!data?.length) return { error: "등급을 바꾸지 못했어요. 관리자 권한을 확인해 주세요." };

  revalidateStudent(id);
  return {
    ok: true,
    message: `${target.name || "학생"} 등급을 ${ROLE_LABEL[role]}(으)로 바꿨어요.${endsTest ? " 켜져 있던 테스트 등급도 함께 껐어요." : ""}`,
  };
}

/**
 * 반 배정 — 수강증 없이 스태프가 직접 (2026-09-16 Alan 요청).
 *
 * 수강증 승인(approveVerification)과 같은 규칙으로 등록 1건을 만든다 — 매달 등록이라 months 는 1,
 * 개강일은 고른 반 중 가장 이른 날, 시청 만료일은 가장 늦은 종강일. 수강증이 없으므로 verification_id 는 비운다.
 * enrollment_orders 에는 authenticated INSERT 권한이 없어 서비스 롤로 쓰고, 권한은 requireStaff 가 본다.
 * **강사·관리자만** — 반 배정은 강사가 직접 한다 (2026-10-03 Alan. 2026-09-19 ~ 10-02 에는 조교도 했다).
 * 조교가 하는 배정은 수강증 승인(등업 로그)뿐이다 — 그쪽은 수강증이 근거다.
 */
export async function assignSections(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  await requireStaff();

  const id = String(formData.get("id") ?? "");
  const sectionIds = [...new Set(formData.getAll("section_ids").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const mode = formData.get("mode") === "live" ? "live" : "onsite";
  if (!id) return { error: "잘못된 요청이에요." };
  if (sectionIds.length === 0) return { error: "배정할 반을 하나 이상 골라 주세요." };

  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("id, name, role").eq("id", id).maybeSingle();
  if (!target) return { error: "학생을 찾을 수 없어요." };

  const { data: sections } = await admin
    .from("class_sections")
    .select("id, term_id, enrollment_opens_at, closes_at, track, time_block, term:terms(month), course:courses(id, name, program, target_score)")
    .in("id", sectionIds);
  if (!sections || sections.length !== sectionIds.length) return { error: "고른 반을 찾을 수 없어요." };

  // 속성반과 같은 트랙 · 겹치는 시간의 다른 반은 함께 배정하지 않는다 (2026-12-30 Alan "잘못들어가면 안되잖아" — `spartaOverlapError`).
  // 속성반이 품는 시간은 저절로 열리고, 겹치는 다른 레벨 반까지 배정하면 교재주문에 두 반의 책이 다 들어간다. 고른 반 + 그 달에 이미 배정된 반으로 본다.
  // 강사 · 관리자 계정은 시험하려고 여러 반에 함께 배정하므로 보지 않는다. 지금 배정을 읽지 못하면 배정하지 않는다
  if (!hiddenFromRoster(target.role)) {
    const termIds = [...new Set(sections.map((s) => s.term_id))];
    const { data: existing, error: existingError } = await admin
      .from("enrollments")
      .select("id, section:class_sections!enrollments_section_id_fkey(id, term_id, track, time_block, term:terms(month), course:courses(id, name, program, target_score))")
      .eq("student_id", id)
      .eq("status", "active");
    if (existingError) return { error: "지금 배정을 읽지 못했어요. 새로고침한 뒤 다시 시도해 주세요." };
    const already = (existing ?? []).flatMap((e) => (e.section && termIds.includes(e.section.term_id) && !sectionIds.includes(e.section.id) ? [e.section as PickedSection] : []));
    const overlap = spartaOverlapError([...(sections as PickedSection[]), ...already]);
    if (overlap) return { error: `${overlap} 이미 배정된 반이면 먼저 그 배정을 해제해 주세요.` };
    // 품는 반 + 그 안의 반(묶음 반 + 시간 반)을 함께 배정하지 않는다 — 출석 도장이 반마다라 하루에 여러 번 찍어야 한다 (2026-12-31, `includedOverlapError`).
    // 품는 관계는 DB 가 정한다. 못 읽으면 배정하지 않는다
    const includes = await readTermIncludes(admin, termIds);
    if (!includes) return { error: "반을 확인하지 못했어요. 새로고침한 뒤 다시 시도해 주세요." };
    const nested = includedOverlapError([...(sections as PickedSection[]), ...already], includes);
    if (nested) return { error: `${nested} 이미 배정된 반이면 먼저 그 배정을 해제해 주세요.` };
  }

  // 수강증 승인과 같은 규칙 (`enrollment-window.ts`) — 한 달의 반만, 종강 전 반만, 기간 = 반의 개강일~종강일
  const today = todayKST();
  const invalid = assignableError(sections, today);
  if (invalid) return { error: invalid };
  const { activatesOn, accessUntil, status } = orderWindow(sections, today);

  const { data: order, error: orderErr } = await admin
    .from("enrollment_orders")
    .insert({ user_id: id, months: 1, status, activates_on: activatesOn, access_until: accessUntil })
    .select("id")
    .single();
  if (orderErr || !order) return { error: `등록을 만들지 못했어요. ${orderErr?.message ?? ""}` };

  const rows: TablesInsert<"enrollments">[] = sections.map((s) => ({ order_id: order.id, student_id: id, section_id: s.id, status: "active", mode }));
  const { error: enrErr } = await admin.from("enrollments").insert(rows);
  if (enrErr) {
    await admin.from("enrollment_orders").delete().eq("id", order.id);
    return { error: enrErr.code === "23505" ? "이미 그 반에 배정된 학생이에요." : `반 배정에 실패했어요. ${enrErr.message}` };
  }

  // 개강일이 지났으면 수강생으로 올린다 — 진짜 등급과 테스트 등급 둘 다 (promoteToStudent 참고)
  if (status === "active") await promoteToStudent(admin, id);

  // 방금 배정한 반을 가리키던 확인 중 등업신청은 끝난 일이다 — 검토 대기에서 닫는다 (2027-01-02, `closeSettledPendingReceipts`).
  // 강사가 수강증을 승인하지 않고 여기서 직접 배정하면 그 신청이 목록에 그대로 남았다
  await closeSettledPendingReceipts(admin, id);
  revalidatePath("/admin/verifications");

  revalidateStudent(id);
  return {
    ok: true,
    message: `반 ${sections.length}개를 배정했어요.${status === "preliminary" ? ` ${activatesOn} 개강일이 되면 수강생이 돼요.` : ""}`,
  };
}

/**
 * 배정 해제. 등록에 남은 반이 없으면 등록도 함께 지운다.
 * **주5일은 한 줄이라 두 배정(월수금 + 화목금)을 함께 지운다** (2026-10-02 Alan — 학생 관리의 반 배정이 주5일을 한 줄로 보여 준다).
 * 주5일을 주3일로 바꾸려면 해제한 뒤 남길 트랙만 다시 배정한다. 한 번에 **한 학생의 배정만** 지운다 — 섞여 오면 아무것도 지우지 않는다.
 */
export async function removeEnrollment(enrollmentIds: number[]): Promise<StudentActionState> {
  // 강사·관리자만 — 반 배정과 같은 일이다 (2026-10-03 Alan)
  await requireStaff();
  const ids = [...new Set(Array.isArray(enrollmentIds) ? enrollmentIds : [])];
  if (ids.length === 0 || ids.length > 4 || !ids.every((n) => Number.isInteger(n) && n > 0)) return { error: "잘못된 요청이에요." };

  const admin = createAdminClient();
  const { data: rows, error: readError } = await admin.from("enrollments").select("id, student_id").in("id", ids);
  if (readError) return { error: `배정을 해제하지 못했어요. ${readError.message}` };
  if (!rows?.length) return { error: "배정을 찾을 수 없어요." };
  if (new Set(rows.map((r) => r.student_id)).size > 1) return { error: "잘못된 요청이에요." };

  const { data: gone, error } = await admin.from("enrollments").delete().in("id", ids).select("student_id, order_id");
  if (error) return { error: `배정을 해제하지 못했어요. ${error.message}` };
  if (!gone?.length) return { error: "배정을 찾을 수 없어요." };

  for (const orderId of new Set(gone.map((g) => g.order_id).filter((o): o is number => o != null))) {
    // 세지 못하면 등록을 지우지 않는다 — 등록을 지우면 남은 배정까지 함께 지워진다(on delete cascade) (2026-10-29)
    const { count, error: countError } = await admin.from("enrollments").select("id", { count: "exact", head: true }).eq("order_id", orderId);
    if (!countError && count === 0) await admin.from("enrollment_orders").delete().eq("id", orderId);
  }

  const studentId = gone[0].student_id;
  if (studentId) revalidateStudent(studentId);
  return { ok: true, message: "배정을 해제했어요." };
}

/**
 * 스태프가 두 계정을 직접 합친다 (2026-09-18 Alan 요청).
 *
 * 학생 스스로 합치려면 **두 계정 모두에 로그인**해야 하는데(도메인 규칙 3-1), 옛 계정 비밀번호를 잊거나
 * 옛 소셜 계정을 못 쓰는 경우가 있다. 그때는 강사가 같은 사람인지 확인하고 여기서 합친다.
 * 이동 규칙은 학생 쪽과 같은 DB 함수(`private.merge_accounts`)를 쓰고, 누가 합쳤는지 기록이 남는다.
 */
const GENDERS = new Set(["male", "female", "other", "undisclosed"]);

/**
 * 학생 개인정보 수정 (2026-10-02 Alan — "학생이 이름을 잘못 넣어서 가입을 해서 우리 관리자가 변경을 해주고 싶은데").
 * 강사·관리자만. 세션으로 UPDATE 한다 — 정책 "profiles: 본인·스태프 수정"(2026-10-03 — 조교 갈래를 뺐다)이 한 번 더 막는다.
 * 등급은 여기서 건드리지 않는다 (등급 칸이 따로 있다).
 * 이름이 바뀌면 이름 때문에 멈춰 있던 수강증을 다시 본다 (`recheckAfterRename` — 학생이 스스로 고칠 때와 같은 길).
 */
export async function updateStudentProfile(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  await requireStaff();

  const id = String(formData.get("id") ?? "");
  const v = (k: string) => String(formData.get(k) ?? "").trim();
  const name = v("name").replace(/\s+/g, " ");
  const phone = v("phone").replace(/[^\d]/g, "");
  const university = v("university");
  const department = v("department");
  const gender = v("gender") || "undisclosed";

  if (!id) return { error: "학생을 찾을 수 없어요." };
  if (name.replace(/\s/g, "").length < 2 || name.length > 20) return { error: "이름을 정확히 적어 주세요." };
  if (phone && !/^01\d{8,9}$/.test(phone)) return { error: "휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)" };
  if (!GENDERS.has(gender)) return { error: "성별 선택이 올바르지 않습니다." };

  const supabase = await createClient();
  const { data: before } = await supabase.from("profiles").select("name").eq("id", id).maybeSingle();
  if (!before) return { error: "학생을 찾을 수 없어요." };

  const { data: saved, error } = await supabase
    .from("profiles")
    .update({ name, phone: phone || null, university: university || null, department: department || null, gender })
    .eq("id", id)
    .select("id");
  if (error) return { error: `저장하지 못했어요. ${error.message}` };
  if (!saved || saved.length === 0) return { error: "저장할 권한이 없어요. 강사·관리자만 개인정보를 고칠 수 있습니다." };

  revalidatePath("/admin/students", "layout");
  revalidatePath("/my", "layout");

  const renamed = before.name.replace(/\s/g, "") !== name.replace(/\s/g, "");
  if (renamed) {
    const re = await recheckAfterRename(id, before.name, name);
    revalidatePath("/admin/verifications");
    if (re.approved) {
      return {
        ok: true,
        message: `이름을 '${name}'(으)로 고쳤어요. 이름 때문에 멈춰 있던 수강증이 맞아 ${re.preliminary ? "예비등록" : "등업"}까지 끝냈어요${re.assigned.length ? ` — ${re.assigned.join(", ")}` : ""}.`,
      };
    }
    return { ok: true, message: re.pending > 0 ? `이름을 '${name}'(으)로 고쳤어요. 검토 대기 중인 수강증 ${re.pending}건은 등업 로그에서 확인해 주세요.` : `이름을 '${name}'(으)로 고쳤어요.` };
  }
  return { ok: true, message: "개인정보를 저장했어요." };
}

/**
 * 학생이 남길 계정을 고르게 보낸다 (2026-10-02 Alan — "두 개의 계정이 파악되고 나면 학생이 직접 어느 계정을 남길 것인지 선택").
 * 두 계정 모두에 알림이 가고, 학생이 어느 계정에서든 고르면 그 자리에서 합쳐진다. 판정은 DB `staff_request_merge_choice`.
 */
export async function requestMergeChoice(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  await requireStaff();

  const a = String(formData.get("student_id") ?? "");
  const b = String(formData.get("other_id") ?? "");
  if (!a || !b || a === b) return { error: "두 계정을 확인해 주세요." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_request_merge_choice", { p_a: a, p_b: b });
  if (error) {
    const msg = error.message.includes("not_a_candidate")
      ? "학생 계정 둘이면서 이름이나 전화번호가 같아야 보낼 수 있어요. 강사·관리자 계정은 위의 바로 합치기로만 합칩니다."
      : error.message.includes("forbidden")
        ? "권한이 없습니다."
        : `보내지 못했어요. ${error.message}`;
    return { error: msg };
  }

  revalidatePath("/admin/students", "layout");
  revalidatePath("/my", "layout");
  return { ok: true, message: "학생에게 보냈어요. 두 계정 모두에 알림이 갔고, 학생이 남길 계정을 고르면 바로 합쳐집니다." };
}

/** 열린 통합 요청(학생 신청 · 학생 선택 중) 취소 — 스태프도 할 수 있다 (2026-10-02) */
export async function cancelMergeRequest(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  await requireStaff();

  const id = Number(formData.get("request_id"));
  if (!id) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_account_merge", { p_request: id });
  if (error) return { error: error.message.includes("request_not_found") ? "이미 처리된 요청이에요." : `취소하지 못했어요. ${error.message}` };

  revalidatePath("/admin/students", "layout");
  revalidatePath("/my", "layout");
  return { ok: true, message: "요청을 취소했어요." };
}

export async function mergeStudentAccounts(_prev: StudentActionState, formData: FormData): Promise<StudentActionState> {
  await requireStaff();

  const from = String(formData.get("from_user") ?? "");
  const to = String(formData.get("to_user") ?? "");
  if (!from || !to || from === to) return { error: "합칠 두 계정을 확인해 주세요." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_merge_accounts", { p_from: from, p_to: to });

  if (error) {
    const msg = error.message.includes("not_mergeable")
      ? "이미 합쳐진 계정이에요."
      : error.message.includes("role_mismatch")
        ? "두 계정의 등급이 달라요. 먼저 같은 등급으로 맞춘 뒤 합쳐 주세요."
        : error.message.includes("forbidden")
          ? "권한이 없습니다."
          : `합치지 못했어요. ${error.message}`;
    return { error: msg };
  }

  const moved = (data ?? {}) as Record<string, number>;
  const total = Object.values(moved).reduce((a, b) => a + (Number(b) || 0), 0);
  revalidatePath("/admin/students", "layout");
  revalidatePath("/my", "layout");
  return { message: `계정을 합쳤어요. 기록 ${total}건을 옮기고, 비워진 계정은 로그인만 막았습니다.` };
}
