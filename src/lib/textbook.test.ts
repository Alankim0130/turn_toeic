import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  booksForSections,
  bookLabel,
  classBookCheck,
  defaultAccount,
  DELIVERY_LABEL,
  guideReady,
  itemsForBooks,
  itemsForLevels,
  orderHint,
  orderPlan,
  orderStepIndex,
  PICKUP_DAYS_AHEAD,
  PICKUP_PLACE,
  PICKUP_TIME_RANGES,
  pickupDateLabel,
  pickupDaysFrom,
  pickupLabel,
  pickupRangeLabel,
  pickupTimeError,
  pickupTimeLabel,
  pickupTimesFor,
  sameOrderItems,
  textbookGuide,
  textbookNotice,
  textbookNoticeMessage,
  textbookOrderError,
  textbookQuote,
  TEXTBOOK_ADMIN_STATUS,
  TEXTBOOK_PICKUP_ADMIN_STATUS,
  TEXTBOOK_PICKUP_STATUS,
  TEXTBOOK_STATUS,
  textbookAccountMissing,
  textbookAdminStatus,
  textbookStatus,
  type BookSection,
  type TextbookAccount,
  type TextbookItem,
} from "./textbook";

const LC: TextbookAccount = { id: 1, bank_name: "신한", account_no: "110-1", holder: "이혜영", label: "LC", active: true, sort_order: 0 };
const RC: TextbookAccount = { id: 2, bank_name: "국민", account_no: "220-2", holder: "이영수", label: "RC", active: true, sort_order: 1 };
/** 주문 함수 create_textbook_order 의 마지막 정의 — 마이그레이션을 파일 순서대로 보아 가장 뒤의 것 (운영에 살아 있는 것) */
function lastOrderFunction(): string {
  const dir = join(process.cwd(), "supabase/migrations");
  const head = "create or replace function public.create_textbook_order(";
  const file = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .filter((f) => readFileSync(join(dir, f), "utf8").includes(head))
    .at(-1)!;
  const sql = readFileSync(join(dir, file), "utf8");
  const start = sql.lastIndexOf(head);
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("as $$", start)));
}

const item = (id: number, over: Partial<TextbookItem> = {}): TextbookItem => ({
  id,
  name: `교재${id}`,
  level: 650,
  price: 10000,
  account_id: null,
  note: null,
  active: true,
  sort_order: id,
  subject: null,
  book_set: null,
  ...over,
});

describe("학생이 보는 교재 — 내 레벨 + 모든 레벨", () => {
  const all = [item(1, { level: 650 }), item(2, { level: 750 }), item(3, { level: null }), item(4, { level: 650, active: false })];
  it("650 학생은 650 교재와 모든 레벨 교재만 (쓰지 않는 교재는 빼고)", () => {
    expect(itemsForLevels(all, [650]).map((i) => i.id)).toEqual([1, 3]);
  });
  it("속성반처럼 두 레벨이면 둘 다", () => {
    expect(itemsForLevels(all, [650, 850]).map((i) => i.id)).toEqual([1, 3]);
    expect(itemsForLevels(all, [750, 850]).map((i) => i.id)).toEqual([2, 3]);
  });
});

describe("기본 계좌", () => {
  it("설정의 계좌가 쓰는 중이면 그것", () => {
    expect(defaultAccount([LC, RC], { shipping_fee: 0, default_account_id: 2, notice: null })?.id).toBe(2);
  });
  it("설정이 비었거나 그 계좌를 안 쓰면 쓰는 중인 첫 계좌", () => {
    expect(defaultAccount([LC, RC], null)?.id).toBe(1);
    expect(defaultAccount([LC, { ...RC, active: false }], { shipping_fee: 0, default_account_id: 2, notice: null })?.id).toBe(1);
  });
  it("계좌가 하나도 없으면 null", () => {
    expect(defaultAccount([], null)).toBeNull();
  });
});

describe("합계와 계좌별 입금액 (DB 함수 create_textbook_order 와 같은 규칙)", () => {
  const settings = { shipping_fee: 3000, default_account_id: 1, notice: null };

  it("계좌가 하나면 교재 + 배송비가 한 줄", () => {
    const q = textbookQuote([item(1), item(2, { price: 6000 })], [LC], settings);
    expect(q).toMatchObject({ itemsTotal: 16000, shipping: 3000, total: 19000, missingAccount: false });
    expect(q.lines).toEqual([{ account: LC, amount: 19000 }]);
  });

  it("교재마다 계좌가 다르면 계좌별로 나누고 배송비는 기본 계좌로", () => {
    const q = textbookQuote([item(1, { account_id: 1 }), item(2, { price: 8000, account_id: 2 })], [LC, RC], settings);
    expect(q.lines).toEqual([
      { account: LC, amount: 13000 },
      { account: RC, amount: 8000 },
    ]);
  });

  it("쓰지 않는 계좌를 가리키는 교재는 기본 계좌로 간다", () => {
    const q = textbookQuote([item(1, { account_id: 2 })], [LC, { ...RC, active: false }], settings);
    expect(q.lines).toEqual([{ account: LC, amount: 13000 }]);
  });

  it("아무것도 안 고르면 배송비도 없다", () => {
    expect(textbookQuote([], [LC], settings)).toMatchObject({ total: 0, shipping: 0, lines: [] });
  });

  it("낼 돈이 있는데 계좌가 없으면 주문을 받을 수 없다", () => {
    expect(textbookQuote([item(1)], [], settings).missingAccount).toBe(true);
  });

  it("무료 교재만이면 계좌가 없어도 된다", () => {
    expect(textbookQuote([item(1, { price: 0 })], [], { shipping_fee: 0, default_account_id: null, notice: null }).missingAccount).toBe(false);
  });

  it("강사 화면 경고 — 쓰는 중인 계좌가 없어 학생이 주문할 수 없는 상태 (2026-10-07 학생 캡처)", () => {
    const fee = { shipping_fee: 4500, default_account_id: null, notice: null };
    // 교재 · 배송비는 있는데 계좌가 하나도 없다 — 학생 화면에 "입금 계좌가 아직 등록되지 않았어요"
    expect(textbookAccountMissing([item(1), item(2)], [], fee)).toBe(true);
    // 계좌를 '쓰지 않기' 로 둔 것뿐이어도 같다
    expect(textbookAccountMissing([item(1)], [{ ...LC, active: false }], fee)).toBe(true);
    // 계좌가 하나면 그것이 기본 계좌 — 기본 계좌를 따로 안 골라도 된다
    expect(textbookAccountMissing([item(1)], [LC], fee)).toBe(false);
    expect(textbookAccountMissing([item(1, { account_id: 2 })], [LC, { ...RC, active: false }], fee)).toBe(false);
    // 쓰는 중인 교재가 없거나(숨김) 낼 돈이 없으면 경고하지 않는다
    expect(textbookAccountMissing([], [], fee)).toBe(false);
    expect(textbookAccountMissing([item(1, { active: false })], [], fee)).toBe(false);
    expect(textbookAccountMissing([item(1, { price: 0 })], [], { ...fee, shipping_fee: 0 })).toBe(false);
    // 교재가 무료여도 배송비가 있으면 택배 주문은 막힌다
    expect(textbookAccountMissing([item(1, { price: 0 })], [], fee)).toBe(true);
  });

  it("현장수령은 배송비가 없다 — 계좌별 금액에서도 빠진다 (2026-10-07 Alan)", () => {
    const q = textbookQuote([item(1, { account_id: 1 }), item(2, { price: 8000, account_id: 2 })], [LC, RC], settings, { pickup: true });
    expect(q).toMatchObject({ itemsTotal: 18000, shipping: 0, total: 18000, missingAccount: false });
    expect(q.lines).toEqual([
      { account: LC, amount: 10000 },
      { account: RC, amount: 8000 },
    ]);
    // 택배는 그대로 배송비가 기본 계좌로
    expect(textbookQuote([item(1)], [LC], settings, { pickup: false }).total).toBe(13000);
  });
});

