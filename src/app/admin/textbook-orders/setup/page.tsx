import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Icon } from "@/components/ui/Icon";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { bookLabel, classBookCheck, defaultAccount, textbookAccountMissing, type TextbookAccount, type TextbookItem, type TextbookSettings } from "@/lib/textbook";
import { bookSectionsOf } from "@/lib/textbook-guide";
import { isSpartaProgram, vacationSpartaName } from "@/lib/timetable";
import { WEEK5_LABEL, week5SectionIds } from "@/lib/week5";
import { cn, formatWon, todayKST, TRACK_LABEL } from "@/lib/utils";
import {
  deleteTextbookAccount,
  deleteTextbookItem,
  saveTextbookAccount,
  saveTextbookItem,
  saveTextbookSettings,
  toggleTextbookAccount,
  toggleTextbookItem,
} from "./actions";

export const metadata: Metadata = { title: "교재·입금 계좌 설정", robots: { index: false } };

/** 어느 시간의 교재인가 — 과목(LC · RC) × 과정(A · B). 한 칸으로 고른다 (과목만 · 과정만 고른 상태가 생기지 않게) */
function BookSelect({ defaultValue, label }: { defaultValue: string; label: string }) {
  return (
    <select name="book" defaultValue={defaultValue} className="input !py-2 text-sm sm:col-span-2" aria-label={label}>
      {/* 비워 두면 학생 화면에 나오지 않는다 — 교재는 늘 반 편성(시간의 과목 · 과정)으로 정한다 (2026-12-08, 학생이 고르는 길은 없다) */}
      <option value="">시간 안 정함</option>
      <option value="lc-A">LC · A과정 교재</option>
      <option value="lc-B">LC · B과정 교재</option>
      <option value="rc-A">RC · A과정 교재</option>
      <option value="rc-B">RC · B과정 교재</option>
    </select>
  );
}

const OK_TEXT: Record<string, string> = { accounts: "입금 계좌를 저장했어요.", items: "교재를 저장했어요.", settings: "배송비·안내를 저장했어요." };

/**
 * 교재·입금 계좌 설정 (2026-09-21 Alan — "교재비를 받는 계좌번호와 교재 과목 등록은 강사가 직접").
 * 여기서 등록한 교재가 불라방 학생의 주문 화면에 레벨별로 나오고, 계좌와 금액이 입금 안내로 뜬다.
 * 이미 들어온 주문에는 그때의 교재·금액·계좌가 박혀 있어 여기서 바꿔도 지난 주문은 그대로다.
 */
