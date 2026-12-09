/**
 * 공개 주소를 한 꼴로 맞춘다 — **끝의 `/` 를 떼고, 비어 있으면 로컬로 되돌린다.**
 *
 * `site.url` 은 곳곳에서 `${site.url}/sitemap.xml` 처럼 **이어 붙인다** (사이트맵 · robots · JSON-LD ·
 * 가입 메일의 돌아올 주소 · 네이버 웹훅 안내 주소). 그래서 환경변수에 `https://winnertoeic.com/` 처럼
 * 슬래시를 붙여 넣으면 `//sitemap.xml` 이 되고 **가입 메일의 돌아올 주소까지 어긋난다.**
 * 사람이 대시보드에서 손으로 넣는 값이라 여기서 막는다 (2026-09-20).
 *
 * 빈 문자열도 여기서 걸러진다 — `??` 는 `""` 를 통과시키므로 환경변수를 만들어 두고 값을 비우면
 * `new URL("")` 이 터져 **빌드가 통째로 실패한다.**
 */
export function normalizeSiteUrl(value: string): string {
  return value.trim().replace(/\/+$/, "") || "http://localhost:3000";
}

/** 사이트 공통 설정. 운영 데이터(반·시간대·수강료)는 여기 두지 않는다 — DB 에서 읽는다. */
export const site = {
  name: "역전토익",
  fullName: "역전토익 | 부산 서면 YBM어학원",
  // 우선순위: 직접 지정한 주소 → Vercel 프로덕션 도메인(자동, 커스텀 도메인 연결 시 그 도메인) → 로컬
  url: normalizeSiteUrl(
    process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : "http://localhost:3000"),
  ),
  description:
    "부산 서면 YBM어학원 역전토익. 이혜영(LC)·이영수(RC) 강사의 귀에 꽂히는 압도적인 전달력. 현장 강의와 불라방(실시간 라이브)으로 목표 점수까지 최단 거리.",
  keywords: ["역전토익", "서면 토익", "부산 토익학원", "YBM 서면", "토익 불라방", "이혜영", "이영수", "토익 학원"],
  academy: {
    name: "YBM어학원 부산서면센터",
    ybmUrl: "https://www.ybmedu.com/seomyon/winnertoeic",
    // YBM 역전토익 페이지의 수강후기 탭 (2026-10-01 Alan 제공 "후기 바로보기 링크") — 랜딩 통계·후기 구간의 "후기 바로보기" 가 새 창으로 연다
    ybmReviewUrl: "https://www.ybmedu.com/seomyon/winnertoeic#tab_area06",
    // YBM 홈 — 회원가입은 여기서 한다 (2026-09-17 Alan "Ybm홈페이지 회원가입 후 학원 데스크에 문의하기"). 등업신청의 "수강증이 없나요?" 카드가 연다
    ybmHomeUrl: "https://www.ybmedu.com/",
    // 네이버 예약 "역전토익 강사상담" 상품 (사업장 459658). 상단 메뉴의 "네이버 상담예약"이 새 창으로 연다
    naverBookingUrl:
      "https://m.booking.naver.com/booking/12/bizes/459658/items/4139011?area=bmp&lang=ko&service-target=map-pc&startDateTime=2026-09-16T00%3A00%3A00%2B09%3A00&theme=place",
    // 카카오톡 채널 1:1 채팅 (2026-10-01 Alan 제공). Alan 이 준 주소는 카카오 로그인 페이지로 감싼 꼴
    // (`accounts.kakao.com/login/?continue=https%3A%2F%2Fpf.kakao.com%2F_xbtSTn%2Fchat`)이었는데 **채팅 주소만 남겼다** —
    // 로그인이 필요하면 카카오가 알아서 띄우고, 감싼 주소는 로그아웃 상태에서 복사한 흔적일 뿐이다 (인스타 공유 토큰을 뗀 것과 같은 규칙)
    kakaoChatUrl: "https://pf.kakao.com/_xbtSTn/chat",
    address: "부산광역시 부산진구 서면",
  },
  /**
   * 랜딩 초반의 소개 영상 (2026-09-17 Alan 제공). **바꿀 때 여기 id 만 고친다.**
   * 썸네일을 눌러야 유튜브를 불러오므로(`IntroVideo`) 안 보는 방문자에게는 전송량이 들지 않는다.
   */
  introVideo: { id: "YuRcsGJahTs", label: "역전토익 소개 영상" },
  /**
   * 수강후기 캡쳐 (2026-09-17 Alan 제공). `public/reviews/` 의 그림을 그대로 보여 준다.
   *
   * 두 갈래다 — `kakao` 는 **학생이 선생님에게 보낸 카톡**(Alan 이 게시 동의를 받았다고 확인했다),
   * `ybm` 은 YBM 공식 수강후기 게시판 화면이다.
   *
   * **본문을 옮겨 적지 않는다** — 캡쳐가 원문이고 여기에는 카드 겉면과 `alt` 에 쓸 세 가지만 둔다:
   * `badge`(점수·강좌) · `title`(한 줄 요약) · `meta`(작성자·날짜 또는 출처).
   * **캡쳐에 또렷이 보이는 것만 적는다 — 점수를 짐작해서 쓰지 말 것.**
   * 카톡 마지막 장처럼 점수가 안 보이면 기간만 적는다.
   * 후기를 더하려면 그림을 `public/reviews/` 에 넣고 이 배열에 한 줄 더한다 (자동 수집은 미확정 8).
   *
   * 카톡 캡쳐는 원본이 309~434px 뿐이라 **키우지 않았다** — 늘리면 글자가 뭉개진다.
   * 작은 글자 그림이라 **무손실 WebP** 가 손실 압축보다 더 작고 또렷하다 (188KB → 75KB).
   */
  reviews: [
    // 학생 카톡 — 점수가 바로 보여서 앞에 둔다
    { src: "/reviews/k1.webp", w: 412, h: 513, kind: "kakao", badge: "690 → 780", title: "2주 만에 90점 올랐어요", meta: "학생이 보낸 메시지" },
    { src: "/reviews/k2.webp", w: 434, h: 331, kind: "kakao", badge: "880 · LC 만점", title: "1·2월 수강 뒤 880점", meta: "학생이 보낸 메시지" },
    { src: "/reviews/k3.webp", w: 309, h: 507, kind: "kakao", badge: "865", title: "한 달 수업으로 865점", meta: "학생이 보낸 메시지" },
    { src: "/reviews/k5.webp", w: 332, h: 468, kind: "kakao", badge: "800점 돌파", title: "스파르타 듣고 LC가 들렸어요", meta: "학생이 보낸 메시지" },
    { src: "/reviews/k4.webp", w: 396, h: 510, kind: "kakao", badge: "4개월 수강", title: "학원 덕에 토익에 익숙해졌어요", meta: "학생이 보낸 메시지" },
    // YBM 공식 수강후기 게시판. 작성자 아이디는 YBM 이 가린 그대로 둔다
    { src: "/reviews/1.webp", w: 900, h: 1425, kind: "ybm", badge: "700+중급 한달 점수보장반", title: "역전토익 적극 추천 수강 후기", meta: "dlfud19**** · 2025-05-29" },
    { src: "/reviews/2.webp", w: 900, h: 1368, kind: "ybm", badge: "600+기초 한달 점수보장반", title: "역전토익은 새로운시작이다", meta: "miin2**** · 2025-05-29" },
    { src: "/reviews/3.webp", w: 898, h: 1612, kind: "ybm", badge: "600+기초 한달 점수보장반", title: "역전토익 강사님들은 토익 요령을 귀에 다이렉트로 꼽아주십니다", meta: "yebbi77**** · 2025-05-23" },
    { src: "/reviews/4.webp", w: 900, h: 1607, kind: "ybm", badge: "700+중급 두달완성", title: "역전토익은 빛이다", meta: "tnwl99**** · 2025-05-23" },
  ],
  // photo: 실사 사진(배경 투명 PNG). 두 장 모두 머리 크기(380px)·구도가 같고 얼굴이 가로 중앙이라 나란히 둬도 맞는다.
  //        지금은 랜딩 히어로 투샷의 재료와 JSON-LD Person.image 에만 쓴다 — 화면의 다른 강사 그림은 전부 캐리커처다
  // caricatures: 힉스필드 GPT Image 2.5 큰 머리 스티커 스타일 온몸 그림 (2026-09-30 Alan "다른 페이지에 쌤들 나와있는거는 전부 다 캐리커처로").
  //        <InstructorCameo name pose /> 와 랜딩 강사 소개 카드가 pose 로 고른다. 손짓은 화면 왼쪽을 향하므로 콘텐츠 오른쪽에 둔다.
  //        **첫 장은 출석 QR 포스터가 쓴다** (attendance-poster-assets.ts 가 [0] 을 읽는다) — 순서를 바꾸면 인쇄물이 달라진다
  /**
   * 강사 소개 (2026-09-17 Alan 제공 — 소개 슬라이드 2장을 옮겨 적었다).
   * `tagline`·`education`·`years`·`highlights`·`awards` 가 랜딩 강사 소개의 설명 블록이 된다.
   * **문구는 Alan 이 준 그대로다.** 고친 것은 두 가지뿐 — 오타 `멤돈다` → `맴돈다`, 원본의 `**`(각주 표시, 각주 없음) 삭제.
   * 원본의 `P어학원`(이전 학원 이름을 가린 것)은 2026-10-01 Alan 요청으로 뺐다 — "최우수 강사 선정" 처럼 학원 이름 없이 적는다.
   */
  instructors: [
    {
      name: "이혜영",
      part: "LC",
      /** 한 줄 캐치프레이즈. `taglineMark` 부분에 형광펜이 그어진다 (Instructors.tsx) */
      tagline: "귀에 때려 박는듯한 텐션과 압도적인 전달",
      taglineMark: "압도적인 전달",
      education: "미국 Brigham Young University 영어교육학 전공",
      years: 15,
      highlights: [
        {
          icon: "lc",
          title: "지인이 검증하고 추천하는 뇌에 박히는 강의",
          points: ["명쾌한 목소리로 영어가 귀에 착착 감긴다는 전설의 LC강사", "좌중을 유쾌한 매력으로 1시간이 순삭되는 마력의 수업"],
        },
        {
          icon: "target",
          title: "숨만 쉬고 있어도 오르는 점수",
          points: ["체계적인 반복으로 숨만 쉬고 있어도 점수가 오른다!", "토익 LC 만점 수강생이 인정한 압도적인 전달력과 몰입도 높은 강의"],
        },
      ],
      awards: ["최우수 강사 선정", "수강생이 직접 뽑은 토익부문 최우수 강사 선정", "지인추천 압도적인 강사추천도"],
      photo: { src: "/instructors/lee-hyeyoung.png", width: 827, height: 1500 },
      caricatures: [
        // point: 윙크하며 왼쪽을 가리킨다 — 출석 QR 포스터(QR 을 가리킴)와 랜딩 시간표 옆
        { pose: "point", src: "/instructors/caricature/lee-hyeyoung-point.webp", width: 900, height: 1680 },
        // notebook: 노트 + 펜, 목에 헤드폰(LC) — 강사 소개 카드와 스터디 페이지
        { pose: "notebook", src: "/instructors/caricature/lee-hyeyoung-notebook.webp", width: 696, height: 1700 },
      ],
    },
    {
      name: "이영수",
      part: "RC",
      tagline: "몰입도 높은 & 뇌에 박히는 강의 전문가",
      taglineMark: "뇌에 박히는 강의",
      education: "부산대학교 영어영문학과 졸업",
      years: 12,
      highlights: [
        {
          icon: "bolt",
          title: "몰입도 높은 고퀄리티 강의",
          points: ["10분 같은 1시간!", "미친 입담으로 연극을 보는 듯한 독해 수업"],
        },
        {
          icon: "target",
          title: "쉽게 이해할 수 있는 핵심만 다루는 족집게식 수업",
          points: ["시험장에서 쌤 목소리가 귓가에 맴돈다!", "무엇을 버려야 하는지도 알려준다!", "수강생들이 인정한 미친 적중률을 자랑하는 강의"],
        },
      ],
      awards: ["최우수 강사 선정", "지인추천 압도적인 강사추천도"],
      photo: { src: "/instructors/lee-yeongsu.png", width: 1233, height: 1500 },
      caricatures: [
        // thumbsup: 엄지척 + 휴대폰 — 출석 QR 포스터(QR 을 찍음)와 랜딩 CTA 배너
        { pose: "thumbsup", src: "/instructors/caricature/lee-yeongsu-thumbsup.webp", width: 900, height: 1968 },
        // tablet: 태블릿 화면을 가리키며 설명 — 강사 소개 카드와 수강생전용 소개 페이지
        { pose: "tablet", src: "/instructors/caricature/lee-yeongsu-tablet.webp", width: 647, height: 1700 },
      ],
    },
  ],
  /**
   * 강사님들 인스타그램 (2026-09-17 Alan 제공). 랜딩 강사 소개와 푸터에서 읽는다.
   *
   * Alan 이 준 주소에는 개인 공유 토큰(`?stkn=…`)이 붙어 있었는데 **떼고 넣었다** —
   * 공유한 사람에게 딸린 값이라 사이트에 박아 두면 그대로 드러나고, 만료되면 링크가 이상해진다.
   * **빈 문자열이면 화면에 링크를 그리지 않는다** — 지웠을 때 빈 버튼이 남지 않게.
   */
  social: {
    instagram: "https://www.instagram.com/ybm_winnertoeic/",
    instagramHandle: "@ybm_winnertoeic",
    /**
     * 역전토익 유튜브 채널 (2026-10-15 Alan 이 보낸 특강 신청 조건 그림 — "역전토익 유튜브 구독을 눌러주세요"). 특강 신청 조건
     * `유튜브 구독 · 인스타그램 팔로우`(sns) 카드의 버튼이 연다. 랜딩 · 푸터에는 그리지 않는다 (그 두 곳은 인스타그램만 — 요청받지 않았다).
     */
    youtube: "https://www.youtube.com/channel/UC6MZFfeK_sNa5QsDs6HIaBQ",
  },
} as const;