describe("주문 오류 문구", () => {
  it("DB 함수의 오류 이름을 학생 말로 바꾼다", () => {
    expect(textbookOrderError('duplicate')).toContain("이미 주문");
    expect(textbookOrderError("not_eligible")).toContain("불라방");
    expect(textbookOrderError("no_account")).toContain("계좌");
    expect(textbookOrderError("depositor")).toContain("입금자명");
    expect(textbookOrderError(undefined)).toContain("다시 시도");
  });

  it("현장수령 — 날짜 · 시각 · 받는 방법 (2026-10-07)", () => {
    expect(textbookOrderError("pickup_date")).toContain(`${PICKUP_DAYS_AHEAD}일`);
    expect(textbookOrderError("pickup_time")).toBe(
      "몇 시쯤은 월수금 수업일은 오전 9시 30분 ~ 오후 2시 30분 · 오후 6시 ~ 오후 8시 30분, 화목금 수업일은 오전 9시 30분 ~ 오후 2시 30분 사이에서 골라 주세요.",
    );
    expect(textbookOrderError("delivery")).toContain("받는 방법");
    // 서버 액션이 붙이는 것 (2026-10-26) — 수업이 없는 날 · 날을 읽지 못함. 이름이 다른 코드와 겹치지 않는다
    expect(textbookOrderError("pickup_no_class")).toBe("받으러 올 날짜는 수업이 있는 날 중에서 골라 주세요.");
    expect(textbookOrderError("pickup_days_error")).toBe("학원에서 받을 수 있는 날을 확인하지 못했어요. 잠시 뒤 다시 주문해 주세요.");
  });

  it("택배 배송지 — 상세 주소는 꼭 받는다 (2026-10-07 Alan) · 주소 칸 이름이 겹쳐도 각자 문구로", () => {
    expect(textbookOrderError("address_detail")).toBe("상세 주소(동 · 호수)를 적어 주세요. 그래야 교재를 보낼 수 있어요.");
    expect(textbookOrderError("address")).toBe("배송 주소를 확인해 주세요.");
  });

  it("배포 사이 함수 모양이 달라 생긴 오류는 칸 이름(p_address · p_delivery)에 속지 않는다", () => {
    const m = "Could not find the function public.create_textbook_order(p_address, p_address_detail, p_delivery, p_depositor) in the schema cache";
    expect(textbookOrderError(m)).toContain("다시 시도");
  });
});

// ─── 내 반 교재 (2026-10-02 Alan — "주5일은 4권이라서 4만원이고, 주3일과 주5일 60분이면 2권이야") ───
// 10월 편성 그대로 (CLAUDE.md 도메인 규칙 1 — 달이 바뀌면 과정 글자만 뒤집힌다):
//   650 10:00 = B 과정(월수금 RC · 화목금 LC) · 11:10 = A 과정(월수금 LC · 화목금 RC)
//   850 12:30 = B 과정(월수금 RC · 화목금 LC) · 13:50 = A 과정(월수금 LC · 화목금 RC)
describe("내 반 교재 — 시간 단위 반의 과목 × 과정에서 나온다", () => {
  const sec = (id: number, level: number | null, subject: string | null, book_set: string | null): BookSection => ({ id, level, subject, book_set });
  const S = new Map<number, BookSection>(
    [
      sec(101, 650, "rc", "B"), // 650 월수금 10:00~11:00
      sec(102, 650, "lc", "B"), // 650 화목금 10:00~11:00
      sec(103, 650, "lc", "A"), // 650 월수금 11:10~12:10
      sec(104, 650, "rc", "A"), // 650 화목금 11:10~12:10
      sec(105, 650, null, null), // 650 월수금 10:00~12:10 (묶음)
      sec(106, 650, null, null), // 650 화목금 10:00~12:10 (묶음)
      sec(201, 850, "rc", "B"), // 850 월수금 12:30~13:40
      sec(202, 850, "lc", "B"), // 850 화목금 12:30~13:40
      sec(203, 850, "lc", "A"), // 850 월수금 13:50~15:00
      sec(204, 850, "rc", "A"), // 850 화목금 13:50~15:00
      sec(501, 850, null, null), // 850 2주완성 월수금 12:30~15:00 (그릇 반 — 과정 · 과목 없음)
      sec(502, 850, null, null), // 850 2주완성 화목금 12:30~15:00
      sec(301, 650, null, null), // 스파르타 650 월수금 10:00~13:40
      sec(302, 650, null, null), // 스파르타 650 화목금 10:00~13:40
      sec(401, 650, null, "A"), // 방학달 통짜 120분 — 두 과목을 이어 들어 과목 칸이 비어 있다
    ].map((s) => [s.id, s]),
  );
  const I = new Map<number, number[]>([
    [105, [101, 103]],
    [106, [102, 104]],
    [301, [101, 103, 201]],
    [302, [102, 104, 202]],
    [501, [201, 203]],
    [502, [202, 204]],
  ]);
  const books = (direct: number[], includes = I) => booksForSections(direct, includes, S);
  const labels = (direct: number[]) => books(direct).keys.map(bookLabel);

  it("주5일 120분 = 4권 (월수금 · 화목금 × 두 시간)", () => {
    expect(labels([105, 106])).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정"]);
    expect(books([105, 106]).unknown).toBe(false);
  });

  it("주3일 120분 = 2권 — 두 시간의 과정이 다르다", () => {
    expect(labels([105])).toEqual(["650 LC A과정", "650 RC B과정"]);
    expect(labels([106])).toEqual(["650 LC B과정", "650 RC A과정"]);
  });

  it("주5일 60분 = 2권 — 같은 시간, 같은 과정의 RC · LC", () => {
    expect(labels([101, 102])).toEqual(["650 LC B과정", "650 RC B과정"]);
    expect(labels([103, 104])).toEqual(["650 LC A과정", "650 RC A과정"]);
  });

  it("주3일 60분(단과)은 그 시간 한 권", () => {
    expect(labels([101])).toEqual(["650 RC B과정"]);
  });

  it("속성반은 함께 듣는 850 시간 교재까지 — 650 네 권 + 850 두 권", () => {
    expect(labels([301, 302])).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정", "850 LC B과정", "850 RC B과정"]);
  });

  it("850 2주완성 주5일 = 850 네 권 — 품은 850 시간 단위 반의 교재 (2026-10-05 Alan \"교재는 4권이야\")", () => {
    expect(labels([501, 502])).toEqual(["850 LC A과정", "850 LC B과정", "850 RC A과정", "850 RC B과정"]);
    expect(books([501, 502]).unknown).toBe(false);
    // 한 트랙만이면 그 트랙의 두 시간 — 2권
    expect(labels([501])).toEqual(["850 LC A과정", "850 RC B과정"]);
  });

  it("같은 교재는 한 번만 센다 (묶음 반과 그 안의 시간 단위 반이 함께 배정돼 있어도)", () => {
    expect(labels([105, 101, 103])).toEqual(["650 LC A과정", "650 RC B과정"]);
  });

  it("과목 · 과정이 빈 반은 짐작하지 않는다 — 방학달 통짜 반 · 품은 반을 못 읽은 묶음 반", () => {
    expect(books([401])).toEqual({ keys: [], unknown: true, clash: false });
    // 품는 관계를 읽지 못하면 묶음 반이 그대로 남는다 → 정하지 않는다 (60분 반은 그대로 센다)
    expect(books([105, 101], new Map())).toEqual({ keys: [{ level: 650, subject: "rc", set: "B" }], unknown: true, clash: false });
    expect(books([999]).unknown).toBe(true);
  });
});

