// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * 강사 자료 게시판 — 폴더 목록에서 바로 옮기기 (2026-12-02 Alan "강사게시판 이거 위치이동 가능하도록 해줘", 폴더 목록 화면을 보내며).
 * 진짜 목록을 jsdom 으로 눌러 · 끌어 본다 — 서버 액션만 가짜다.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answer = { ok: boolean; error?: string };
const h = vi.hoisted(() => ({ calls: [] as [string, number[]][], release: null as ((a: Answer) => void) | null, refreshed: 0 }));

vi.mock("@/app/admin/teacher-board/actions", () => ({
  reorderTeacherFolders: (subject: string, ids: number[]) => {
    h.calls.push([subject, ids]);
    return new Promise<Answer>((resolve) => {
      h.release = resolve;
    });
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void h.refreshed++, push: () => {} }) }));
vi.mock("@/components/ui/Icon", () => ({ Icon: () => null }));

const { FolderList } = await import("@/components/admin/teacher-board/FolderList");

const folders = [
  { id: 1, name: "강사게시판 850+ 하", meta: "자료 3개", href: "/admin/teacher-board?subject=lc&folder=1" },
  { id: 2, name: "강사게시판 850+ 파", meta: "자료 0개", href: "/admin/teacher-board?subject=lc&folder=2" },
  { id: 3, name: "강사게시판 850+F", meta: "자료 0개 · 12월 850 A", href: "/admin/teacher-board?subject=lc&folder=3" },
];

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  h.calls = [];
  h.release = null;
  h.refreshed = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

const draw = (disabled = false) => act(() => root!.render(createElement(FolderList, { subject: "lc", folders, activeId: 3, disabled })));
const names = () => [...document.querySelectorAll("li a")].map((a) => a.querySelector("span span")?.textContent);
const rows = () => [...document.querySelectorAll<HTMLLIElement>("li")];
const arrow = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const answer = (a: Answer) =>
  act(async () => {
    h.release?.(a);
    await new Promise((r) => setTimeout(r, 0));
  });

/** 끌기 — 줄 높이 40, 위 반쪽(clientY 5)이면 앞 · 아래 반쪽(35)이면 뒤 */
function drag(from: HTMLLIElement, to: HTMLLIElement, clientY: number) {
  const fire = (el: Element, type: string, y = 0) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: y });
    Object.defineProperty(e, "dataTransfer", { value: { setData: () => {}, effectAllowed: "", dropEffect: "" } });
    el.dispatchEvent(e);
  };
  to.getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 300, width: 300, x: 0, y: 0, toJSON: () => ({}) });
  act(() => fire(from, "dragstart"));
  act(() => fire(to, "dragover", clientY));
  act(() => fire(to, "drop", clientY));
  act(() => fire(from, "dragend"));
}

describe("강사 자료 게시판 — 폴더 목록에서 옮기기", () => {
  it("줄마다 위 · 아래 — 맨 위의 위 · 맨 아래의 아래는 흐리다. 폴더 이름은 그 폴더로 가는 주소", () => {
    draw();
    expect(names()).toEqual(folders.map((f) => f.name));
    expect(document.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(folders[2].href);
    expect(arrow("강사게시판 850+ 하 폴더 위로")?.disabled).toBe(true);
    expect(arrow("강사게시판 850+ 하 폴더 아래로")?.disabled).toBe(false);
    expect(arrow("강사게시판 850+F 폴더 아래로")?.disabled).toBe(true);
    expect(rows().every((li) => li.draggable)).toBe(true);
  });

  it("아래로 — 바라는 순서 전체를 보내고 바로 바뀌어 보인다. 실패하면 원래대로 돌아와 까닭을 적는다", async () => {
    draw();
    act(() => arrow("강사게시판 850+ 파 폴더 아래로")!.click());
    expect(h.calls).toEqual([["lc", [1, 3, 2]]]);
    expect(names()).toEqual(["강사게시판 850+ 하", "강사게시판 850+F", "강사게시판 850+ 파"]);
    expect(arrow("강사게시판 850+F 폴더 위로")?.disabled).toBe(true); // 보내는 동안은 못 누른다
    await answer({ ok: false, error: "그 사이 폴더가 더해지거나 지워졌어요. 새로고침한 뒤 다시 옮겨 주세요." });
    expect(names()).toEqual(folders.map((f) => f.name));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("새로고침한 뒤 다시 옮겨 주세요");
    expect(h.refreshed).toBe(1);
  });

  it("PC 끌어 놓기 — 맨 아래 줄을 맨 위 줄의 위 반쪽에 놓으면 맨 앞, 아래 반쪽이면 그 뒤", async () => {
    draw();
    drag(rows()[2], rows()[0], 5);
    expect(h.calls).toEqual([["lc", [3, 1, 2]]]);
    await answer({ ok: true });
    draw();
    drag(rows()[2], rows()[0], 35);
    expect(h.calls[1]).toEqual(["lc", [1, 3, 2]]);
    await answer({ ok: true });
  });

  it("제자리에 놓으면 보내지 않는다", () => {
    draw();
    drag(rows()[1], rows()[2], 5); // 파 를 F 앞에 — 이미 거기다
    drag(rows()[1], rows()[1], 35);
    expect(h.calls).toEqual([]);
  });

  it("테스트 등급을 켠 동안에는 목록만 — 단추도 끌기도 없다", () => {
    draw(true);
    expect(document.querySelectorAll("button")).toHaveLength(0);
    expect(rows().some((li) => li.draggable)).toBe(false);
  });
});