// ─── 수강생전용 ─────────────────────────────────────────────────────────────
// 메뉴에는 누구에게나 보이고, 수강생이 아니면 잠금 표시와 함께 소개 페이지(/student)로 안내한다.

export type StudentFeatureKey = "live" | "replay" | "homework" | "study" | "lecture" | "textbook" | "materials" | "lc-audio";

export type StudentFeature = {
  key: StudentFeatureKey;
  href: string;
  label: string;
  icon: string;
  /** 메뉴에 붙는 한 줄 설명 */
  summary: string;
  /** 소개 페이지·잠금 화면 설명 */
  desc: string;
  points: string[];
  /** active: 수강 중인 수강생(student 이상) / enrollee: 예비등록생도 가능 */
  access: "active" | "enrollee";
};

export const STUDENT_HUB = { href: "/student", label: "수강생전용", icon: "exclusive" } as const;

export const STUDENT_FEATURES: StudentFeature[] = [
  {
    // 맨 앞이다 (2026-10-07 Alan — "불라방 교재주문을 맨 위로 올려줘"). 수강생전용 소개(/student) 카드 · PC 수강생전용 메뉴가 이 순서다.
    // 예비등록생도 쓴다 (2026-09-21) — 개강 전에 등업한 불라방 학생이 개강 전에 교재를 받아야 한다
    key: "textbook",
    href: "/my/textbook",
    label: "불라방교재주문",
    icon: "textbook",
    summary: "교재 택배 · 현장수령",
    desc: "불라방으로 듣는 수강생은 교재를 택배로 받거나 학원에 와서 직접 받아요. 현장수령은 배송비가 없어요. 개강 전에도 주문할 수 있어요.",
    // 교재는 고르지 않는다 — 내 반 교재가 그대로 들어간다 (2026-10-27 Alan "이제는 자동시스템이니 선택할 수 없게")
    points: ["내 반에 맞춘 교재를 확인하고 입금해 주문", "택배 또는 현장수령 — 현장수령은 받으러 올 날짜 · 시각만 남겨요"],
    access: "enrollee",
  },
  {
    key: "live",
    href: "/my/live",
    label: "불라방",
    icon: "live",
    summary: "현장 강의 실시간 입장",
    desc: "현장 강의를 실시간 라이브로 들어요. 집에서도 같은 시간에 같은 수업을 받습니다.",
    points: ["수업이 시작되면 알림으로 알려 줘요", "입장 링크를 매번 찾을 필요 없이 한곳에서"],
    access: "active",
  },
  {
    key: "replay",
    href: "/my/replay",
    label: "다시보기",
    icon: "replay",
    summary: "놓친 수업 녹화본",
    desc: "놓친 수업이나 다시 듣고 싶은 부분을 녹화본으로 봐요.",
    points: ["수업 달력에서 날짜를 누르면 그 날 녹화본", "강사가 정한 종강일까지 시청"],
    access: "active",
  },
  {
    key: "homework",
    href: "/my/homework",
    label: "숙제업로드",
    icon: "homework",
    // 정규 수업 숙제다 — 비대면 스터디 인증(내 스터디)과 섞지 않는다 (2026-09-19 · 09-23 Alan).
    // 레벨 → RC/LC → 사진 3단계는 2026-09-19 에 수업 달력으로 바뀌었다
    summary: "정규 수업 RC·LC 숙제 사진·음성 제출",
    desc: "내 수업 달력에서 날짜를 고르고 그 날 RC·LC 숙제 사진이나 음성 파일을 올려요. 강사가 확인하면 점검완료 알림이 와요. 질문이나 문의사항은 개인톡으로 보내 주세요.",
    points: ["수업 달력에서 날짜 → RC/LC 제출", "질문은 개인톡으로, 점검 결과는 알림으로"],
    access: "active",
  },
  {
    key: "study",
    href: "/study",
    label: "스터디",
    icon: "study",
    summary: "단어 · 비대면 스터디 (레벨 1 · 2 · 3)",
    desc: "매달 열리는 단어 스터디 · 비대면 스터디를 내 레벨에 맞춰 신청해요.",
    points: ["강사가 정한 시간대 중 선택", "개강일부터 신청 · 시간대 변경 · 취소"],
    // 개강일~종강일만 (2026-10-02 Alan "수강생전용 페이지를 전부다 개강일에 맞춰서") — 그전에는 예비등록생도 신청했다
    access: "active",
  },
  {
    key: "lecture",
    href: "/my/lecture",
    label: "특강신청",
    icon: "bolt",
    summary: "특강·모의고사 신청",
    desc: "그 달에 열리는 특강과 모의고사를 신청해요. 현장 · 수업영상 받기 · 시험지 수령 · PDF 수령 중 신청 방식을 고르고, 정원이 있으면 먼저 신청한 순서대로 자리가 찹니다.",
    // 2026-10-16 Alan — 7일 전 자동 열림을 없애고 강사가 '신청 받기' 를 누르면 열린다 · 신청 방식을 고른다
    points: ["강사님이 신청을 열면 바로 신청할 수 있어요", "신청 받는 중에는 언제든 취소"],
    // 개강일~종강일만 (2026-10-02 Alan) — 교재주문만 예비등록생도 쓴다
    access: "active",
  },
  {
    // 수업자료실 (2026-10-05 Alan — "레벨별 구분과 RC, LC가 구분되어야해"). 학생에게는 내 레벨만 — DB 가 막는다 (LC 음원과 같은 규칙)
    key: "materials",
    href: "/my/materials",
    label: "수업자료실",
    icon: "download",
    summary: "레벨별 RC·LC 수업 자료",
    desc: "강사가 올린 수업 자료를 내 레벨에 맞춰 RC와 LC로 나눠 받아요.",
    points: ["내 레벨 자료만 RC · LC 로 나눠서", "휴대폰에서 바로 열거나 내려받기"],
    access: "active",
  },
  {
    key: "lc-audio",
    href: "/my/lc-audio",
    label: "LC음원듣기",
    icon: "headphones",
    summary: "레벨별 LC 음원",
    desc: "내 교재 레벨의 LC 음원을 교재 사진을 보고 골라 들어요.",
    points: ["레벨별로 정리된 음원", "휴대폰에서 바로 재생"],
    access: "active",
  },
];