export default async function TextbookSetupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  // 강사·관리자만 — 조교는 주문 처리만 한다
  await requireStaff();
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const [{ data: accounts, error: accountsError }, { data: items, error: itemsError }, { data: settings }, { data: levels }] = await Promise.all([
    supabase.from("textbook_accounts").select("*").order("sort_order").order("id"),
    supabase.from("textbook_items").select("*").order("level", { ascending: true, nullsFirst: true }).order("sort_order").order("id"),
    supabase.from("textbook_settings").select("shipping_fee, default_account_id, notice").maybeSingle(),
    supabase.from("lc_levels").select("level").order("sort_order").order("level"),
  ]);
  const accs = (accounts ?? []) as TextbookAccount[];
  const active = accs.filter((a) => a.active);
  const fallback = defaultAccount(accs, (settings ?? null) as TextbookSettings | null);
  // 쓰는 중인 계좌가 없어 학생이 주문하지 못하는 상태 (2026-10-07 — 학생 주문 화면에 "입금 계좌가 아직 등록되지 않았어요").
  // 계좌 · 교재를 다 읽었을 때만 판정한다 — 못 읽은 채로 "없어요" 라고 하지 않는다
  const accountMissing =
    !accountsError && !itemsError && textbookAccountMissing((items ?? []) as TextbookItem[], accs, (settings ?? null) as TextbookSettings | null);
  const accountName = (a: TextbookAccount) => `${a.label ? `${a.label} · ` : ""}${a.bank_name} ${a.account_no} (${a.holder})`;

  // 반별 교재 점검 (2026-12-08 Alan "반편성에 항상 기반을 둬서 … 교재 배송 주문 실수 안 일어나도록") — 종강 전 반마다 학생 주문 화면과 같은 계산
  const { data: openSections, error: sectionsError } = await supabase
    .from("class_sections")
    .select("id, term_id, course_id, track, time_block, subject, book_set, status, course:courses(name, target_score, program), term:terms(year, month)")
    .gte("closes_at", todayKST())
    .neq("status", "draft");
  const direct = (openSections ?? []).filter((x) => x.term);
  const bookCheck = itemsError || sectionsError ? null : await bookSectionsOf(supabase, direct);
  // 속성반(스파르타 · 합반)은 주5일 과정이다 — 월수금 · 화목금 두 반을 **한 줄**로 묶어 두 트랙의 책을 합쳐 보여 준다 (2026-12-30 Alan "스파르타반 다시 한번 보여줘" —
  // 쌤들 표가 주5일 합계다: 650 스파르타 8권 · 750 스파르타 650 4권 + 850 2권 · 850 스파르타 750 4권 + 850 2권). 짝이 없는 속성반 · 다른 반은 예전처럼 반마다 한 줄
  const week5 = week5SectionIds(direct.filter((x) => isSpartaProgram(x.course?.program)));
  const pairKeyOf = (x: (typeof direct)[number]) => `${x.term_id}|${x.course_id}|${x.time_block}`;
  const partnerOf = new Map<string, number[]>();
  for (const x of direct) if (week5.has(x.id)) partnerOf.set(pairKeyOf(x), [...(partnerOf.get(pairKeyOf(x)) ?? []), x.id]);
  // 줄의 대표는 월수금 반 — 화목금 반은 그 줄에 합쳐져 따로 서지 않는다
  const lead = direct.filter((x) => !week5.has(x.id) || x.track === "mwf");
  const groupOf = (x: (typeof direct)[number]) => (week5.has(x.id) ? [x.id, ...(partnerOf.get(pairKeyOf(x)) ?? []).filter((id) => id !== x.id)] : [x.id]);
  const checkRows = bookCheck
    ? classBookCheck(
        lead.map(groupOf),
        bookCheck.includes,
        bookCheck.sections,
        ((items ?? []) as TextbookItem[]).filter((i) => i.active),
      )
    : [];
  const rowOf = new Map(checkRows.map((r) => [r.id, r]));
  const checkTerms = [...new Map(direct.map((x) => [x.term_id, x.term!])).entries()]
    .sort(([, a], [, b]) => a.year - b.year || a.month - b.month)
    .map(([termId, term]) => ({
      termId,
      label: `${term.year}년 ${term.month}월`,
      rows: lead
        .filter((x) => x.term_id === termId)
        .sort(
          (a, b) =>
            (a.course?.target_score ?? 0) - (b.course?.target_score ?? 0) ||
            (a.course?.program ?? "").localeCompare(b.course?.program ?? "") ||
            (a.time_block ?? "").localeCompare(b.time_block ?? "") ||
            a.track.localeCompare(b.track),
        )
        .map((x) => ({
          ...rowOf.get(x.id)!,
          // 방학달 속성반은 쌤들이 부르는 이름으로 (`750 스파르타` — `vacationSpartaName`), 두 트랙을 묶은 줄은 `주5일`
          label: [vacationSpartaName(x.course, x.term?.month) ?? x.course?.name ?? "강좌", week5.has(x.id) ? WEEK5_LABEL : (TRACK_LABEL[x.track] ?? x.track), x.time_block]
            .filter(Boolean)
            .join(" "),
        })),
    }));

  return (
    <>
      <PageHeader
        icon="textbook"
        title="교재·입금 계좌 설정"
        description="불라방 학생이 주문 화면에서 보는 교재와 입금 계좌예요. 바꾸면 바로 학생 화면에 반영되고, 이미 들어온 주문은 그대로예요."
      />
      <div className="mb-4">
        <Link href="/admin/textbook-orders" className="text-sm font-bold text-brand-600 hover:underline">
          ← 교재주문 목록
        </Link>
      </div>
      {ok && <Alert kind="success" className="mb-4">{OK_TEXT[ok] ?? "저장했어요."}</Alert>}
      {error && <Alert kind="warning" className="mb-4">{error === "save" ? "저장하지 못했어요. 다시 시도해 주세요." : error}</Alert>}

      <div className="space-y-6">
        {/* ─── 반별 교재 점검 ─── */}
        <section id="class-books" aria-labelledby="class-books-title" className="card scroll-mt-24 p-5">
          <h2 id="class-books-title" className="flex items-center gap-2 text-lg font-black text-ink">
            <Icon name="textbook" size={26} />반별 교재 점검
          </h2>
          <p className="mt-1 text-sm text-slate">
            반 편성(시간표의 과목 · 과정)대로 불라방 학생이 주문할 교재예요 — 학생 주문 화면과 같은 계산이에요. 빨간 글자가 있는 반의 학생은 주문할 수 없어요.
          </p>
          {!bookCheck ? (
            <Alert kind="warning" className="mt-3">반이나 교재 목록을 읽지 못했어요. 새로고침해 주세요.</Alert>
          ) : checkTerms.length === 0 ? (
            <p className="mt-3 text-sm text-slate">종강 전인 반이 없어요.</p>
          ) : (
            checkTerms.map((t) => {
              const problems = t.rows.filter((r) => r.unknown || r.missing.length > 0).length;
              return (
                <details key={t.termId} open={problems > 0} className="mt-3 rounded-xl border border-line">
                  <summary className="cursor-pointer px-3 py-2.5 text-sm font-bold text-ink">
                    {t.label} 반 {t.rows.length}개 ·{" "}
                    {problems > 0 ? <span className="text-red-700">확인할 반 {problems}개</span> : <span className="text-slate">모두 정해졌어요</span>}
                  </summary>
                  <ul className="divide-y divide-line px-3 pb-2 text-sm">
                    {t.rows.map((r) => (
                      <li key={r.id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1.5">
                        <span className="font-bold text-ink">{r.label}</span>
                        {r.unknown ? (
                          <span className="font-bold text-red-700">교재를 정하지 못했어요 — 시간표에서 과목 · 과정을 골라 주세요</span>
                        ) : (
                          <span className="text-ink-soft">{r.keys.map(bookLabel).join(" · ")}</span>
                        )}
                        {r.missing.length > 0 && <span className="font-bold text-red-700">등록 안 된 교재: {r.missing.map(bookLabel).join(" · ")}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })
          )}
        </section>

        {/* ─── 입금 계좌 ─── */}
        <section id="accounts" aria-labelledby="accounts-title" className="card scroll-mt-24 p-5">
          <h2 id="accounts-title" className="flex items-center gap-2 text-lg font-black text-ink">
            <Icon name="orders" size={26} />입금 계좌
          </h2>
          <p className="mt-1 text-sm text-slate">학생은 주문할 때 여기 계좌로 입금하고 입금자명을 적어요. 계좌가 하나면 모든 교재와 배송비가 그 계좌로 가요.</p>
          {accountMissing && (
            <Alert kind="warning" title="쓰는 중인 입금 계좌가 없어요 — 지금은 불라방 학생이 교재를 주문할 수 없어요" className="mt-3">
              {accs.length > 0
                ? "아래 계좌를 '다시 쓰기' 하거나, 맨 아래 칸에 은행 · 계좌번호 · 예금주를 적고 '계좌 더하기' 를 눌러 주세요."
                : "맨 아래 칸에 은행 · 계좌번호 · 예금주를 적고 '계좌 더하기' 를 눌러 주세요. 계좌가 하나면 그 계좌가 기본 계좌예요 — 따로 고르지 않아도 돼요."}
            </Alert>
          )}

          {accs.length > 0 && (
            <ul className="mt-4 space-y-3">
              {accs.map((a) => (
                <li key={a.id} className={cn("rounded-xl border p-3", a.active ? "border-line" : "border-dashed border-line bg-surface/60")}>
                  <form action={saveTextbookAccount} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_1fr_1.2fr_4.5rem_auto]">
                    <input type="hidden" name="id" value={a.id} />
                    <input name="bank_name" defaultValue={a.bank_name} required maxLength={30} className="input !py-2 text-sm" aria-label="은행" />
                    <input name="account_no" defaultValue={a.account_no} required maxLength={40} className="input !py-2 text-sm" aria-label="계좌번호" />
                    <input name="holder" defaultValue={a.holder} required maxLength={30} className="input !py-2 text-sm" aria-label="예금주" />
                    <input name="label" defaultValue={a.label ?? ""} maxLength={40} className="input !py-2 text-sm" placeholder="이름표 (선택)" aria-label="이름표" />
                    <input name="sort_order" defaultValue={a.sort_order} inputMode="numeric" className="input !py-2 text-sm" aria-label="순서" />
                    <button type="submit" className="btn-secondary !py-2 text-xs">저장</button>
                  </form>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {!a.active && <span className="rounded-full bg-line px-2 py-0.5 font-bold text-slate">쓰지 않음</span>}
                    {fallback?.id === a.id && <span className="rounded-full bg-brand-100 px-2 py-0.5 font-bold text-brand-700">기본 계좌</span>}
                    <form action={toggleTextbookAccount}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="active" value={a.active ? "false" : "true"} />
                      <button type="submit" className="btn-ghost !px-2.5 !py-1 text-xs">{a.active ? "쓰지 않기" : "다시 쓰기"}</button>
                    </form>
                    <form action={deleteTextbookAccount}>
                      <input type="hidden" name="id" value={a.id} />
                      <button type="submit" className="btn-ghost !px-2.5 !py-1 text-xs text-red-700">지우기</button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form action={saveTextbookAccount} className="mt-4 grid gap-2 rounded-xl bg-brand-50/50 p-3 sm:grid-cols-[1fr_1.4fr_1fr_1.2fr_4.5rem_auto]">
            <input name="bank_name" required maxLength={30} className="input !py-2 text-sm" placeholder="은행 (예: 신한)" aria-label="새 계좌 은행" />
            <input name="account_no" required maxLength={40} className="input !py-2 text-sm" placeholder="계좌번호" aria-label="새 계좌번호" />
            <input name="holder" required maxLength={30} className="input !py-2 text-sm" placeholder="예금주" aria-label="새 계좌 예금주" />
            <input name="label" maxLength={40} className="input !py-2 text-sm" placeholder="이름표 (선택, 예: LC 교재비)" aria-label="새 계좌 이름표" />
            <input name="sort_order" defaultValue={accs.length} inputMode="numeric" className="input !py-2 text-sm" aria-label="새 계좌 순서" />
            <button type="submit" className="btn-primary !py-2 text-xs">계좌 더하기</button>
          </form>
        </section>

        {/* ─── 교재 ─── */}
        <section id="items" aria-labelledby="items-title" className="card scroll-mt-24 p-5">
          <h2 id="items-title" className="flex items-center gap-2 text-lg font-black text-ink">
            <Icon name="textbook" size={26} />교재
          </h2>
          {/* 학생은 교재를 고르지 않는다 (2026-10-27 Alan — "이제는 자동시스템이니 선택할 수 없게, 본인 레벨에 맞는 교재만 딱 보이도록") */}
          <p className="mt-1 text-sm text-slate">
            불라방 학생의 주문 화면에는 <b className="text-ink">내 반 교재만</b> 나오고 학생이 고르거나 뺄 수 없어요.{" "}
            <b className="text-ink">어느 시간의 교재</b>(LC · RC × A · B 과정)를 정해 둔 교재 중 그 학생이 듣는 시간의 교재가 저절로 들어가요 — 주5일 120분은 4권, 주3일 · 주5일 60분은 2권.
            지난 달에 같은 교재를 샀어도 달이 바뀌면 다시 들어가요. 수강증이 승인되면 그 금액으로 <b className="text-ink">교재비 안내</b>가 학생 알림함에 가요.
          </p>
          <p className="mt-1 text-sm text-slate">
            시간을 안 정한 교재와 &ldquo;모든 레벨&rdquo; 교재는 내 반 교재를 정하지 못한 달(방학달 등)에만 학생이 직접 고를 때 보여요. 계좌를 안 고른 교재는 기본 계좌로 가요.
          </p>

          {(items ?? []).length > 0 && (
            <ul className="mt-4 space-y-3">
              {(items ?? []).map((i) => (
                <li key={i.id} className={cn("rounded-xl border p-3", i.active ? "border-line" : "border-dashed border-line bg-surface/60")}>
                  <form action={saveTextbookItem} className="grid gap-2 sm:grid-cols-[1.6fr_7rem_7rem_1.6fr_4.5rem_auto]">
                    <input type="hidden" name="id" value={i.id} />
                    <input name="name" defaultValue={i.name} required maxLength={60} className="input !py-2 text-sm" aria-label="교재 이름" />
                    <select name="level" defaultValue={i.level ?? ""} className="input !py-2 text-sm" aria-label="레벨">
                      <option value="">모든 레벨</option>
                      {(levels ?? []).map((l) => (
                        <option key={l.level} value={l.level}>{l.level}</option>
                      ))}
                    </select>
                    <input name="price" defaultValue={i.price} required inputMode="numeric" className="input !py-2 text-sm" aria-label="가격 (원)" />
                    <select name="account_id" defaultValue={i.account_id ?? ""} className="input !py-2 text-sm" aria-label="입금 계좌">
                      <option value="">기본 계좌</option>
                      {active.map((a) => (
                        <option key={a.id} value={a.id}>{accountName(a)}</option>
                      ))}
                    </select>
                    <input name="sort_order" defaultValue={i.sort_order} inputMode="numeric" className="input !py-2 text-sm" aria-label="순서" />
                    <button type="submit" className="btn-secondary !py-2 text-xs">저장</button>
                    <BookSelect defaultValue={i.subject && i.book_set ? `${i.subject}-${i.book_set}` : ""} label="어느 시간의 교재" />
                    <input name="note" defaultValue={i.note ?? ""} maxLength={200} className="input !py-2 text-sm sm:col-span-4" placeholder="설명 (선택)" aria-label="설명" />
                  </form>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-ink">
                      {i.level ?? "모든 레벨"} · {formatWon(i.price)}
                      {i.subject && i.book_set ? ` · ${i.subject.toUpperCase()} ${i.book_set}과정 교재` : ""}
                    </span>
                    {!i.active && <span className="rounded-full bg-line px-2 py-0.5 font-bold text-slate">학생에게 안 보임</span>}
                    <form action={toggleTextbookItem}>
                      <input type="hidden" name="id" value={i.id} />
                      <input type="hidden" name="active" value={i.active ? "false" : "true"} />
                      <button type="submit" className="btn-ghost !px-2.5 !py-1 text-xs">{i.active ? "숨기기" : "다시 보이기"}</button>
                    </form>
                    <form action={deleteTextbookItem}>
                      <input type="hidden" name="id" value={i.id} />
                      <button type="submit" className="btn-ghost !px-2.5 !py-1 text-xs text-red-700">지우기</button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form action={saveTextbookItem} className="mt-4 grid gap-2 rounded-xl bg-brand-50/50 p-3 sm:grid-cols-[1.6fr_7rem_7rem_1.6fr_4.5rem_auto]">
            <input name="name" required maxLength={60} className="input !py-2 text-sm" placeholder="교재 이름 (예: 650 LC 교재 A)" aria-label="새 교재 이름" />
            <select name="level" defaultValue="" className="input !py-2 text-sm" aria-label="새 교재 레벨">
              <option value="">모든 레벨</option>
              {(levels ?? []).map((l) => (
                <option key={l.level} value={l.level}>{l.level}</option>
              ))}
            </select>
            <input name="price" required inputMode="numeric" className="input !py-2 text-sm" placeholder="가격 (원)" aria-label="새 교재 가격" />
            <select name="account_id" defaultValue="" className="input !py-2 text-sm" aria-label="새 교재 입금 계좌">
              <option value="">기본 계좌</option>
              {active.map((a) => (
                <option key={a.id} value={a.id}>{accountName(a)}</option>
              ))}
            </select>
            <input name="sort_order" defaultValue={(items ?? []).length} inputMode="numeric" className="input !py-2 text-sm" aria-label="새 교재 순서" />
            <button type="submit" className="btn-primary !py-2 text-xs">교재 더하기</button>
            <BookSelect defaultValue="" label="새 교재 — 어느 시간의 교재" />
            <input name="note" maxLength={200} className="input !py-2 text-sm sm:col-span-4" placeholder="설명 (선택)" aria-label="새 교재 설명" />
          </form>
        </section>

        {/* ─── 배송비 · 기본 계좌 · 안내 ─── */}
        <section id="settings" aria-labelledby="settings-title" className="card scroll-mt-24 p-5">
          <h2 id="settings-title" className="flex items-center gap-2 text-lg font-black text-ink">
            <Icon name="bolt" size={26} />배송비 · 기본 계좌 · 안내
          </h2>
          <form action={saveTextbookSettings} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="shipping_fee" className="label">배송비 (원)</label>
              <input id="shipping_fee" name="shipping_fee" defaultValue={settings?.shipping_fee ?? 0} inputMode="numeric" className="input" />
              <p className="mt-1 text-xs text-slate">택배 주문마다 한 번 더해져요. 학원에서 받는 주문(현장수령)에는 붙지 않아요. 무료면 0.</p>
            </div>
            <div>
              <label htmlFor="default_account_id" className="label">기본 계좌</label>
              <select id="default_account_id" name="default_account_id" defaultValue={settings?.default_account_id ?? ""} className="input">
                <option value="">순서가 가장 앞인 계좌</option>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>{accountName(a)}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate">배송비와, 계좌를 안 고른 교재가 이 계좌로 가요.</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="notice" className="label">주문 화면 안내 문구 <span className="font-normal text-mist">(선택)</span></label>
              <textarea id="notice" name="notice" defaultValue={settings?.notice ?? ""} maxLength={300} rows={2} className="input" placeholder="예: 입금 확인 후 1~2일 안에 발송해요." />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className="btn-primary">저장</button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
