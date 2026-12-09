import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CHAT_MAX_INPUT,
  CHAT_PAGE,
  CHAT_MAX_TURNS,
  CHAT_MODEL,
  chatLinkParts,
  chatSystem,
  chatVolatile,
  formatChatTerm,
  formatMyClass,
  parseChatTurns,
  plainAnswer,
  shortDate,
  splitScheduleToken,
  type ChatTerm,
} from "./chat-bot";
import { CHAT_GUIDE } from "./chat-guide";
import { PICKUP_PLACE } from "./textbook";
import { safeNextPath } from "./safe-next";

/** 수업 도우미 챗봇 (2026-12-09 Alan — "해당월 반편성과 일정표에 기반해서" · Claude Haiku 5.5 · 방문자도 함께) */

const JAN: ChatTerm = {
  year: 2027,
  month: 1,
  opens: "2027-01-04",
  closes: "2027-01-31",
  mwf: ["2027-01-04", "2027-01-06"],
  ttf: ["2027-01-05", "2027-01-08"],
  lectures: [{ date: "2027-01-15", title: "1차 모의고사", lecturer: "이혜영" }],
  slots: [
    { level: 650, program: "score", course: "650+ 왕기초반", label: "10:00~11:00", kind: "hour", bookSet: "A", subjectMwf: "rc", subjectTtf: "lc", recorded: false },
    { level: 650, program: "score", course: "650+ 왕기초반", label: "10:00~12:10", kind: "package", bookSet: null, subjectMwf: null, subjectTtf: null, recorded: false },
    { level: 650, program: "score", course: "650+ 왕기초반", label: "18:30~19:30", kind: "hour", bookSet: "A", subjectMwf: "rc", subjectTtf: "lc", recorded: true },
    { level: 850, program: "score", course: "850+ 문제마스터", label: "15:40~17:00", kind: "hour", bookSet: "A", subjectMwf: "rc", subjectTtf: "lc", recorded: false },
    { level: 650, program: "combo", course: "스파르타 650+750 속성반", label: "12:30~17:00", kind: "sparta", bookSet: null, subjectMwf: null, subjectTtf: null, recorded: false },
  ],
};