export function canUseFeature(feature: Pick<StudentFeature, "access">, access: { active: boolean; enrollee: boolean }) {
  return feature.access === "enrollee" ? access.enrollee : access.active;
}

/**
 * 메뉴 링크: 이용할 수 있으면 기능 페이지로, 아니면 소개 페이지의 해당 카드로.
 * ?feature= 는 소개 페이지가 그 카드를 강조하는 데 쓴다 (클라이언트 이동에서는 :target 이 안 잡힌다)
 */
export function featureHref(feature: StudentFeature, access: { active: boolean; enrollee: boolean }) {
  return canUseFeature(feature, access) ? feature.href : `${STUDENT_HUB.href}?feature=${feature.key}#${feature.key}`;
}

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  auth?: "member" | "student" | "staff";
  /** 하위 메뉴를 펼치는 항목 — 수강생전용(기능 8개) · 연락하기(CONTACT_OPTIONS 세 갈래) */
  group?: "student" | "contact";
  /** 수강생전용 기능이면 잠금 판정에 쓴다 */
  feature?: StudentFeatureKey;
  /** 바깥 사이트로 나가는 링크. 새 창으로 열고 현재 페이지 표시를 하지 않는다 */
  external?: true;
  /** 관리자 메뉴에서 조교도 쓸 수 있는 항목 (2026-09-16 Alan) */
  crew?: true;
};