describe("교재비 안내 — 등록 교재 · 지난 주문 · 계좌", () => {
  // 마이그레이션 20261002233000 이 넣는 처음 값과 같은 꼴: 레벨마다 LC A · LC B · RC A · RC B, 권당 10,000원
  const seeded: TextbookItem[] = [650, 750, 850].flatMap((level, li) =>
    (["lc", "rc"] as const).flatMap((subject, si) =>
      (["A", "B"] as const).map((set, bi) => {
        const id = li * 4 + si * 2 + bi + 1;
        return item(id, { name: `${level} ${subject.toUpperCase()} ${set}과정`, level, subject, book_set: set, price: 10000, sort_order: id });
      }),
    ),
  );
  // 저장소가 공개라 실제 계좌번호를 적지 않는다
  const ACC: TextbookAccount = { id: 7, bank_name: "하나은행", account_no: "000-000000-00000", holder: "이영수", label: null, active: true, sort_order: 0 };
  const settings = { shipping_fee: 4500, default_account_id: null, notice: null };
  const key = (level: number, subject: "lc" | "rc", set: "A" | "B") => ({ level, subject, set });
  const week5 = { keys: [key(650, "lc", "A"), key(650, "lc", "B"), key(650, "rc", "A"), key(650, "rc", "B")], unknown: false };

  it("주5일 = 4권 40,000원 + 배송비 4,500원", () => {
    const g = textbookGuide({ books: week5, items: seeded, accounts: [ACC], settings });
    expect(g.picked.map((i) => i.name)).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정"]);
    expect(g.quote).toMatchObject({ itemsTotal: 40000, shipping: 4500, total: 44500 });
    expect(guideReady(g)).toBe(true);
  });

  it("주3일 · 주5일 60분 = 2권 20,000원 + 배송비", () => {
    const g = textbookGuide({ books: { keys: [key(650, "lc", "A"), key(650, "rc", "B")], unknown: false }, items: seeded, accounts: [ACC], settings });
    expect(g.quote).toMatchObject({ itemsTotal: 20000, total: 24500 });
  });

  it("달이 바뀌면 지난 주문과 상관없이 내 반 교재 전부다 (2026-11-30 Alan — 한 번 더 듣는 학생)", () => {
    // 지난 달에 같은 네 권을 샀어도 이번 달 주5일은 네 권 그대로 — 예전에는 빼서 주문할 책이 없었다
    const again = textbookGuide({ books: week5, items: seeded, accounts: [ACC], settings });
    expect(again.picked).toHaveLength(4);
    expect(guideReady(again)).toBe(true);
    expect(again).not.toHaveProperty("owned");
  });

  it("강사가 아직 등록하지 않은 교재 · 정하지 못한 반 · 계좌가 없으면 안내를 보내지 않는다", () => {
    const noRcB = seeded.map((i) => (i.id === 4 ? { ...i, active: false } : i));
    const g1 = textbookGuide({ books: week5, items: noRcB, accounts: [ACC], settings });
    expect(itemsForBooks(noRcB, week5.keys).missing).toEqual([key(650, "rc", "B")]);
    expect(guideReady(g1)).toBe(false);
    expect(guideReady(textbookGuide({ books: { ...week5, unknown: true }, items: seeded, accounts: [ACC], settings }))).toBe(false);
    expect(guideReady(textbookGuide({ books: week5, items: seeded, accounts: [], settings }))).toBe(false);
  });

  it("과목 · 과정을 안 고른 교재(학생이 직접 고르는 것)는 내 반 교재에 들지 않는다", () => {
    const vocab = item(99, { name: "단어장", level: null, price: 8000 });
    expect(itemsForBooks([...seeded, vocab], week5.keys).items.map((i) => i.id)).not.toContain(99);
  });

  it("안내 글 — 권수 · 금액 · 계좌를 적고 알림함 길이(제목 80 · 본문 1,000자)를 넘지 않는다", () => {
    const g = textbookGuide({ books: week5, items: seeded, accounts: [ACC], settings });
    const n = textbookNotice(10, g)!;
    expect(n).toMatchObject({ month: 10, itemsTotal: 40000, shipping: 4500, total: 44500, pickupTotal: 40000 });
    expect(n.pay).toEqual([{ bank: "하나은행", accountNo: "000-000000-00000", holder: "이영수", label: null, amount: 44500, pickupAmount: 40000 }]);

    const m = textbookNoticeMessage(n);
    expect(m.title).toBe("10월 불라방 교재비 안내");
    expect(m.body).toContain("교재 4권 · 40,000원");
    expect(m.body).toContain("택배: 배송비 4,500원 · 합계 44,500원");
    // 현장수령은 배송비가 없다 (2026-10-07 Alan) — 받는 방법은 주문할 때 고르니 둘 다 적는다
    expect(m.body).toContain("현장수령: 배송비 없이 합계 40,000원");
    expect(m.body).toContain("하나은행 000-000000-00000 · 예금주 이영수 · 택배 44,500원 · 현장수령 40,000원");
    expect(m.body).toContain("받으러 올 날짜와 시각");
    // 학원에서 받는 곳 (2026-10-26 Alan) — 첫 줄과 마지막 안내에
    expect(m.body).toContain(`${PICKUP_PLACE}에서 직접 받아요`);
    expect(m.body).toContain(`${PICKUP_PLACE}에서 건네 드려요`);

    // 가장 긴 경우 — 속성반 8권 + 계좌 둘
    const two = { ...ACC, id: 8, label: "배송비", account_no: "111-111111-11111" };
    const long = textbookNoticeMessage({ ...n, books: Array.from({ length: 8 }, (_, i) => `아주 긴 교재 이름을 적은 경우 ${i + 1}권째 교재`), pay: [n.pay[0], { ...n.pay[0], label: two.label, accountNo: two.account_no }] });
    expect(long.title.length).toBeLessThanOrEqual(80);
    expect(long.body.length).toBeLessThanOrEqual(1000);
    expect(long.body).toContain("[배송비]");
    expect(long.body).toContain("이미 가진 교재가 있으면 주문하기 전에 선생님께 말씀해 주세요");
  });

  it("배송비가 0 이면 금액이 하나뿐이다 — 택배 · 현장수령을 나눠 적지 않는다", () => {
    const g = textbookGuide({ books: week5, items: seeded, accounts: [ACC], settings: { ...settings, shipping_fee: 0 } });
    const n = textbookNotice(10, g)!;
    expect(n).toMatchObject({ shipping: 0, total: 40000, pickupTotal: 40000 });
    const m = textbookNoticeMessage(n);
    expect(m.body).toContain("합계 40,000원");
    expect(m.body).not.toContain("택배:");
    expect(m.body).toContain("하나은행 000-000000-00000 · 예금주 이영수 · 40,000원");
  });

  it("보낼 수 없는 안내는 만들지 않는다", () => {
    expect(textbookNotice(10, textbookGuide({ books: week5, items: seeded, accounts: [], settings }))).toBeNull();
  });
});

