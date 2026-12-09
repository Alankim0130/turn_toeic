import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * 힉스필드로 제작한 아이콘 (public/icons/*.png). 이모지 대신 항상 이 컴포넌트를 쓴다.
 * 새 아이콘이 필요하면 같은 스타일로 생성해 public/icons 에 추가한다.
 */
export type IconName =
  | "home" | "verify" | "live" | "textbook" | "replay" | "study" | "contact" | "admin"
  | "students" | "orders" | "analytics" | "timeslot" | "profile" | "calendar" | "upload"
  | "success" | "warning" | "logout" | "login" | "location" | "rank1" | "target" | "bolt"
  | "offline" | "online" | "vocab" | "homework" | "headphones" | "download"
  | "lock" | "exclusive" | "bell"
  | "rc" | "lc" | "camera"
  // 수업 도우미 챗봇 (2026-12-09 Alan "AI챗봇이라는 느낌이 조금 없어" — 말풍선 속 로봇, 힉스필드 GPT Image 2.6)
  | "chatbot"
  // 랜딩 YBM 후기 태그 8칸 (2026-10-01, Stats.tsx 의 TAG_ICON)
  | "tag-curriculum" | "tag-feedback" | "tag-goal" | "tag-trend" | "tag-growth" | "tag-practice" | "tag-recommend" | "tag-vibe";

export function Icon({
  name,
  size = 24,
  className,
  priority,
}: {
  name: IconName | string;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={`/icons/${name}.png`}
      alt=""
      aria-hidden
      // 관리자 모드가 이 표시로 아이콘의 핑크를 토스 파랑으로 돌린다 (globals.css "관리자 모드 = 토스 모양") — next/image 가 src 를 바꿔 주소로는 못 고른다
      data-icon=""
      width={size}
      height={size}
      priority={priority}
      className={cn("inline-block max-w-none shrink-0 select-none", className)}
      /**
       * 아이콘 원본은 정사각형이다. Tailwind preflight 가 img 에 height:auto 를 주기 때문에
       * flex 컨테이너(기본 align-items:stretch) 안에서는 세로로 늘어나 찌그러진다.
       * 가로·세로를 CSS 로 못박아 어디에 놓아도 비율이 그대로 유지되게 한다.
       * preflight 의 `max-width: 100%` 도 끈다(`max-w-none`) — 감싼 칸이 아이콘보다 좁아지면 세로는 그대로인데 가로만 줄어
       * 홀쭉하게 찌그러졌다 (2026-10-14 휴대폰 화면 제목 아이콘). 칸이 좁으면 찌그러지는 대신 넘친다.
       */
      style={{ width: size, height: size }}
    />
  );
}