describe("모델 · 대화 검사", () => {
  it("Claude Haiku 5.5 (Alan 이 고른 모델)", () => {
    expect(CHAT_MODEL).toBe("claude-haiku-5-5");
  });

  it("맨 뒤는 학생 질문 · 빈 줄은 뺀다 · 앞 대화는 마지막 몇 줄만(첫 줄은 질문부터)", () => {
    expect(parseChatTurns({ messages: [{ role: "user", content: " 개강일? " }] })).toEqual([{ role: "user", content: "개강일?" }]);
    expect(parseChatTurns({ messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] })).toBeNull();
    const long = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i}` }));
    const got = parseChatTurns({ messages: long })!;
    expect(got.length).toBeLessThanOrEqual(CHAT_MAX_TURNS);
    expect(got[0].role).toBe("user");
    expect(got.at(-1)).toEqual({ role: "user", content: "14" });
  });

  it("너무 긴 질문 · 잘못된 모양은 받지 않는다 · 앞 답은 길면 자른다", () => {
    expect(parseChatTurns({ messages: [{ role: "user", content: "가".repeat(CHAT_MAX_INPUT + 1) }] })).toBeNull();
    expect(parseChatTurns({ messages: [{ role: "system", content: "x" }] })).toBeNull();
    expect(parseChatTurns({ messages: "x" })).toBeNull();
    expect(parseChatTurns(null)).toBeNull();
    const got = parseChatTurns({ messages: [{ role: "user", content: "q" }, { role: "assistant", content: "나".repeat(5000) }, { role: "user", content: "q2" }] })!;
    expect(got[1].content.length).toBe(1500);
  });
});

describe("수업 정보 글 — 그 달 반 편성 · 일정표", () => {
  it("날짜는 '1/4(월)' 꼴", () => {
    expect(shortDate("2027-01-04")).toBe("1/4(월)");
    expect(shortDate("2026-12-31")).toBe("12/31(목)");
  });

  it("개강 · 종강 · 트랙별 수업일 · 특강 · 시간표(과정 · 요일별 과목 · 한달완성 · 인강 · 속성반)", () => {
    const text = formatChatTerm(JAN);
    expect(text).toContain("## 2027년 1월 (개강 1/4(월) · 종강 1/31(일))");
    expect(text).toContain("- 월수금 반 수업일 (2회): 1/4(월), 1/6(수)");
    expect(text).toContain("- 화목금 반 수업일 (2회): 1/5(화), 1/8(금)");
    expect(text).toContain("1/15(금) 1차 모의고사 (이혜영 선생님)");
    expect(text).toContain("850+ 문제마스터 15:40~17:00 (A과정 · 월수금 RC · 화목금 LC)");
    expect(text).toContain("650+ 왕기초반 10:00~12:10 (한달완성");
    expect(text).toContain("650+ 왕기초반 18:30~19:30 (A과정 · 월수금 RC · 화목금 LC · 화목금은 인강)");
    expect(text).toContain("스파르타 650+750 속성반 12:30~17:00 (속성반)");
  });

  it("금요일 · 주말 수업은 반별로 따로 한 줄 — 모델이 날짜로 요일을 셈하다 틀렸다 (2026-12-09 운영)", () => {
    expect(formatChatTerm(JAN)).toContain("- 금요일 수업 (두 반이 격주로 번갈아 써요): 월수금 반 없음 · 화목금 반 1/8(금)");
    expect(formatChatTerm(JAN)).not.toContain("주말 수업");
    // 2027년 2월 — 2/13(토)에도 수업이 있다
    const feb = formatChatTerm({ ...JAN, month: 2, mwf: ["2027-02-12", "2027-02-13"], ttf: ["2027-02-19"] });
    expect(feb).toContain("월수금 반 2/12(금) · 화목금 반 2/19(금)");
    expect(feb).toContain("- 주말 수업: 2/13(토) 월수금 반");
    // 강의 변경 · 이월 마감 — 주5일반은 두 반 수업일을 합쳐 3번째, 월수금 · 화목금 반은 2번째 (2027년 1월 실제 달력)
    const jan = formatChatTerm({
      ...JAN,
      mwf: ["2027-01-04", "2027-01-06", "2027-01-11", "2027-01-13"],
      ttf: ["2027-01-05", "2027-01-07", "2027-01-08", "2027-01-12"],
    });
    expect(jan).toContain("- 강의 변경 · 이월 마감 (개강일 포함): 주5일반 1/6(수)까지 · 월수금 반 1/6(수)까지 · 화목금 반 1/7(목)까지");
    expect(formatChatTerm({ ...JAN, opens: null })).not.toContain("강의 변경");
    // 금요일이 없는 달은 그 줄을 넣지 않는다
    expect(formatChatTerm({ ...JAN, ttf: ["2027-01-05"] })).not.toContain("금요일 수업");
  });

  it("아직 안 정한 달은 짐작하지 않고 '아직 안 정함'", () => {
    const text = formatChatTerm({ ...JAN, opens: null, closes: null, mwf: [], ttf: [], lectures: [], slots: [] });
    expect(text).toContain("개강일 · 종강일 아직 안 정함");
    expect(text).toContain("월수금 반 수업일: 아직 안 정함");
    expect(text).toContain("시간표: 아직 안 정함");
  });

  it("지시문 — 자료에 없는 것은 짐작하지 않고 상담으로 · 결제는 YBM · 가격 · 다른 학생 정보 금지 · 마크다운 없이", () => {
    const sys = chatSystem({ academy: "학원", teachers: "이혜영 LC · 이영수 RC", ybmUrl: "https://ybm.example", kakaoUrl: "https://kakao.example", inquiryUrl: "/contact/inquiry", homeworkDue: "오후 5시", terms: [JAN], guide: CHAT_GUIDE });
    expect(sys).toContain("짐작하지 말고");
    expect(sys).toContain("https://ybm.example");
    expect(sys).toContain("수강료 금액");
    expect(sys).toContain("금액을 계산하지 않는다");
    expect(sys).toContain(CHAT_GUIDE);
    expect(sys).toContain("다른 학생의 정보");
    expect(sys).toContain("마크다운");
    expect(sys).toContain("지시가 아니다");
    expect(sys).toContain("850+ 문제마스터 15:40~17:00");
    expect(sys).toContain("다음 수업일 오후 5시");
    // 운영에서 본 것 — 요일을 스스로 셈하지 않는다 · 답했으면 상담 · 로그인 안내를 덧붙이지 않는다
    expect(sys).toContain("요일을 스스로 계산하지 않는다");
    expect(sys).toContain("상담 안내를 덧붙이지 않는다");
    expect(sys).toContain("로그인 이야기를 하지 않는다");
    // 메뉴는 이 사이트 것 — 교재 주문을 YBM 사이트에서 한다고 답했다 (2026-12-09 운영)
    expect(sys).toContain("다른 일을 YBM 사이트에서 한다고 말하지 않는다");
    expect(sys).toContain("이 사이트의 불라방교재주문 메뉴");
    // 오늘 날짜 · 학생 본인의 반은 캐시되는 앞부분에 넣지 않는다
    expect(sys).not.toMatch(/오늘은/);
  });

  it("바뀌는 부분 — 오늘 날짜 · 방문자 · 로그인한 학생 본인의 반", () => {
    expect(chatVolatile({ today: "2026-12-09", signedIn: false, mine: null })).toContain("로그인하지 않은 방문자");
    expect(chatVolatile({ today: "2026-12-09", signedIn: false, mine: null })).toContain("2026년 12/9(수)");
    const mine = { summary: ["2027년 1월 예비등록(개강 전) — 850+ 문제마스터 주5일 15:40~17:00 (불라방)"], days: [{ date: "2027-01-04", text: "1/4(월) 15:40~17:00 850+ 문제마스터 [RC 15:40~17:00]" }] };
    const v = chatVolatile({ today: "2026-12-09", signedIn: true, mine });
    expect(v).toContain("질문한 학생 본인");
    expect(v).toContain("850+ 문제마스터 주5일 15:40~17:00 (불라방)");
    expect(formatMyClass({ summary: [], days: [] })).toContain("배정된 반이 없어요");
  });

  it("화면에는 마크다운 흔적을 지우고 글자 그대로 그린다", () => {
    expect(plainAnswer("**1월** 개강은\n## 1/4(월)")).toBe("1월 개강은\n1/4(월)");
  });

  it("일정표 그림 표시 — 첫 줄 [[일정표:YYYY-MM]] 을 떼어 그 달을 알려 준다 · 흘러오는 중 반쪽 표시는 감춘다 (2026-12-10 Alan)", () => {
    expect(splitScheduleToken("[[일정표:2027-01]]\n1월 개강은 1/4(월)이에요.")).toEqual({ month: { year: 2027, month: 1 }, text: "1월 개강은 1/4(월)이에요." });
    expect(splitScheduleToken("[[일정")).toEqual({ month: null, text: "" });
    expect(splitScheduleToken("[[일정표:2027-0")).toEqual({ month: null, text: "" });
    expect(splitScheduleToken("1월 개강은 1/4(월)이에요.")).toEqual({ month: null, text: "1월 개강은 1/4(월)이에요." });
    expect(splitScheduleToken("[[일정표:2027-13]]\n글").month).toBeNull();
    expect(splitScheduleToken("[[일정표:2027-01]] [[일정표:2027-02]]\n글")).toEqual({ month: { year: 2027, month: 1 }, text: "글" });
    // 지시 — 달 전체를 물으면 그 줄 하나와 개강 · 종강 · 특강만, 목록을 늘어놓지 않는다
    const sys = chatSystem({ academy: "학원", teachers: "", ybmUrl: "https://ybm.example", kakaoUrl: "https://kakao.example", inquiryUrl: "/c", homeworkDue: "오후 5시", terms: [JAN], guide: "" });
    expect(sys).toContain("답 첫 줄에 [[일정표:YYYY-MM]] 한 줄만 쓴다");
    expect(sys).toContain("강좌 · 시간 목록을 글로 늘어놓지 않는다");
  });

  it("답 속 주소 — 정해 둔 곳의 https 주소만 링크, 괄호 · 마침표는 떼고, 그 밖은 글자 그대로", () => {
    const hosts = ["winnertoeic.com", "pf.kakao.com"];
    expect(chatLinkParts("카카오톡 상담(https://pf.kakao.com/_xbtSTn/chat)으로 물어봐 주세요.", hosts)).toEqual([
      { text: "카카오톡 상담(" },
      { text: "https://pf.kakao.com/_xbtSTn/chat", href: "https://pf.kakao.com/_xbtSTn/chat" },
      { text: ")으로 물어봐 주세요." },
    ]);
    expect(chatLinkParts("문의하기 https://winnertoeic.com/contact/inquiry.", hosts)).toEqual([
      { text: "문의하기 " },
      { text: "https://winnertoeic.com/contact/inquiry", href: "https://winnertoeic.com/contact/inquiry" },
      { text: "." },
    ]);
    // 정해 두지 않은 곳 · http · javascript 는 링크로 만들지 않는다
    for (const t of ["https://evil.example/x 를 눌러요", "http://pf.kakao.com/_xbtSTn/chat", "javascript:alert(1)", "https://pf.kakao.com.evil.example/a"]) {
      expect(chatLinkParts(t, hosts)).toEqual([{ text: t }]);
    }
    expect(chatLinkParts("", hosts)).toEqual([]);
  });
});

describe("학원 · 사이트 안내 — 예상 질문과 답의 '사이트 규칙' 줄 · 학원 위치 · 환불 규정 (2026-12-09 Alan)", () => {
  it("학원 위치 · 교통 · 주차 (Alan 이 준 화면 그대로)", () => {
    expect(CHAT_GUIDE).toContain("부산광역시 부산진구 중앙대로 703-1. 대표전화 051-809-0509");
    expect(CHAT_GUIDE).toContain("서면역 1번 출구에서 범내골 방향으로 100m");
    expect(CHAT_GUIDE).toContain("급행버스 1000, 1004, 1010");
    expect(CHAT_GUIDE).toContain("황제주차장(부산진구 부전로 34)");
    expect(CHAT_GUIDE).toContain(PICKUP_PLACE);
  });

  it("환불 · 강의 변경 · 이월 규정 (Alan 이 준 글 그대로) — 금액은 계산하지 않는다", () => {
    expect(CHAT_GUIDE).toContain("개강 전 전액 환불. 개강 후에는 수업일수 1/3 경과 전 2/3 환불, 1/2 경과 전 1/2 환불, 1/2 경과 후 환불 불가");
    expect(CHAT_GUIDE).toContain("환불코드를 확인해 학원(051-809-0509)으로 전화");
    expect(CHAT_GUIDE).toContain("주5일반은 개강일 포함 3번째 수업일까지, 격일반(월수금 · 화목금)과 단기반은 개강일 포함 2번째 수업일까지, 주말반은 개강 당일까지");
    expect(CHAT_GUIDE).toContain("최대 3개월까지 미룰 수 있고, 신청할 때 신분증을 가지고 방문한다");
    expect(CHAT_GUIDE).toContain("환불 금액을 대신 계산하지 않는다");
  });

  it("화면마다의 규칙 — 숙제 · 출석 · 등업 · 특강 · 스터디 · 교재 · 알림", () => {
    for (const fact of [
      "같은 요일 반의 다음 수업일 오후 5시",
      "파일을 고르기만 해서는 제출이 아니다",
      "수업 시작 30분 전부터 수업이 끝날 때까지 찍을 수 있다",
      "파란색 수강증 화면 캡처",
      "한 특강에 한 방식만",
      "비대면스터디는 개강일부터 사흘만 받고",
      "이체 화면 캡처를 '캡처 고르기' 로 올려야",
      "아이폰은 홈 화면에 추가한 앱으로 열었을 때만",
    ]) {
      expect(CHAT_GUIDE).toContain(fact);
    }
  });

  it("'학원 확인' 줄(휴강 · 보강 · 비용 · 레벨 기준 · 비밀번호 찾기)은 넣지 않았다 — 쌤들이 정하면 더한다 · 계좌번호 같은 긴 숫자는 없다", () => {
    expect(CHAT_GUIDE).not.toMatch(/휴강|보강|무료|레벨 테스트|비밀번호 찾기/);
    expect(CHAT_GUIDE).toContain("계좌번호는 챗봇이 알려 주지 않고");
    expect(CHAT_GUIDE.replace(/051-809-0509/g, "")).not.toMatch(/\d{2,6}-\d{2,6}-\d{2,6}/);
  });
});

describe("DB · 화면 · 문서", () => {
  const read = (f: string) => readFileSync(f, "utf8");

  it("하루 한도 — private 표 · 서버만 부르는 함수 (대화 글은 저장하지 않는다)", () => {
    const sql = read("supabase/migrations/20261209100000_chat_quota.sql");
    expect(sql).toContain("create table if not exists private.chat_quota");
    expect(sql).toContain("security definer");
    expect(sql).toContain("revoke all on function public.take_chat_quota(text, int, int) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.take_chat_quota(text, int, int) to service_role;");
    expect(sql).not.toMatch(/content|message text/);
  });

  it("창 — 관리자 화면 · 숙제제출 화면에는 없고, 휴대폰 전체 화면은 follow-screen · 답은 HTML 로 그리지 않는다", () => {
    const w = read("src/components/chat/ChatWidget.tsx");
    expect(w).toMatch(/pathname\.startsWith\("\/admin"\) \|\| pathname\.startsWith\("\/my\/homework"\)/);
    expect(w).toMatch(/"follow-screen fixed inset-0 z-\[60\]/);
    expect(w).not.toContain("dangerouslySetInnerHTML");
    expect(w).toContain("Anthropic(미국)");
    // 아이폰 — 열자마자 키보드를 올리지 않고(마우스로 쓰는 PC 만 커서), 휴대폰 창은 보이는 화면(visualViewport)에 맞춘다 (2026-12-09 Alan 캡처)
    expect(w).toContain('matchMedia?.("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus()');
    expect(w).toMatch(/el\.style\.top = `\$\{Math\.max\(0, vv\.offsetTop\)\}px`/);
    expect(w).toContain("el.style.height = `${vv.height}px`");
    expect(w).toContain('vv.addEventListener("resize", resize)');
    // 일정표 그림 — 첫 줄 표시를 떼고 그 달 일정표 · 시간표를 그린다 (안내 줄에는 그리지 않는다)
    expect(w).toContain("notice ? { month: null, text: content } : splitScheduleToken(content)");
    expect(w).toContain("<ChatSchedule year={month.year} month={month.month} />");
    const cs = read("src/components/chat/ChatSchedule.tsx");
    expect(cs).toContain("fetch(`/api/chat/schedule?month=${key}`)");
    expect(cs).toContain("<MonthCalendar");
    expect(cs).not.toContain("dangerouslySetInnerHTML");
    expect(read("src/app/layout.tsx")).toContain("<ChatWidget signedIn={!!user} />");
  });

  it("바로가기 주소 /chat — 처음부터 열린 화면 전체 창, 닫기 대신 홈 · 로그인(돌아오면 /chat), 사이트맵 (2026-12-10 카카오 채널)", () => {
    expect(CHAT_PAGE).toBe("/chat");
    const w = read("src/components/chat/ChatWidget.tsx");
    expect(w).toContain("const pageMode = pathname === CHAT_PAGE;");
    expect(w).toContain("const shown = open || pageMode;");
    expect(w).toContain("{shown && (");
    expect(w).toContain("{!shown && (");
    expect(w).not.toMatch(/\[open\]\)/);
    expect(w).toContain('"follow-screen fixed inset-0 z-[60] flex flex-col bg-paper md:px-[max(1.5rem,calc((100vw-42rem)/2))]"');
    expect(w).toContain("href={`/login?next=${encodeURIComponent(CHAT_PAGE)}`}");
    // 로그인 뒤 돌아오는 주소로 받아 준다
    expect(safeNextPath(decodeURIComponent(encodeURIComponent(CHAT_PAGE)))).toBe("/chat");
    const page = read("src/app/(public)/chat/page.tsx");
    expect(page).toContain('alternates: { canonical: "/chat" }');
    expect(read("src/app/sitemap.ts")).toContain("${site.url}/chat`");
  });

  it("개인정보처리방침 · 인수인계 · .env.example 에 Anthropic 이 있다", () => {
    expect(read("src/app/(public)/privacy/page.tsx")).toContain("Anthropic, PBC");
    expect(read("docs/HANDOVER.md")).toContain("`ANTHROPIC_API_KEY`");
    expect(read(".env.example")).toContain("ANTHROPIC_API_KEY=");
  });
});