/**
 * 연락하기의 세 갈래 (2026-10-01 Alan — "'연락하기' '네이버 예약상담' 두 개를 연락하기 하나로 합치고 셋 중에서 하나 선택:
 * 비대면상담 (카카오톡) · 비대면상담 (이메일) · 대면상담 (네이버예약)").
 * PC 상단 메뉴의 `연락하기` 드롭다운 · 햄버거 서랍의 `연락` 묶음 · 푸터 · `/contact` 허브의 카드 세 장이 전부 여기서 나온다 — 한 곳만 고친다.
 * `email` 은 이 사이트의 문의 폼(`/contact/inquiry`)이다 — 답변은 알림함(회원) 또는 남긴 전화·이메일로 간다 (도메인 규칙 7-3).
 */
export type ContactOption = { key: "kakao" | "email" | "naver"; label: string; short: string; summary: string; href: string; icon: string; external?: true };
export const CONTACT_OPTIONS: ContactOption[] = [
  { key: "kakao", label: "비대면상담 (카카오톡)", short: "카카오톡 상담", summary: "카카오톡 채널에서 바로 채팅", href: site.academy.kakaoChatUrl, icon: "online", external: true },
  // 문의 폼은 허브(/contact)가 아니라 전용 페이지다 (2026-10-01 Alan — "버튼을 클릭 안 해도 이미 아래에 나와 있어 헷갈려. 단독 페이지로")
  { key: "email", label: "비대면상담 (이메일·전화)", short: "이메일·전화 문의", summary: "문의를 남기면 알림함·전화·이메일로 답변", href: "/contact/inquiry", icon: "contact" },
  { key: "naver", label: "대면상담 (네이버예약)", short: "네이버 예약", summary: "학원에서 강사와 직접 상담", href: site.academy.naverBookingUrl, icon: "calendar", external: true },
];
const contactNav = (o: ContactOption): NavItem => ({ href: o.href, label: o.label, icon: o.icon, external: o.external });