describe("주문 화면의 교재 — 내 반 교재 그대로, 고르는 칸 없음 (2026-10-27 Alan \"이제는 자동시스템이니 선택할 수 없게\")", () => {
  const books = [
    item(1, { name: "650 LC A과정", subject: "lc", book_set: "A" }),
    item(2, { name: "650 RC B과정", subject: "rc", book_set: "B" }),
  ];
  // 같은 레벨의 다른 과정 교재 · 시간을 안 정한 교재 — 학생이 고르던 것들
  const otherSet = item(3, { name: "650 LC B과정", subject: "lc", book_set: "B" });
  const vocab = item(4, { name: "단어장", level: null, price: 8000 });
  const levelItems = [...books, otherSet, vocab];
  const keys = [
    { level: 650, subject: "lc" as const, set: "A" as const },
    { level: 650, subject: "rc" as const, set: "B" as const },
  ];
  const guide = (unknown = false, items = levelItems) => textbookGuide({ books: { keys, unknown }, items, accounts: [LC], settings: null });

  it("내 반 교재만 — 같은 레벨의 다른 과정 교재 · 시간을 안 정한 교재는 나오지 않는다", () => {
    expect(orderPlan(guide())).toEqual({ locked: true, items: books, note: "내 반에 맞춰 정해진 교재 2권이에요." });
  });

  it("2026-12-08 내 반 교재가 하나라도 등록되지 않았으면 주문하지 않는다 — 등록된 것만 받으면 빠진 책을 그 달에 더 주문할 수 없다", () => {
    expect(orderPlan(guide(false, [books[0], vocab]))).toEqual({
      locked: true,
      items: [],
      note: "강사님이 아직 내 반 교재(650 RC B과정)를 등록하지 않았어요. 내 반 교재가 모두 등록되면 여기에서 한 번에 주문할 수 있어요.",
    });
    expect(orderPlan(guide(false, [vocab]))).toEqual({
      locked: true,
      items: [],
      note: "강사님이 아직 내 반 교재(650 LC A과정 · 650 RC B과정)를 등록하지 않았어요. 내 반 교재가 모두 등록되면 여기에서 한 번에 주문할 수 있어요.",
    });
  });

  it("2026-12-08 내 반 교재를 정하지 못한 달은 학생이 고르지 않고 주문하지 않는다 — 늘 반 편성에서 정한다 (Alan \"반편성에 항상 기반을 둬서\")", () => {
    expect(orderPlan(guide(true))).toEqual({
      locked: true,
      items: [],
      note: "내 반 교재를 아직 정하지 못했어요. 강사님이 반 편성(시간표의 과목 · 과정)을 마치면 여기에서 주문할 수 있어요.",
    });
    expect(orderPlan(textbookGuide({ books: { keys: [], unknown: false }, items: levelItems, accounts: [LC], settings: null })).items).toEqual([]);
  });

  it("서버 액션의 대조 — 화면이 보낸 교재가 그 달 주문할 교재와 똑같아야 한다 (순서 · 겹침은 보지 않는다)", () => {
    expect(sameOrderItems([2, 1], books)).toBe(true);
    expect(sameOrderItems([1, 2, 2], books)).toBe(true);
    expect(sameOrderItems([1], books)).toBe(false);
    expect(sameOrderItems([1, 2, 3], books)).toBe(false);
    expect(sameOrderItems([1, 3], books)).toBe(false);
  });

  it("화면과 서버 액션이 같은 계산을 쓰고, 체크 칸은 내 반 교재를 정하지 못한 달에만 있다", () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    const form = read("src/app/my/textbook/TextbookForm.tsx");
    const page = read("src/app/my/textbook/page.tsx");
    const src = read("src/app/my/textbook/actions.ts");
    const body = src.slice(src.indexOf("export async function submitTextbookOrder"), src.indexOf("export async function cancelTextbookOrder"));
    // 주문할 교재는 한 함수가 정한다 — 화면과 서버 액션이 따로 계산하면 갈라진다
    expect(page).toContain("orderTermsOf(supabase, orders, myOrders, catalog)");
    expect(body).toContain("orderTermsOf(supabase, orders, myOrders, catalog)");
    // 내 반 교재 칸 — 숨은 값만 있고 체크 칸이 없다
    const locked = form.slice(form.indexOf("{term.locked ? ("), form.indexOf('<legend className="label">교재 고르기</legend>'));
    expect(locked).toContain('<input type="hidden" name="item_id" value={i.id} />');
    expect(locked).not.toContain('type="checkbox"');
    expect(form).toContain("const chosen = term?.locked ? term.items : (term?.items ?? []).filter((i) => picked.has(i.id));");
    // 서버는 다시 계산한 교재와 다르면 받지 않고, 같으면 그 교재로 주문한다
    expect(body).toContain('if (plan.locked && plan.items.length === 0) return { error: textbookOrderError("nothing_to_order"), values };');
    expect(body).toMatch(/if \(plan\.locked && !sameOrderItems\(itemIds, plan\.items\)\) \{\s*\/\/[^\n]*\n\s*revalidatePath\("\/my\/textbook"\);\s*return \{ error: textbookOrderError\("items_changed"\), values \};/);
    expect(body).toContain("p_item_ids: plan.locked ? plan.items.map((i) => i.id) : itemIds,");
    // 계산은 주문 함수를 부르기 전에
    expect(body.indexOf("orderTermsOf(")).toBeLessThan(body.indexOf('supabase.rpc("create_textbook_order"'));
    expect(textbookOrderError("items_changed")).toBe("내 반 교재가 바뀌었어요. 바뀐 교재를 확인하고 다시 주문해 주세요.");
    expect(textbookOrderError("nothing_to_order")).toBe("새로 주문할 교재가 없어요.");
  });
});

