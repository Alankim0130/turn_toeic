"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { reorderTeacherFolders } from "@/app/admin/teacher-board/actions";
import { MoveButtons } from "@/components/admin/class-materials/MaterialFilePicker";
import { Icon } from "@/components/ui/Icon";
import { moveFolderStep, moveFolderTo } from "@/lib/teacher-board";
import { cn } from "@/lib/utils";

/** 목록 한 줄 — 자료 수 · 쓰는 달(`meta`)은 서버가 적어 넘긴다 */
export type FolderListRow = { id: number; name: string; meta: string; href: string };

/**
 * 강사 자료 게시판의 **폴더 목록** (왼쪽 칸, 휴대폰은 폴더를 고르기 전 화면).
 * 줄마다 위 · 아래 단추, PC 는 줄을 끌어 놓아도 옮겨진다 (2026-12-02 Alan — "강사게시판 이거 위치이동 가능하도록 해줘", 폴더 목록 화면을 보내며.
 * 그 전에는 폴더를 고른 뒤 오른쪽 머리에만 위 · 아래가 있어 목록에서는 옮길 길이 안 보였다).
 * 둘 다 **바라는 순서 전체**를 `reorderTeacherFolders` 로 보낸다. 누르면 바로 바뀌어 보이고(`useOptimistic`) 실패하면 원래대로 돌아와 까닭을 적는다.
 * 테스트 등급을 켠 동안(`disabled`)에는 옮기지 않는다 — 목록만.
 */
export function FolderList({
  subject,
  folders,
  activeId,
  disabled,
}: {
  subject: "rc" | "lc";
  folders: FolderListRow[];
  activeId: number | null;
  disabled: boolean;
}) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(folders.map((f) => f.id));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<{ id: number; before: boolean } | null>(null);

  const byId = new Map(folders.map((f) => [f.id, f]));
  const rows = shown.map((id) => byId.get(id)).filter((f): f is FolderListRow => !!f);
  const canMove = !disabled && rows.length > 1;

  const commit = (next: number[]) => {
    if (next.length === shown.length && next.every((id, i) => id === shown[i])) return;
    start(async () => {
      setShown(next);
      setError(null);
      try {
        const res = await reorderTeacherFolders(subject, next);
        if (!res.ok) {
          setError(res.error ?? "옮기지 못했어요.");
          router.refresh();
        }
      } catch {
        setError("연결이 끊겼어요. 새로고침한 뒤 다시 해 주세요.");
      }
    });
  };

  /** 끌고 있는 줄을 이 줄의 위 반쪽에 놓으면 앞, 아래 반쪽이면 뒤 */
  const half = (e: React.DragEvent<HTMLLIElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2;
  };
  const endDrag = () => {
    setDragging(null);
    setDrop(null);
  };

  return (
    <>
      <ul className="card divide-y divide-line overflow-hidden" aria-busy={pending || undefined}>
        {rows.map((f, i) => {
          const active = f.id === activeId;
          const mark = drop && dragging !== null && drop.id === f.id && dragging !== f.id ? (drop.before ? "before" : "after") : null;
          return (
            <li
              key={f.id}
              draggable={canMove && !pending}
              title={canMove ? "끌어서 순서를 바꿀 수 있어요" : undefined}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(f.id));
                setDragging(f.id);
              }}
              onDragOver={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const before = half(e);
                if (drop?.id !== f.id || drop.before !== before) setDrop({ id: f.id, before });
              }}
              onDrop={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                commit(moveFolderTo(shown, dragging, f.id, half(e)));
                endDrag();
              }}
              onDragEnd={endDrag}
              className={cn(
                "relative flex items-center transition",
                active ? "bg-brand-50" : "hover:bg-surface",
                dragging === f.id && "opacity-40",
                mark && "after:absolute after:inset-x-3 after:h-0.5 after:rounded-full after:bg-brand-500 after:content-['']",
                mark === "before" ? "after:top-0" : mark === "after" ? "after:bottom-0" : null,
              )}
            >
              <Link
                href={f.href}
                draggable={false}
                aria-current={active ? "page" : undefined}
                className={cn("flex min-w-0 flex-1 items-center gap-3 py-3 pl-4", canMove ? "pr-1" : "pr-4")}
              >
                <Icon name="download" size={20} className="pointer-events-none" />
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-bold leading-snug text-ink [overflow-wrap:anywhere]", active && "text-brand-700")}>{f.name}</span>
                  <span className="mt-0.5 block text-xs text-slate">{f.meta}</span>
                </span>
              </Link>
              {canMove && (
                <span className="pr-2">
                  <MoveButtons
                    name={`${f.name} 폴더`}
                    first={i === 0}
                    last={i === rows.length - 1}
                    disabled={pending}
                    onMove={(step) => commit(moveFolderStep(shown, f.id, step))}
                  />
                </span>
              )}
            </li>
          );
        })}
        {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate">아직 폴더가 없어요. 아래에서 폴더를 더해 주세요.</li>}
      </ul>
      {error && (
        <p role="alert" className="text-xs font-semibold text-red-600">
          {error}
        </p>
      )}
    </>
  );
}