/** 상단 네비게이션. `연락하기` 는 드롭다운(CONTACT_OPTIONS) — 2026-10-01 까지는 `연락하기` · `네이버 상담예약` 두 항목이었다 */
export const NAV_MAIN: NavItem[] = [
  { href: "/", label: "소개", icon: "home" },
  { href: "/my/verify", label: "등업신청", icon: "verify", auth: "member" },
  { href: STUDENT_HUB.href, label: STUDENT_HUB.label, icon: STUDENT_HUB.icon, group: "student" },
  { href: "/contact", label: "연락하기", icon: "contact", group: "contact" },
];

/**
 * 모바일 하단 네비게이션 (5개).
 * **등업신청은 여기 두지 않는다** (2026-09-19 Alan "하단 네비게이션바에서 등업을 LC음원으로 바꿔줘") —
 * 등업은 한 번 하면 끝이고 LC음원은 매일 듣는다. 등업신청으로 가는 길은 그대로 있다:
 * `/my` 바로가기·등록 없는 학생에게 뜨는 큰 버튼 · 햄버거 서랍(마이페이지) · PC 상단 메뉴.
 */
export const NAV_BOTTOM: NavItem[] = [
  { href: "/", label: "홈", icon: "home" },
  // featureNav 는 아래에서 선언되어 여기서 못 쓴다 (TDZ) — 불라방 줄과 같은 꼴로 적는다
  { href: "/my/lc-audio", label: "LC음원", icon: "headphones", feature: "lc-audio" },
  // 가운데 칸은 숙제제출 (2026-09-23 Alan "수강생전용 → 숙제제출"). 수강생전용 안내는 서랍 맨 위 `안내` 묶음 · PC 상단 메뉴에 그대로 있다
  { href: "/my/homework", label: "숙제제출", icon: "homework", feature: "homework" },
  { href: "/my/live", label: "불라방", icon: "live", feature: "live" },
  { href: "/my", label: "마이", icon: "profile" },
];

/** 관리자 네비게이션 */
/**
 * 관리자 메뉴. `crew: true` 인 항목은 **조교도** 쓸 수 있다 — 2026-10-03 Alan 이 다시 정했다:
 * 등업 로그(수동등업 수락) · 교재주문 · 스터디 신청자(스터디 운영) · 불라방 링크 · 숙제점검 · 출석.
 * 그 뒤 Alan 이 하나씩 더했다 — 비대면 자료(2026-10-07) · 비대면스터디 인증 · 숙제 미제출 알림(2026-10-08) · 직원 게시판(2026-10-21, 열째) ·
 * 알림 설정(2026-10-28, 열한째 — 조교는 등업신청 접수 · 불라방 교재주문 알림만 켜고 끈다).
 * **학생명단 · 반 배정 · 그 밖의 관리자 화면은 조교에게 없다** (학생명단은 개인정보가 있어서, 반 배정은 강사가 직접 한다).
 * 나머지는 강사·관리자 전용이고 화면마다 requireStaff() 가 한 번 더 막는다.
 */
