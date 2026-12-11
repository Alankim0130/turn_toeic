import { MARK_STYLE, type MarkKind } from "@/lib/attendance-board";
import { cn } from "@/lib/utils";

/**
 * 출석 도장 하나 — 강사 출석 격자와 학생 출석 달력이 함께 쓴다 (2026-10-01).
 * 출석은 체크, 결석은 한 글자(결)다. 예정은 점선 동그라미. (결석은 한 단어 — 2026-10-10 전의 `미`(미출석) 도장은 없다)
 * **지각은 출석 도장(같은 핫핑크 체크) 오른쪽 아래에 하늘색 `지`** 를 붙인다 (2026-12-11 Alan "지각도 출석이라는 표시를 하게 해줘" —
 * 그전에는 하늘색 `지` 도장만이라 출석이 아닌 것처럼 보였다). `지` 는 도장 칸 안쪽에 겹쳐 그려 밖으로 새지 않는다.
 * 모양은 **도형(인라인 SVG)과 글자**뿐이다 — 이모지를 쓰지 않는다. 작은 칸 안에 `sr-only` 를 두지 않고
 * `aria-label` 로 설명한다 (격자는 가로로 밀리는 상자라 절대 위치 자식이 밖으로 새면 화면이 옆으로 밀린다).
 */
export function AttendanceMark({ kind, label, size = "sm" }: { kind: MarkKind; label?: string; size?: "xs" | "sm" | "md" }) {
  const s = MARK_STYLE[kind];
  const dim = size === "md" ? "h-9 w-9 text-sm" : size === "xs" ? "h-5 w-5 text-[10px]" : "h-6 w-6 text-[11px]";
  const text = label ?? s.label;
  const check = kind === "present" || kind === "late";
  // 지각 표시 — 도장 지름의 반쯤, 오른쪽 아래에 흰 테두리로 겹친다
  const badge = size === "md" ? "h-4 w-4 text-[9px]" : size === "xs" ? "h-2.5 w-2.5 text-[6px]" : "h-3 w-3 text-[7px]";
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={cn("relative inline-flex shrink-0 items-center justify-center rounded-full font-black leading-none", dim, s.className)}
    >
      {check ? (
        <svg viewBox="0 0 16 16" aria-hidden className={cn("h-[62%] w-[62%]", kind === "late" && "-translate-x-[8%] -translate-y-[8%]")} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
        </svg>
      ) : (
        s.letter
      )}
      {kind === "late" && (
        <span aria-hidden className={cn("absolute right-0 bottom-0 inline-flex items-center justify-center rounded-full bg-sky-500 leading-none text-white ring-1 ring-white", badge)}>
          {s.letter}
        </span>
      )}
    </span>
  );
}
