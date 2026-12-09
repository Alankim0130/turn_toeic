import type { Metadata } from "next";

/**
 * **AI 수업 도우미 바로가기** (2026-12-10 Alan — "챗봇링크만 따로 뺄 수도 있을까? 카카오채널에서 바로가기 작업하고 싶어").
 * 화면은 루트 레이아웃의 `ChatWidget` 이 이 주소(`CHAT_PAGE`)를 보고 처음부터 화면 전체로 연 창이다 — 이 페이지는 제목 · 미리보기(카카오 링크 카드)만 정한다.
 * 답 · 한도 · 기록은 사이트 안의 챗봇과 같다 (`docs/rules/chatbot.md`).
 */
export const metadata: Metadata = {
  title: "AI 수업 도우미",
  description: "역전토익 개강일 · 시간표 · 특강 일정, 숙제 · 출석 · 등업 방법, 학원 위치를 AI 수업 도우미에게 바로 물어보세요.",
  alternates: { canonical: "/chat" },
  openGraph: {
    title: "AI 수업 도우미 | 역전토익",
    description: "개강일 · 시간표 · 특강 일정, 숙제 · 출석 · 등업 방법을 바로 물어보세요.",
    url: "/chat",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "역전토익" }],
  },
};

export default function ChatPage() {
  return <h1 className="sr-only">역전토익 AI 수업 도우미</h1>;
}