/**
 * 관리자 메뉴 **묶음** (2026-10-02 Alan — "관리자 햄버거 메뉴도 학생 모드와 마찬가지로 카테고리별 분리").
 * 순서가 곧 메뉴 순서다. `NAV_ADMIN`(평평한 목록)은 여기서 만든다 — 두 곳에 적지 않는다.
 * 묶음은 여섯: 운영 · 학생 · 수업 편성 · 수업 자료 · 학습 · 직원(2026-10-21). 대시보드가 맨 앞이고, 조교의 첫 화면(adminHomeFor)은 출석이다 (2026-10-03 —
 * 2026-10-28 부터 조교 메뉴의 첫 줄은 운영 묶음의 알림 설정이지만 첫 화면은 그대로 출석).
 */
export const NAV_ADMIN_SECTIONS: NavSection[] = [
  {
    label: "운영",
    items: [
      { href: "/admin", label: "대시보드", icon: "analytics" },
      { href: "/admin/analytics", label: "마케팅 분석", icon: "analytics" },
      { href: "/admin/contacts", label: "문의", icon: "contact" },
      // 수업 도우미(AI 챗봇)에 물은 것과 답 (2026-12-09 Alan "대화내용은 강사가 직접확인할 수 있으면 좋겠어") — 강사·관리자만 (crew 를 붙이지 말 것)
      { href: "/admin/chat-logs", label: "수업 도우미 대화", icon: "chatbot" },
      // 조교도 연다 (2026-10-28 Alan — "여기 알림설정 페이지를 접근할 수 있게 하면 쉽지 않을까? 다만 '등업신청'과 '불라방 교재주문'
      // 이 두가지만 설정할 수 있도록 하고 나머지는 작동안되게") — 열한째 조교 화면. 조교는 CREW_ALERT_KINDS 두 가지만 켜고 끈다 (src/lib/push.ts)
      { href: "/admin/notifications", label: "알림 설정", icon: "bell", crew: true },
      // 인수인계 체크리스트 — docs/HANDOVER.md 를 그대로 그리고 체크는 DB(handover_checks)에 (2026-10-04 Alan "햄버거 메뉴에서 인수인계 안보여").
      // 강사·관리자만 — 조교 화면이 아니다 (crew 를 붙이지 말 것)
      { href: "/admin/handover", label: "인수인계", icon: "admin" },
    ],
  },
  {
    label: "학생",
    items: [
      // 학생명단 · 학생 관리는 강사·관리자만 (2026-10-03 Alan — "학생명단 (개인정보가 있기때문에)". 그전에는 조교도 봤다)
      { href: "/admin/students", label: "학생명단", icon: "students" },
      // QR 출석 명단 · 교실 QR (2026-09-21 Alan "조교에게도 명단을 열어줘"). 조교의 첫 화면(adminHomeFor)이다
      { href: "/admin/attendance", label: "출석", icon: "location", crew: true },
      { href: "/admin/verifications", label: "등업 로그", icon: "verify", crew: true },
      { href: "/admin/textbook-orders", label: "교재주문", icon: "orders", crew: true },
    ],
  },
  {
    label: "수업 편성",
    items: [
      // 달력(일정표)만. 개설 반 · 새 반 개설 · 담당 강사는 그 아래 탭 (2026-10-02)
      { href: "/admin/sections", label: "반 편성", icon: "calendar" },
      // 평달·방학달 시간표 두 벌 — 반 일괄 개설 표와 랜딩이 읽는다 (2026-09-23 Alan "관리자모드에서 직접 설정"). 강사·관리자만
      { href: "/admin/timetable", label: "시간표", icon: "timeslot" },
      { href: "/admin/lectures", label: "특강 신청", icon: "bolt" },
    ],
  },
  {
    label: "수업 자료",
    items: [
      // 불라방(Zoom) 입장 링크 — 지금 수업이 맨 위, 강사는 자기 반만 (2026-09-30 Alan). 대시보드 불라방 위젯이 여기로 온다
      // 조교도 올린다 (2026-10-03 Alan "불라방 링크 올리기") — 조교는 강사 두 분의 수업 전부를 본다
      { href: "/admin/live", label: "불라방 링크", icon: "live", crew: true },
      { href: "/admin/replays", label: "다시보기", icon: "replay" },
      // 강사 유튜브 채널 연결 · 오늘 회차 송출 상태 (2026-09-21) — 강사·관리자만.
      // 2026-10-01 부터 Zoom 수업을 유튜브로 함께 송출한 방송을 찾아 **다시보기**로 올린다 (불라방 입장은 Zoom 그대로 — 도메인 규칙 1)
      { href: "/admin/live-channels", label: "유튜브 자동 연결", icon: "live" },
      // 수업자료실 — 레벨 × RC/LC 로 자료를 올린다 (2026-10-05 Alan). 강사·관리자만 (crew 를 붙이지 말 것 — 조교 화면은 Alan 이 정한 것만, 등급 체계 9-1)
      { href: "/admin/class-materials", label: "수업자료실", icon: "download" },
      // 강사 자료 게시판 — 폴더에 정리해 두고 몇월 · 어느 과정 자료로 쓸지 고르면 그 반 학생에게 회차 수업일마다 열린다 (2026-11-03 Alan).
      // RC · LC 강사게시판으로 나뉜다. 강사·관리자만 (crew 를 붙이지 말 것)
      { href: "/admin/teacher-board", label: "강사 자료 게시판", icon: "download" },
      { href: "/admin/lc-audio", label: "LC 음원", icon: "headphones" },
    ],
  },
  {
    label: "학습",
    items: [
      { href: "/admin/study", label: "스터디 신청자", icon: "study", crew: true },
      // 스터디 시간 설정 — 반 편성 화면에서 떼어 낸 전용 화면 (2026-10-02 Alan "스터디 생성도 별도의 페이지로")
      { href: "/admin/study/plan", label: "스터디 시간 설정", icon: "study" },
      // 조교도 올린다 (2026-10-07 Alan "비대면자료를 조교들이 올릴 수 있으면 좋겠어") — 일곱째 조교 화면
      { href: "/admin/study-materials", label: "비대면 자료", icon: "online", crew: true },
      // 비대면 스터디 인증 게시판 (2026-10-08 Alan "비대면스터디 인증 카테고리 하나 만들어줘. 별도의 페이지") — 사진 보기 · 확인 완료 · 날짜별 현황 · 독촉.
      // 조교도 쓴다 — 스터디는 조교가 운영하고(2026-10-03) 인증 현황 · 독촉은 그때부터 스터디 신청자 화면에서 조교 일이었다. 여덟째 조교 화면
      { href: "/admin/study-checkins", label: "비대면스터디 인증", icon: "camera", crew: true },
      // 조교도 점검한다 (2026-10-03 Alan "숙제점검") — 점검완료 알림은 그 과목 선생님 이름으로 간다 (2026-10-08 — 조교 이름은 남지 않는다)
      { href: "/admin/homework", label: "숙제점검", icon: "homework", crew: true },
      // 숙제 미제출 알림 — 수업일 × RC/LC 격자 · 안 낸 학생 일괄 알림 (2026-10-08). 처음엔 숙제점검 머리의 `미제출 알림` 버튼으로만 갔는데
      // 같은 날 Alan "응 메뉴에 넣어줘" 로 제 줄이 생겼다 — 아홉째 조교 화면 (조교는 그 전부터 숙제점검 아래 화면으로 썼다. 할 수 있는 일은 그대로)
      { href: "/admin/homework/missing", label: "숙제 미제출 알림", icon: "bell", crew: true },
    ],
  },
  {
    // 직원 게시판 (2026-10-21 Alan — "관리자모드에서 직원들만 사용할 수 있는 게시판을 하나 만들어주면 좋겠어" → 물음에 "조교도 읽고 쓰기").
    // 강사 · 관리자 · 조교가 읽고 쓴다 — 열째 조교 화면. 학생에게는 메뉴도 데이터도 없다 (DB 정책 `staff_posts: 직원 조회`)
    label: "직원",
    items: [{ href: "/admin/board", label: "직원 게시판", icon: "offline", crew: true }],
  },
];

