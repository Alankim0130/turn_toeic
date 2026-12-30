"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { approveVerification, rejectVerification, updateEnrollment, type ActionState } from "../actions";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Alert } from "@/components/ui/Alert";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { SectionPicker, type PickerSection } from "@/components/admin/SectionPicker";
import { submitWithoutReset } from "@/lib/form-submit";

export type Candidate = { id: number; label: string };
export type OrderInfo = {
  id: number;
  status: string;
  activates_on: string;
  access_until: string;
  enrollments: { id: number; section_id: number | null; mode: string; status: string; label: string }[];
};

export function DecisionForms({
  verificationId,
  result,
  candidates,
  pickerSections,
  order,
  requested = [],
  current = [],
  ocrMode = null,
  missing = null,
}: {
  verificationId: number;
  result: string | null;
  /** 배정 수정(select)용 라벨 목록 */
  candidates: Candidate[];
  /** 승인 화면의 반 고르기 (강좌 · 시간대 · 주5일) */
  pickerSections: PickerSection[];
  order: OrderInfo | null;
  /** 수동 등업신청에서 **학생이 고른 반**. 미리 골라 두되 그대로 승인되지는 않는다 — 스태프가 수강증을 보고 정한다 */
  requested?: number[];
  /** 이 학생의 지금 배정 (끝나지 않은 것) — 승인하면 체크한 반이 그 달의 최종 배정이 된다는 안내에 적는다 (2026-09-23) */
  current?: string[];
  /** OCR 이 수강증에서 읽은 수강 방식 (강의실 `온라인 강의` · 호실 · `라이브방송`). 미리 골라 둔다 — 못 읽었으면 null */
  ocrMode?: "onsite" | "live" | null;
  /**
   * 수강증에 적힌 반이 아직 열리지 않아 반 고르기에 없다 (2026-10-06, `missingClassOf`). href = 그 달 새 반 개설 — 반을 여는 강사 · 관리자에게만
   * (조교에게는 null — 반 편성 화면이 닫혀 있다)
   */
  missing?: { label: string; href: string | null } | null;
}) {
  const [approveState, approveAction] = useActionState<ActionState, FormData>(approveVerification, {});
  const [rejectState, rejectAction] = useActionState<ActionState, FormData>(rejectVerification, {});
  const [picked, setPicked] = useState<number[]>(requested);

  if (result === "approved") {
    return (
      <section className="card p-5">
        <h2 className="mb-1 font-black text-ink">배정 수정 (오배정 정정)</h2>
        <p className="mb-4 text-sm text-slate">반이나 수강 방식이 잘못 들어갔다면 여기서 바로 고칩니다. 시청 만료일은 자동으로 다시 계산됩니다.</p>
        {!order || order.enrollments.length === 0 ? (
          <p className="text-sm text-slate">연결된 배정이 없습니다.</p>
        ) : (
          <ul className="space-y-3">
            {order.enrollments.map((e) => (
              <li key={e.id}>
                <EnrollmentEditor verificationId={verificationId} enrollment={e} candidates={candidates} />
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <>
      <section className="card p-5">
        <h2 className="mb-1 font-black text-ink">수동 승인</h2>
        <p className="mb-4 text-sm text-slate">
          수강증에 적힌 반을 아래에서 고르세요. 주5일이면 [주5일] 버튼으로 월수금·화목금이 함께 골라지고, 60분 반은 시간대 아래 ↳ 줄에서 고릅니다.
          개강일 전이면 예비등록생으로 만들어지고 개강일에 자동 전환됩니다.
        </p>
        {/* 보내기는 직접 한다 (2026-10-29) — 승인이 막혀(이미 배정 등) 돌아오면 React 가 폼을 초기화해 수강 방식이 처음 값으로 돌아갔다.
            불라방으로 고쳐 고른 뒤 막힌 까닭만 풀고 다시 승인하면 현장으로 들어갔다 */}
        <form action={approveAction} onSubmit={submitWithoutReset(approveAction)} className="space-y-4">
          <input type="hidden" name="verification_id" value={verificationId} />
          {approveState.error && <Alert kind="warning">{approveState.error}</Alert>}
          {/* 수강증과 고른 반이 어긋나 막혔을 때만 (2026-12-30) — 판독이 틀렸을 수 있어, 수강증을 직접 본 스태프가 체크하면 고른 반으로 승인한다.
              속성반과 겹치는 반을 함께 고른 것은 체크로 넘기지 못한다 (`spartaOverlapError`) */}
          {approveState.confirm === "class" && (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-bold text-amber-900">
              <input type="checkbox" name="confirm_class" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" />
              <span>수강증을 직접 확인했어요 — 판독이 틀렸고, 고른 반이 맞아요. 이 반으로 승인해요.</span>
            </label>
          )}
          {/* 스태프가 직접 고른 반이 그 달의 최종 배정이다 (2026-09-23 Alan) — 이미 그 반에 있어도 막지 않고 옮겨 온다 */}
          {current.length > 0 && (
            <Alert kind="info">
              이 학생의 지금 배정: <b>{current.join(" / ")}</b>
              <br />
              승인하면 <b>체크한 반이 그 달의 최종 배정</b>이 돼요. 지금 배정은 미리 체크해 두었어요 — 그대로 두면 이 승인으로 옮겨 오고
              (수강 방식은 아래에서 고른 값으로), 체크를 풀면 빠져요.
            </Alert>
          )}

          <fieldset>
            <legend className="label">배정할 반 (열려 있는 반만 표시)</legend>
            {/* 2026-10-06 — 첫 2주완성 수강증이 왔는데 10월 2주완성 반을 안 열어 고를 칸이 없었다. 무엇을 열어야 하는지 여기서 말한다 */}
            {missing && (
              <Alert kind="warning" className="mb-2">
                {/* 줄이 `·` 로 시작하지 않게 점 앞은 붙여 둔다 (`주5일 ·` / `12:30~15:00`) */}
                수강증에 적힌 <b>{missing.label.replaceAll(" · ", "\u00a0· ")}</b> 반이 아직 열리지 않아 아래 목록에 없어요.{" "}
                {missing.href ? (
                  <>
                    새 반 개설에서 이 반을 열면 바로 여기에 나와요.{" "}
                    <Link href={missing.href} className="whitespace-nowrap font-black underline">
                      새 반 개설에서 열기 →
                    </Link>
                  </>
                ) : (
                  "반 개설은 강사 · 관리자가 해요 — 열어 달라고 부탁해 주세요."
                )}
              </Alert>
            )}
            {pickerSections.length === 0 ? (
              <p className="rounded-xl bg-brand-50/60 px-4 py-4 text-sm text-slate">열려 있는 반이 없습니다. 먼저 반 편성에서 반을 개설해 주세요.</p>
            ) : (
              <div className="max-h-[28rem] overflow-y-auto rounded-xl border border-line p-2">
                <SectionPicker sections={pickerSections} value={picked} onChange={setPicked} />
              </div>
            )}
          </fieldset>

          <div className="grid gap-4">
            <fieldset>
              {/* 수강증의 강의실 줄(`온라인 강의` = 불라방 · 호실 = 현장)로 OCR 이 정한다 (2026-09-18 Alan). 못 읽었을 때만 현장이 기본값이다 */}
              <legend className="label">
                수강 방식{" "}
                <span className="font-normal text-mist">
                  {ocrMode ? `(OCR 판독: ${ocrMode === "live" ? "불라방" : "현장"})` : "(OCR 미판독 — 수강증의 강의실 줄에서 확인)"}
                </span>
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: "onsite", l: "현장" },
                  { v: "live", l: "불라방" },
                ].map((o) => (
                  <label key={o.v} className="cursor-pointer">
                    <input type="radio" name="mode" value={o.v} defaultChecked={o.v === (ocrMode ?? "onsite")} className="peer sr-only" />
                    <span className="block rounded-xl border border-line px-3 py-2 text-center text-sm font-bold text-slate peer-checked:border-brand-400 peer-checked:bg-brand-50 peer-checked:text-brand-700">{o.l}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <SubmitButton pendingText="승인 처리 중…" className="w-full sm:w-full">승인하고 등업하기</SubmitButton>
        </form>
      </section>

      {result !== "rejected" && (
        <section className="card p-5">
          <h2 className="mb-1 font-black text-ink">반려</h2>
          <p className="mb-4 text-sm text-slate">사유는 학생의 마이페이지에 그대로 표시됩니다.</p>
          <form action={rejectAction} onSubmit={submitWithoutReset(rejectAction)} className="space-y-3">
            <input type="hidden" name="verification_id" value={verificationId} />
            {rejectState.error && <Alert kind="warning">{rejectState.error}</Alert>}
            <textarea name="reject_reason" rows={3} className="input resize-y" placeholder="예: 수강증의 이름이 가입 실명과 다릅니다. 실명으로 다시 올려 주세요." />
            <SubmitButton variant="dark" pendingText="반려 처리 중…" className="w-full sm:w-full">반려하기</SubmitButton>
          </form>
        </section>
      )}
    </>
  );
}

function EnrollmentEditor({
  verificationId,
  enrollment,
  candidates,
}: {
  verificationId: number;
  enrollment: OrderInfo["enrollments"][number];
  candidates: Candidate[];
}) {
  const [state, action] = useActionState<ActionState, FormData>(updateEnrollment, {});
  // 지금 반이 고르기 목록(모집 중 · 종강 전 반)에 없으면 그 반을 맨 앞에 넣는다 (2026-10-29). 빠져 있으면 브라우저가 목록의 첫 반을 골라 두어,
  // 수강 방식만 고치려고 '저장' 을 누른 강사가 학생을 엉뚱한 반으로 옮겼다 (반을 '마감' 으로 바꾼 뒤 · 종강한 반)
  const options =
    enrollment.section_id != null && !candidates.some((c) => c.id === enrollment.section_id)
      ? [{ id: enrollment.section_id, label: `${enrollment.label} (지금 반)` }, ...candidates]
      : candidates;
  return (
    // 보내기는 직접 한다 (2026-10-29) — 오류 뒤 초기화되면 고르는 칸 둘이 처음 값으로 돌아갔다 (`form-submit.ts`)
    <form action={action} onSubmit={submitWithoutReset(action)} className="rounded-xl2 border border-line p-3">
      <input type="hidden" name="verification_id" value={verificationId} />
      <input type="hidden" name="enrollment_id" value={enrollment.id} />
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold text-ink">{enrollment.label}</span>
        <StatusBadge status={enrollment.mode} />
        {enrollment.status !== "active" && <StatusBadge status={enrollment.status} />}
      </div>
      {state.error && <Alert kind="warning" className="mb-2">{state.error}</Alert>}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <select name="section_id" defaultValue={enrollment.section_id ?? ""} className="input !py-2 text-sm" aria-label="반 변경">
          <option value="" disabled>반 선택</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
        <select name="mode" defaultValue={enrollment.mode} className="input !py-2 text-sm" aria-label="수강 방식">
          <option value="onsite">현장</option>
          <option value="live">불라방</option>
        </select>
        <SubmitButton variant="secondary" pendingText="저장 중…" className="!py-2">저장</SubmitButton>
      </div>
    </form>
  );
}