describe("주문 단계 — 강사 금액확인 → 조교 배송완료 → 학생 배송확인 · 배송시작 (2026-10-02 Alan)", () => {
  it("학생 화면은 주문완료 → 배송확인 → 배송시작, 취소는 단계가 없다", () => {
    expect(["requested", "confirmed", "shipped"].map((s) => TEXTBOOK_STATUS[s].label)).toEqual(["주문완료", "배송확인", "배송시작"]);
    expect(["requested", "confirmed", "shipped", "cancelled"].map(orderStepIndex)).toEqual([0, 1, 2, -1]);
    expect(TEXTBOOK_STATUS.shipped.hint).toContain("배송완료");
  });

  it("강사 · 조교 화면은 하는 일의 이름으로 — 금액확인 전 · 배송 대기 · 배송완료", () => {
    expect(TEXTBOOK_ADMIN_STATUS).toEqual({ requested: "금액확인 전", confirmed: "배송 대기", shipped: "배송완료", cancelled: "취소" });
  });
});

describe("현장수령 — 받는 방법 · 날짜 · 시각 · 상태 이름 (2026-10-07 Alan)", () => {
  it("받는 방법은 택배 · 현장수령 둘 — DB check 와 같은 값", () => {
    expect(DELIVERY_LABEL).toEqual({ parcel: "택배", pickup: "현장수령" });
  });

  // 2026-10-26 Alan — "월수금은 9:30-15:00 & 18-21시 선택가능하고 화목금은 9:30-15:00 까지 만" (날은 반 편성 달력대로) →
  // 2026-10-27 Alan — "화목금에서 3시에 퇴근이고, 월수금에서 9시에 퇴근이야. 즉, 3시와 9시는 없애줘".
  // 2026-10-07 ~ 10-26 은 날과 상관없이 오전 10시 ~ 밤 8시였다
  it("몇 시쯤 — 월수금 수업일은 9:30 ~ 14:30 · 18:00 ~ 20:30, 화목금 수업일은 9:30 ~ 14:30 (30분 간격 · 3시 · 9시는 퇴근)", () => {
    const mwf = pickupTimesFor("mwf");
    const ttf = pickupTimesFor("ttf");
    expect(ttf).toEqual(["09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30"]);
    expect(mwf).toEqual([...ttf, "18:00", "18:30", "19:00", "19:30", "20:00", "20:30"]);
    // 퇴근 시각(3시 · 9시)은 어느 날에도 고르지 않는다
    for (const list of [mwf, ttf]) for (const t of ["15:00", "21:00"]) expect(list).not.toContain(t);
    // 낮과 저녁 사이 · 범위 밖은 없다
    for (const t of ["09:00", "15:30", "16:00", "17:30", "21:30"]) expect(mwf).not.toContain(t);
    for (const t of ["15:30", "18:00", "20:30"]) expect(ttf).not.toContain(t);
    for (const list of [mwf, ttf]) expect(new Set(list).size).toBe(list.length);
    expect(Object.keys(PICKUP_TIME_RANGES).sort()).toEqual(["mwf", "ttf"]);
  });

  it("그 날 받을 수 있는 때를 사람 말로 · 고른 날에 없는 시각이면 그 날 범위로 돌려보낸다", () => {
    expect(pickupRangeLabel("mwf")).toBe("오전 9시 30분 ~ 오후 2시 30분 · 오후 6시 ~ 오후 8시 30분");
    expect(pickupRangeLabel("ttf")).toBe("오전 9시 30분 ~ 오후 2시 30분");
    expect(pickupTimeError({ date: "2026-10-27", track: "ttf" })).toBe("10월 27일 (화)에는 오전 9시 30분 ~ 오후 2시 30분 사이에서 골라 주세요.");
  });

  it("받을 수 있는 날 — DB 줄을 날짜순으로, 모르는 트랙 · 틀린 날짜는 뺀다", () => {
    expect(
      pickupDaysFrom([
        { pickup_date: "2026-10-30", track: "mwf" },
        { pickup_date: "2026-10-27", track: "ttf" },
        { pickup_date: "2026-10-28", track: "weekend" },
        { pickup_date: "언젠가", track: "mwf" },
      ]),
    ).toEqual([
      { date: "2026-10-27", track: "ttf" },
      { date: "2026-10-30", track: "mwf" },
    ]);
    expect(pickupDaysFrom([])).toEqual([]);
  });

  it("날짜 · 시각을 사람 말로 — 요일까지 (DB time 의 초는 떼고)", () => {
    expect(pickupDateLabel("2026-10-12")).toBe("10월 12일 (월)");
    expect(pickupDateLabel("2026-10-18")).toBe("10월 18일 (일)");
    expect(pickupTimeLabel("09:00")).toBe("오전 9시");
    expect(pickupTimeLabel("12:00")).toBe("오후 12시");
    expect(pickupTimeLabel("14:30:00")).toBe("오후 2시 30분");
    expect(pickupTimeLabel("22:00")).toBe("오후 10시");
    expect(pickupLabel("2026-10-12", "14:00:00")).toBe("10월 12일 (월) 오후 2시쯤");
  });

  it("학생 화면은 주문완료 → 입금확인 → 수령완료 — 보내지 않으니 '배송' 이라고 부르지 않는다", () => {
    expect(["requested", "confirmed", "shipped"].map((s) => TEXTBOOK_PICKUP_STATUS[s].label)).toEqual(["주문완료", "입금확인", "수령완료"]);
    expect(textbookStatus("confirmed", true).label).toBe("입금확인");
    expect(textbookStatus("confirmed", false).label).toBe("배송확인");
    expect(Object.values(TEXTBOOK_PICKUP_STATUS).some((s) => s.label.includes("배송"))).toBe(false);
  });

  it("강사 · 조교 화면은 금액확인 전 · 수령 대기 · 수령완료", () => {
    expect(TEXTBOOK_PICKUP_ADMIN_STATUS).toEqual({ requested: "금액확인 전", confirmed: "수령 대기", shipped: "수령완료", cancelled: "취소" });
    expect(textbookAdminStatus("shipped", true)).toBe("수령완료");
    expect(textbookAdminStatus("shipped", false)).toBe("배송완료");
  });

  it("받는 곳은 YBM 어학원 3층 303호 — 1층 데스크가 아니다 (2026-10-26 Alan)", () => {
    expect(PICKUP_PLACE).toBe("YBM 어학원 3층 303호");
    expect(TEXTBOOK_PICKUP_STATUS.confirmed.hint).toBe("금액이 확인됐어요. 고른 날짜에 YBM 어학원 3층 303호에서 받아 가세요");
    expect(Object.values(TEXTBOOK_PICKUP_STATUS).some((s) => s.hint.includes("데스크"))).toBe(false);
  });

  it("금액이 확인되면 학생 안내에 받으러 올 날짜 · 시각을 그대로 적는다", () => {
    const o = { status: "confirmed", delivery_method: "pickup", pickup_date: "2026-10-12", pickup_time: "14:00:00" };
    expect(orderHint(o)).toBe("금액이 확인됐어요. 10월 12일 (월) 오후 2시쯤 YBM 어학원 3층 303호에서 받아 가세요");
    expect(orderHint({ ...o, status: "requested" })).toBe(TEXTBOOK_PICKUP_STATUS.requested.hint);
    expect(orderHint({ status: "confirmed", delivery_method: "parcel" })).toBe(TEXTBOOK_STATUS.confirmed.hint);
    // 예전 주문(칸이 없던 때)은 택배다
    expect(orderHint({ status: "shipped" })).toBe(TEXTBOOK_STATUS.shipped.hint);
  });

  // 앱과 DB 함수가 같은 규칙이어야 화면의 금액 · 날짜 범위와 주문이 어긋나지 않는다 (마이그레이션 20261007110000 → 마지막 정의)
  it("DB 함수와 같은 규칙 — 배송비 0 · 날짜 범위 · 받는 방법 값", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261007110000_textbook_pickup.sql"), "utf8");
    expect(sql).toContain(`check (delivery_method in (${Object.keys(DELIVERY_LABEL).map((k) => `'${k}'`).join(", ")}))`);
    const fn = lastOrderFunction();
    expect(fn).toContain(`p_pickup_date > v_today + ${PICKUP_DAYS_AHEAD}`);
    expect(fn).toContain("v_ship := case when v_method = 'pickup' then 0 else coalesce(v_ship, 0) end;");
    // 예전 9개 인자 호출(옛 앱 · 택배)이 그대로 되도록 새 인자에는 기본값이 있다
    expect(fn).toMatch(/p_delivery\s+text default 'parcel'/);
    expect(fn).toMatch(/p_pickup_date\s+date default null/);
    expect(fn).toMatch(/p_pickup_time\s+time default null/);
  });

  // 2026-10-27 Alan — "750 주5일 60분이야. 근데 교재신청에는 월수금으로 교재신청이 들어가있어" (대표 반 하나만 적었다)
  it("주문에 그 달 내 불라방 반 전부를 적는다 — 주5일이면 월수금 · 화목금 둘, 대표 반은 첫째", () => {
    const fn = lastOrderFunction();
    expect(fn).toMatch(/select coalesce\(array_agg\(e\.section_id order by \(s\.track = 'mwf'\) desc, s\.id\), '\{\}'\)\s+into v_sections/);
    expect(fn).toContain("v_section := v_sections[1];");
    expect(fn).toMatch(/user_id, section_id, section_ids, term_id,/);
    expect(fn).toMatch(/v_uid, v_section, v_sections, p_term_id,/);
    // 반을 고르는 조건은 예전 그대로 — 불라방 · 배정 살아 있음 · 등록 예비 · 수강 중 · 그 달 · 종강 전
    const pick = fn.slice(fn.indexOf("into v_sections"), fn.indexOf("v_section := v_sections[1];"));
    for (const cond of ["e.mode = 'live'", "e.status = 'active'", "o.status in ('preliminary', 'active')", "s.term_id = p_term_id", "v_today <= s.closes_at"]) {
      expect(pick).toContain(cond);
    }
    // 이미 들어온 주문은 대표 반이 지금 배정에 있을 때만 그 달 불라방 배정 전부로 채운다
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261027100000_textbook_order_sections.sql"), "utf8");
    expect(sql).toContain("add column if not exists section_ids bigint[] not null default '{}'");
    expect(sql).toContain("having bool_or(e.section_id = t.section_id)),");
    expect(sql).toContain("array[t.section_id])");
  });

  // 받을 수 있는 날은 반 편성 달력의 수업일 (2026-10-26 Alan "반 편성 달력대로", 마이그레이션 20261026100000)
  it("받을 수 있는 날 함수 — 오늘부터 60일 안의 수업일 · 트랙만 준다 · 겹치면 월수금 · 비로그인은 못 부른다", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261026100000_textbook_pickup_days.sql"), "utf8");
    expect(sql).toContain("returns table (pickup_date date, track text)");
    expect(sql).toMatch(/security definer\s+set search_path = ''/);
    expect(sql).toContain(`where d.date between private.today_kst() and private.today_kst() + ${PICKUP_DAYS_AHEAD}`);
    expect(sql).toContain("case when bool_or(d.track = 'mwf') then 'mwf' else 'ttf' end");
    expect(sql).toContain("revoke all on function public.textbook_pickup_days() from public, anon;");
    expect(sql).toContain("grant execute on function public.textbook_pickup_days() to authenticated;");
  });

  it("서버 액션 — 그 날이 수업일인지 · 그 날 시각인지를 로그인한 사람의 세션으로 다시 본다 · 못 읽으면 현장수령을 받지 않는다", () => {
    const src = readFileSync(join(process.cwd(), "src/app/my/textbook/actions.ts"), "utf8");
    const body = src.slice(src.indexOf("export async function submitTextbookOrder"), src.indexOf("export async function cancelTextbookOrder"));
    expect(body).toContain('pickup ? supabase.rpc("textbook_pickup_days") : null,');
    expect(body).toContain('if (pickupDayRows.error) return { error: textbookOrderError("pickup_days_error"), values };');
    expect(body).toContain('if (!day) return { error: textbookOrderError("pickup_no_class"), values };');
    expect(body).toContain("if (!pickupTimesFor(day.track).includes(values.pickup_time)) return { error: pickupTimeError(day), values };");
    // 세션 클라이언트로 — 수업일 검사는 서버 전용 열쇠로 하지 않는다
    expect(body.indexOf("const supabase = await createClient();")).toBeLessThan(body.indexOf('supabase.rpc("textbook_pickup_days")'));
    expect(body).not.toMatch(/createAdminClient\(\)\.rpc\("textbook_pickup_days"/);
    // 화면도 같은 함수로 날짜를 받는다
    const page = readFileSync(join(process.cwd(), "src/app/my/textbook/page.tsx"), "utf8");
    expect(page).toContain('supabase.rpc("textbook_pickup_days")');
  });
});