/**
 * 관리자 메뉴 (평평한 목록). `crew: true` 인 항목은 **조교도** 쓸 수 있다 (2026-10-03 Alan — 위 묶음의 설명).
 * 나머지는 강사·관리자 전용이고 화면마다 requireStaff() 가 한 번 더 막는다.
 */
export const NAV_ADMIN: NavItem[] = NAV_ADMIN_SECTIONS.flatMap((s) => s.items);

/** 그 등급이 쓸 수 있는 관리자 메뉴. 조교는 crew 항목만 */
export function navAdminFor(role?: string | null): NavItem[] {
  return role === "assistant" ? NAV_ADMIN.filter((n) => n.crew) : NAV_ADMIN;
}

/** 그 등급이 쓸 수 있는 관리자 메뉴를 묶음째로 — 햄버거 서랍 · 사이드바가 그린다. 빈 묶음은 뺀다 */
export function navAdminSectionsFor(role?: string | null): NavSection[] {
  return NAV_ADMIN_SECTIONS.map((s) => ({ ...s, items: role === "assistant" ? s.items.filter((n) => n.crew) : s.items })).filter((s) => s.items.length > 0);
}

/**
 * 지금 주소에 켜 둘 메뉴 하나 — **가장 긴 주소**가 이긴다. `/admin/study/plan` 은 `/admin/study`(스터디 신청자)의 아래이기도 해서
 * 앞머리만 보면 둘 다 켜진다 (2026-10-02). 대시보드(`/admin`)는 정확히 그 주소일 때만.
 */
export function activeAdminHref(items: readonly NavItem[], pathname: string): string | null {
  let best: string | null = null;
  for (const n of items) {
    const hit = n.href === "/admin" ? pathname === "/admin" : pathname === n.href || pathname.startsWith(`${n.href}/`);
    if (hit && (best === null || n.href.length > best.length)) best = n.href;
  }
  return best;
}

/**
 * 요청 가로채기(`src/lib/supabase/proxy.ts`)가 `/admin` 아래로 들여보낼지 (2026-09-21).
 * 강사·관리자는 전부, **조교는 자기에게 열린 화면(메뉴의 crew 항목)과 그 아래만.** 판정은 진짜 등급(`profiles.role`)으로 한다.
 * 그 전에는 강사·관리자만 통과시켜서 **조교가 관리자 화면에 하나도 못 들어갔다** — 조교에게 연 화면이 전부 `/my?denied=admin` 으로 튕겼다.
 * 여기를 통과해도 화면마다 `requireStaff()`/`requireCrew()` 가 한 번 더 본다 (예: 교재주문 아래 교재·계좌 설정은 스태프만).
 */