describe("2026-12-08 1월 방학 반별 교재 — 반 편성대로 (Alan \"교재권수는 평달규칙대로 … 850반은 A과정만, 월수금 RC, 화목금은 LC\")", () => {
  // 1월 시간표 모양: 850 80분 한 시간(월수금 RC A · 화목금 LC A), 650 두 시간 + 한달완성, 650+750 합반 속성반(겹치는 650 · 750 시간을 품는다)
  const S = new Map<number, BookSection>([
    [1, { id: 1, level: 850, subject: "rc", book_set: "A" }], // 850 월수금 15:40~17:00
    [2, { id: 2, level: 850, subject: "lc", book_set: "A" }], // 850 화목금 15:40~17:00
    [11, { id: 11, level: 650, subject: "rc", book_set: "A" }], // 650 월수금 12:30
    [12, { id: 12, level: 650, subject: "lc", book_set: "B" }], // 650 월수금 13:40
    [13, { id: 13, level: 650, subject: null, book_set: null }], // 650 월수금 12:30~14:40 한달완성
    [21, { id: 21, level: 750, subject: "rc", book_set: "A" }], // 750 월수금 12:30
    [22, { id: 22, level: 750, subject: "lc", book_set: "B" }], // 750 월수금 13:40
    [30, { id: 30, level: 650, subject: null, book_set: null }], // 650+750 합반 속성반 월수금
    [40, { id: 40, level: 750, subject: null, book_set: null }], // 품은 반이 없는 속성반 (시간이 안 겹침)
  ]);
  const includes = new Map<number, number[]>([
    [13, [11, 12]],
    [30, [11, 12, 21, 22]],
  ]);
  const books = (level: number) =>
    (["lc", "rc"] as const).flatMap((subject) => (["A", "B"] as const).map((set, i) => item(level * 10 + i + (subject === "rc" ? 2 : 0), { level, subject, book_set: set, name: `${level} ${subject} ${set}` })));
  const items = [...books(650), ...books(750), ...books(850)];

  it("850 오후반 — 월수금 RC A과정 · 화목금 LC A과정 (주5일이면 둘 다)", () => {
    const [mwf, ttf] = classBookCheck([1, 2], includes, S, items);
    expect(mwf.keys.map(bookLabel)).toEqual(["850 RC A과정"]);
    expect(ttf.keys.map(bookLabel)).toEqual(["850 LC A과정"]);
    expect(booksForSections([1, 2], includes, S).keys.map(bookLabel)).toEqual(["850 LC A과정", "850 RC A과정"]);
  });

  it("한달완성은 품은 두 시간의 교재 · 합반 속성반은 품은 650 · 750 시간의 교재 (평달 속성반과 같은 규칙)", () => {
    const [pack, combo] = classBookCheck([13, 30], includes, S, items);
    expect(pack.keys.map(bookLabel)).toEqual(["650 LC B과정", "650 RC A과정"]);
    expect(combo.keys.map(bookLabel)).toEqual(["650 LC B과정", "650 RC A과정", "750 LC B과정", "750 RC A과정"]);
    expect(combo.unknown).toBe(false);
  });

  it("정하지 못한 반 · 등록 안 된 교재는 점검에 드러난다 — 그 반 학생은 주문하지 못한다 (orderPlan)", () => {
    const [orphan] = classBookCheck([40], includes, S, items);
    expect(orphan.unknown).toBe(true);
    const [mwf] = classBookCheck([1], includes, S, items.filter((i) => !(i.level === 850 && i.subject === "rc")));
    expect(mwf.missing.map(bookLabel)).toEqual(["850 RC A과정"]);
    expect(orderPlan(textbookGuide({ books: { keys: mwf.keys, unknown: false }, items: items.filter((i) => !(i.level === 850 && i.subject === "rc")), accounts: [LC], settings: null })).items).toEqual([]);
  });

  it("교재 · 입금 계좌 설정이 학생 주문과 같은 계산으로 반별 교재를 그린다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/admin/textbook-orders/setup/page.tsx"), "utf8");
    expect(page).toContain("await bookSectionsOf(supabase, direct)");
    expect(page).toContain("classBookCheck(");
    expect(page).toMatch(/\.gte\("closes_at", todayKST\(\)\)\s*\.neq\("status", "draft"\)/);
    // 속성반은 월수금 · 화목금 두 반을 한 줄(주5일)로 묶고 쌤들이 부르는 이름으로 적는다 (2026-12-30)
    expect(page).toContain("lead.map(groupOf)");
    expect(page).toContain("vacationSpartaName(x.course, x.term?.month) ?? x.course?.name");
  });
});

/**
 * 2026-12-30 쌤들 표 (Alan — 불라방 교재를 보내려다 "스파르타 반 책이 잘못 되있어서요 … 이렇게 다 맞춰줘"):
 *   650 스파르타(650반 + 750반) = 650 rc, lc A, B + 750 rc, lc A, B (8권)
 *   750 스파르타(650반 + 850반) = 650 rc, lc A, B + 850 rc, lc 각각 1권 (650 4권 + 850 2권)
 *   850 스파르타(750반 + 850반) = 750 rc, lc A, B + 850 rc, lc 각각 1권 (750 4권 + 850 2권)
 * 교재 규칙(반이 품는 시간의 과목 × 과정)은 그대로다 — **맞는 속성반에 주5일로 배정되면 이 표가 그대로 나온다**는 것을 못박는다.
 * 품는 관계는 1월 시간표 모양의 작은 DB 에서 실제 `term_section_includes` 가 돌려준 값이다 (합반은 오전 650 · 오후 750, 스파르타는 겹치는 시간 반 + 850 15:40).
 */
describe("2026-12-30 1월 속성반 교재 — 쌤들 표 그대로 (주5일 = 월수금 + 화목금 두 반)", () => {
  // id: 월수금 1xx · 화목금 2xx. 650 · 750 은 첫 시간 A · 둘째 시간 B, 과목은 평달 배치(650 월수금 첫 시간 RC · 750 월수금 첫 시간 LC), 850 은 A (월수금 RC · 화목금 LC)
  // 시간 반의 시간대 — id 끝 두 자리 (01 · 02 오전, 03 · 04 · 13 · 14 오후, 05 · 06 · 15 · 16 저녁, 21 = 850)
  const TIME: Record<number, string> = { 1: "10:00~11:00", 2: "11:10~12:10", 3: "12:30~13:30", 4: "13:40~14:40", 5: "18:30~19:30", 6: "19:40~20:40", 13: "12:30~13:30", 14: "13:40~14:40", 15: "18:30~19:30", 16: "19:40~20:40", 21: "15:40~17:00" };
  const trackOf = (id: number) => (id < 200 ? "mwf" : "ttf");
  const hour = (id: number, level: number, subject: "lc" | "rc", book_set: "A" | "B"): [number, BookSection] => [id, { id, level, subject, book_set, track: trackOf(id), time_block: TIME[id % 100] }];
  const box = (id: number, level: number): [number, BookSection] => [id, { id, level, subject: null, book_set: null, track: trackOf(id), time_block: null }];
  const S = new Map<number, BookSection>([
    hour(101, 650, "rc", "A"), hour(102, 650, "lc", "B"), hour(103, 650, "rc", "A"), hour(104, 650, "lc", "B"), hour(105, 650, "rc", "A"), hour(106, 650, "lc", "B"),
    hour(201, 650, "lc", "A"), hour(202, 650, "rc", "B"), hour(203, 650, "lc", "A"), hour(204, 650, "rc", "B"), hour(205, 650, "lc", "A"), hour(206, 650, "rc", "B"),
    hour(113, 750, "lc", "A"), hour(114, 750, "rc", "B"), hour(115, 750, "lc", "A"), hour(116, 750, "rc", "B"),
    hour(213, 750, "rc", "A"), hour(214, 750, "lc", "B"), hour(215, 750, "rc", "A"), hour(216, 750, "lc", "B"),
    hour(121, 850, "rc", "A"), hour(221, 850, "lc", "A"),
    box(131, 650), box(231, 650), // 합반 10:00~14:40
    box(141, 650), box(241, 650), box(142, 650), box(242, 650), // 스파르타 650+ 12:30~17:00 · 15:40~20:40
    box(151, 750), box(251, 750), box(152, 750), box(252, 750), // 스파르타 750+ 12:30~17:00 · 15:40~20:40
  ]);
  const includes = new Map<number, number[]>([
    [131, [101, 102, 113, 114]], [231, [201, 202, 213, 214]],
    [141, [103, 104, 121]], [241, [203, 204, 221]], [142, [121, 105, 106]], [242, [221, 205, 206]],
    [151, [113, 114, 121]], [251, [213, 214, 221]], [152, [121, 115, 116]], [252, [221, 215, 216]],
  ]);
  const four = (level: number) => (["lc", "rc"] as const).flatMap((subject) => (["A", "B"] as const).map((set) => ({ level, subject, set })));
  const items = [
    ...[650, 750].flatMap((level) => four(level).map((k, i) => item(level * 10 + i, { level: k.level, subject: k.subject, book_set: k.set, name: `${k.level} ${k.subject} ${k.set}` }))),
    item(8501, { level: 850, subject: "lc", book_set: "A", name: "850 lc A" }),
    item(8502, { level: 850, subject: "rc", book_set: "A", name: "850 rc A" }),
  ];
  const labels = (ids: number[]) => classBookCheck([ids], includes, S, items)[0];

  it("650 스파르타(합반 650반 + 750반) 주5일 — 650 넷 + 750 넷 = 8권", () => {
    const row = labels([131, 231]);
    expect(row.keys.map(bookLabel)).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정", "750 LC A과정", "750 LC B과정", "750 RC A과정", "750 RC B과정"]);
    expect(row.unknown).toBe(false);
    expect(row.missing).toEqual([]);
  });

  it("750 스파르타(스파르타 650+ 강좌 = 650반 + 850반) 주5일 — 650 넷 + 850 둘 = 6권 (12:30~17:00 · 15:40~20:40 둘 다)", () => {
    for (const pair of [[141, 241], [142, 242]]) {
      expect(labels(pair).keys.map(bookLabel)).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정", "850 LC A과정", "850 RC A과정"]);
    }
  });

  it("850 스파르타(스파르타 750+ 강좌 = 750반 + 850반) 주5일 — 750 넷 + 850 둘 = 6권", () => {
    for (const pair of [[151, 251], [152, 252]]) {
      expect(labels(pair).keys.map(bookLabel)).toEqual(["750 LC A과정", "750 LC B과정", "750 RC A과정", "750 RC B과정", "850 LC A과정", "850 RC A과정"]);
    }
  });

  it("학생 주문도 같은 계산이다 — 주5일 750 스파르타 학생의 주문은 여섯 권 · 6만 원 (교재 한 권 만 원일 때)", () => {
    const g = textbookGuide({ books: booksForSections([141, 241], includes, S), items, accounts: [LC], settings: null });
    const plan = orderPlan(g);
    expect(plan.items.map((i) => i.name).sort()).toEqual(["650 lc A", "650 lc B", "650 rc A", "650 rc B", "850 lc A", "850 rc A"]);
    expect(plan.note).toBe("내 반에 맞춰 정해진 교재 6권이에요.");
  });

  it("속성반이 품는 시간 반에 직접 배정된 학생(시간을 하나씩 고른 수동 신청)도 같은 책이 나온다 — 합반 시간 여덟 반 = 8권", () => {
    const direct = [101, 102, 113, 114, 201, 202, 213, 214];
    expect(booksForSections(direct, includes, S).keys).toEqual(booksForSections([131, 231], includes, S).keys);
  });

  it("다른 속성반에 붙은 채 제 시간 반에도 배정된 학생 — 듣는 시간이 겹쳐(`clash`) 주문을 받지 않는다 (2026-12-30 Alan \"잘못들어가면 안되잖아\")", () => {
    // 캡처의 모양: 스파르타 750+ (750반 + 850반) 12:30~17:00 + 650 12:30 · 13:40 + 850 15:40 에 직접 배정 — 그대로 계산하면 두 반의 책이 다 나온다 (10권)
    const wrong = [151, 251, 103, 104, 203, 204, 121, 221];
    const books = booksForSections(wrong, includes, S);
    expect(books.keys).toHaveLength(10);
    expect(books.clash).toBe(true);
    const g = textbookGuide({ books, items, accounts: [LC], settings: null });
    const plan = orderPlan(g);
    expect(plan.items).toEqual([]);
    expect(plan.note).toContain("수업 시간이 서로 겹쳐서");
    // 교재비 안내도 나가지 않는다
    expect(guideReady(g)).toBe(false);
    expect(textbookNotice(1, g)).toBeNull();
    // 맞는 속성반(스파르타 650+)으로 옮기면 직접 배정이 남아 있어도 여섯 권 — 같은 반은 겹침이 아니다
    const moved = booksForSections([141, 241, 103, 104, 203, 204, 121, 221], includes, S);
    expect(moved.clash).toBe(false);
    expect(moved.keys.map(bookLabel)).toEqual(["650 LC A과정", "650 LC B과정", "650 RC A과정", "650 RC B과정", "850 LC A과정", "850 RC A과정"]);
  });

  it("겹침은 같은 트랙 · 겹치는 시간의 서로 다른 반일 때만 — 보통 배정은 걸리지 않는다", () => {
    // 주5일 속성반 · 시간 반 여덟(합반 모양) · 주5일 60분(월수금 · 화목금 같은 시간) · 이어지는 두 시간
    for (const direct of [[141, 241], [131, 231], [101, 102, 113, 114, 201, 202, 213, 214], [101, 201], [101, 102]]) {
      expect(booksForSections(direct, includes, S).clash).toBe(false);
    }
    // 같은 시간의 650 · 750 시간 반 · 겹치는 두 속성반은 겹침
    expect(booksForSections([103, 113], includes, S).clash).toBe(true);
    expect(booksForSections([141, 151], includes, S).clash).toBe(true);
    expect(booksForSections([141, 142], includes, S).clash).toBe(false); // 12:30~17:00 · 15:40~20:40 는 850 15:40 같은 반을 함께 품는다 — 다른 반이 겹치지는 않는다
    // 트랙 · 시간대를 읽어 오지 않은 반은 보지 않는다 (예전 자료 · 다른 화면)
    const bare = new Map<number, BookSection>([[1, { id: 1, level: 650, subject: "rc", book_set: "A" }], [2, { id: 2, level: 750, subject: "lc", book_set: "A" }]]);
    expect(booksForSections([1, 2], new Map(), bare).clash).toBe(false);
  });

  it("한 트랙에만 배정된 속성반 학생은 그 트랙 책만 나온다 (절반) — 속성반은 주5일 두 반 배정인지 본다", () => {
    expect(booksForSections([141], includes, S).keys.map(bookLabel)).toEqual(["650 LC B과정", "650 RC A과정", "850 RC A과정"]);
  });
});