export function canEnterAdminPath(role: string | null | undefined, pathname: string): boolean {
  if (role === "instructor" || role === "admin") return true;
  if (role !== "assistant") return false;
  // **가장 긴 메뉴 주소**로 판정한다 (2026-10-02) — /admin/study/plan(스태프만)은 /admin/study(조교 가능)의 아래지만 다른 화면이다.
  // 앞머리만 보면 조교가 proxy 를 지나 requireStaff() 에서 튕긴다 — 입구에서 미리 막는다
  const best = activeAdminHref(NAV_ADMIN, pathname);
  return best !== null && NAV_ADMIN.some((n) => n.href === best && n.crew === true);
}

/** 조교의 관리자 첫 화면 — 출석 (2026-10-03) */
const ASSISTANT_HOME = "/admin/attendance";

/**
 * 관리자 모드로 들어갈 때의 첫 화면 (2026-09-19).
 * `/admin` 대시보드는 `requireStaff()` 가 막으므로 **조교를 그리로 보내면 곧바로 튕긴다** —
 * 조교는 출석으로 보낸다. 2026-10-28 까지는 "메뉴의 첫 crew 줄" 이었는데, 알림 설정이 운영 묶음(메뉴 맨 앞)으로 조교 메뉴에 들어와
 * 그대로 두면 관리자 모드를 누를 때마다 설정 화면이 떴다. 출석이 메뉴에서 빠지면 메뉴의 첫 줄, 그것도 없으면 학생 모드로.
 */
export function adminHomeFor(role?: string | null): string {
  if (role !== "assistant") return "/admin";
  const items = navAdminFor(role);
  return items.find((n) => n.href === ASSISTANT_HOME)?.href ?? items[0]?.href ?? "/my";
}

// ─── 햄버거 메뉴 (모바일·태블릿) ────────────────────────────────────────────
// 2026-09-18 Alan: 마이페이지 위에 있던 메뉴 줄(대시보드 · 등업신청 · 내 시간표 …)을 없애고
// 햄버거 메뉴에 **묶음으로** 담는다 (첫토익 앱의 수업 · 학습 묶음을 본떴다 — 구조만이고 디자인은 우리 것).
// 목록은 여기 한곳 — 서랍(`MobileMenu`)이 그대로 그린다. 잠금 판정은 `feature` 로 한다.

/** 수강생전용 기능 한 줄. 이름·주소·아이콘은 STUDENT_FEATURES 를 그대로 쓴다 (두 곳에 적지 않는다) */
const featureNav = (key: StudentFeatureKey, label?: string): NavItem => {
  const f = STUDENT_FEATURES.find((x) => x.key === key);
  if (!f) throw new Error(`알 수 없는 수강생전용 기능: ${key}`);
  return { href: f.href, label: label ?? f.label, icon: f.icon, feature: key };
};

export type NavSection = { label: string; items: NavItem[] };

/** 햄버거 메뉴의 묶음 (학생 모드). 관리자 모드는 navAdminSectionsFor(role) — 운영 · 학생 · 수업 편성 · 수업 자료 · 학습 (2026-10-02) */
export const NAV_DRAWER: NavSection[] = [
  // **소개·수강생전용 안내가 맨 위다** (2026-09-19 Alan — "안내 카테고리 안에 소개랑 수강생전용은 맨 위로").
  // 아래로 내려 두면 학습 묶음까지 지나야 나와서, 처음 온 사람이 "여기가 뭐 하는 곳인가" 를 못 찾는다.
  // 연락(카카오톡 · 이메일 · 네이버예약)은 같이 올리지 않고 맨 아래 `연락` 묶음에 남겼다 — 부르신 두 줄만 옮긴다
  {
    label: "안내",
    items: [
      { href: "/", label: "소개", icon: "home" },
      { href: STUDENT_HUB.href, label: "수강생전용 안내", icon: STUDENT_HUB.icon },
    ],
  },
  {
    label: "마이페이지",
    items: [
      { href: "/my", label: "대시보드", icon: "profile" },
      { href: "/my/notifications", label: "알림", icon: "bell" },
      { href: "/my/verify", label: "등업신청", icon: "verify" },
      { href: "/my/profile", label: "내 정보", icon: "profile" },
    ],
  },
  {
    label: "수업",
    items: [
      { href: "/my/class", label: "내 시간표", icon: "calendar" },
      // 현장 수강생 출석 — 찍는 곳(카메라가 바로 켜진다)과 보는 곳(출석 달력 · 연속 출석)을 나눴다
      // (2026-10-01 Alan — "학생들도 본인이 출석을 잘 하고 있는지 확인 할 수 있는 공간이 따로 마련되면 좋겠어!")
      { href: "/my/attendance", label: "출석 찍기", icon: "location" },
      { href: "/my/attendance/record", label: "내 출석", icon: "success" },
      featureNav("live"),
      featureNav("replay"),
      featureNav("lecture"),
    ],
  },
  {
    label: "학습",
    items: [
      featureNav("study", "스터디 신청"),
      { href: "/my/study", label: "내 스터디", icon: "online" },
      featureNav("materials"),
      featureNav("lc-audio"),
      featureNav("homework"),
      featureNav("textbook"),
    ],
  },
  {
    // 맨 위는 허브(카드 세 장 — 2026-10-01 Alan "연락하기 페이지를 누르면 카드 3개만"), 그 아래 세 갈래 그대로 — PC 드롭다운과 같은 목록.
    // 허브 줄이 있어야 좁은 화면에서도 그 페이지에 갈 수 있다 (PC 상단 메뉴의 `연락하기` 글자가 허브 링크다)
    label: "연락",
    items: [{ href: "/contact", label: "연락하기", icon: "bolt" }, ...CONTACT_OPTIONS.map(contactNav)],
  },
];
