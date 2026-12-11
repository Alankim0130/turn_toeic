import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isShrunkPhotoPath, jpgName, PHOTO_THUMB_EDGE, shrunkPathForWidth, shrunkPhotoPaths, thumbPathOf, withThumbPaths } from "./photo-paths";
import { shrinkPhoto } from "./photo-shrink";
import { isPastRetention, PURGED_NOTE, STUDENT_FILE_RETENTION_DAYS, studentFilePurgeCutoff } from "./student-file-retention";
import { objectName } from "./upload";

/**
 * 숙제 · 비대면 인증 사진 — **브라우저에서 줄여 올리기** 와 **30일 뒤 삭제** (2026-12-09 Alan "사진미리보기 용량을 줄이는 거.
 * 저장하는거는 한달이 지나면 삭제해버리자").
 *  - 줄여 올린 사진(`{uuid}-c.jpg` + 썸네일 `-c.t.jpg`)은 `/files` 가 Supabase 이미지 변환 없이 준다 — 변환은 한 달 100장까지만 요금에 든다
 *  - 30일이 지난 파일은 크론이 저장소에서 지우고(`purged_at`), 화면 · 파일 주소는 올린 시각으로 "보관 기간 30일이 지나 지웠어요" 를 띄운다
 */

const read = (p: string) => readFileSync(p, "utf8");
const UID = "11111111-2222-4333-8444-555555555555";
const ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("줄여 올린 사진의 이름", () => {
  it("본 사진 `{uuid}-c.jpg` · 썸네일 `{uuid}-c.t.jpg` — 같은 폴더", () => {
    const p = shrunkPhotoPaths(`${UID}/650/rc`, ID);
    expect(p).toEqual({ main: `${UID}/650/rc/${ID}-c.jpg`, thumb: `${UID}/650/rc/${ID}-c.t.jpg` });
    expect(isShrunkPhotoPath(p.main)).toBe(true);
    expect(isShrunkPhotoPath(p.thumb)).toBe(false);
    expect(thumbPathOf(p.main)).toBe(p.thumb);
    expect(shrunkPhotoPaths("f").main).toMatch(/^f\/[0-9a-f-]{36}-c\.jpg$/);
  });

  it("예전 이름(`{uuid}.jpg` — objectName)은 줄인 사진이 아니다 — 예전처럼 변환으로 본다", () => {
    for (let i = 0; i < 50; i++) {
      const old = `${UID}/${objectName({ name: "IMG_0001.jpg" })}`;
      expect(isShrunkPhotoPath(old)).toBe(false);
      expect(thumbPathOf(old)).toBeNull();
    }
    expect(isShrunkPhotoPath(`${UID}/abc-c.jpg`)).toBe(false);
    expect(isShrunkPhotoPath(`${UID}/${ID}-c.jpeg`)).toBe(false);
  });

  it("지울 때는 썸네일도 — 예전 사진 · 음성은 그대로 한 개", () => {
    const main = `${UID}/${ID}-c.jpg`;
    expect(withThumbPaths([main, `${UID}/x.m4a`, `${UID}/y.png`])).toEqual([main, `${UID}/${ID}-c.t.jpg`, `${UID}/x.m4a`, `${UID}/y.png`]);
    expect(withThumbPaths([])).toEqual([]);
  });

  it("?w= 가 썸네일 크기 이하면 썸네일, 크면 본 사진", () => {
    const main = `${UID}/${ID}-c.jpg`;
    expect(shrunkPathForWidth(main, 200)).toBe(`${UID}/${ID}-c.t.jpg`);
    expect(shrunkPathForWidth(main, 300)).toBe(`${UID}/${ID}-c.t.jpg`);
    expect(shrunkPathForWidth(main, PHOTO_THUMB_EDGE)).toBe(`${UID}/${ID}-c.t.jpg`);
    expect(shrunkPathForWidth(main, PHOTO_THUMB_EDGE + 1)).toBe(main);
    expect(shrunkPathForWidth(main, 1200)).toBe(main);
    expect(shrunkPathForWidth(`${UID}/old.png`, 200)).toBe(`${UID}/old.png`);
  });

  it("파일 이름은 .jpg 로 — 받은 파일이 .HEIC 로 남으면 안 열린다", () => {
    expect(jpgName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(jpgName("풀이 사진.png")).toBe("풀이 사진.jpg");
    expect(jpgName("scan")).toBe("scan.jpg");
    expect(jpgName(".png")).toBe("사진.jpg");
  });

  it("줄일 수 없는 곳(그림판 없음) · GIF · 사진 아님은 null — 원본을 예전처럼 올린다", async () => {
    expect(await shrinkPhoto(new File(["x"], "a.jpg", { type: "image/jpeg" }))).toBeNull();
    expect(await shrinkPhoto(new File(["x"], "a.gif", { type: "image/gif" }))).toBeNull();
    expect(await shrinkPhoto(new File(["x"], "a.m4a", { type: "audio/mp4" }))).toBeNull();
  });
});

describe("업로드 · 취소가 줄인 사진을 쓰고 썸네일까지 지운다", () => {
  it("숙제 사진 · 인증 사진은 uploadPhoto, 숙제 음성은 그대로", () => {
    const hw = read("src/components/my/homework/HomeworkUploadForm.tsx");
    expect(hw).toContain('p.type.startsWith("image/") ? await uploadPhoto(BUCKET, folder, p.file, p.type) : await uploadFile(BUCKET, `${folder}/${objectName(p.file)}`, p.file, p.type)');
    const ck = read("src/components/my/study/CheckinPanel.tsx");
    expect(ck).toContain("uploaded.push(await uploadPhoto(CHECKIN_BUCKET, folder, photos[i].file));");
    expect(ck).not.toContain("uploadFile(");
  });

  it("uploadPhoto — 썸네일을 먼저, 본 사진이 실패하면 썸네일을 지우고 던진다 · 줄이지 못하면 원본", () => {
    const src = read("src/lib/upload-client.ts");
    const body = src.slice(src.indexOf("export async function uploadPhoto"), src.indexOf("export async function removeUploaded"));
    expect(body).toContain("if (!small) return uploadFile(bucket, `${folder}/${objectName(file)}`, file, type);");
    expect(body.indexOf("paths.thumb")).toBeLessThan(body.indexOf("paths.main"));
    expect(body).toContain("await removeUploaded(bucket, [paths.thumb]);");
    expect(src).toContain("remove(withThumbPaths(paths))");
  });

  it("제출 취소 · 인증 지우기가 썸네일도 지운다", () => {
    expect(read("src/app/my/homework/actions.ts")).toContain("supabase.storage.from(BUCKET).remove(withThumbPaths(files.map((f) => f.file_path)))");
    expect(read("src/app/my/study/actions.ts")).toContain("supabase.storage.from(CHECKIN_BUCKET).remove(withThumbPaths(paths))");
  });
});

describe("보관 기간 30일", () => {
  const now = new Date("2026-12-09T03:00:00Z");
  it("올린 지 30일이 지나면 지난 것 — 크론의 기준과 같다", () => {
    expect(STUDENT_FILE_RETENTION_DAYS).toBe(30);
    expect(PURGED_NOTE).toBe("보관 기간 30일이 지나 지웠어요");
    expect(studentFilePurgeCutoff(now)).toBe("2026-11-09T03:00:00.000Z");
    expect(isPastRetention("2026-11-09T02:59:59Z", now)).toBe(true);
    expect(isPastRetention("2026-11-09T03:00:00Z", now)).toBe(false);
    expect(isPastRetention("2026-12-01T00:00:00+09:00", now)).toBe(false);
    expect(isPastRetention(null, now)).toBe(false);
    expect(isPastRetention("이상한 값", now)).toBe(false);
  });

  it("개인정보처리방침이 30일을 적는다", () => {
    const privacy = read("src/app/(public)/privacy/page.tsx");
    expect(privacy).toContain("{STUDENT_FILE_RETENTION_DAYS}일");
    expect(privacy).toContain("숙제 사진 · 음성 파일과 비대면 스터디 인증 사진");
  });

  it("화면 — 학생 카드 · 숙제점검 · 인증 게시판이 지난 파일을 빼고 같은 문구를 띄운다 (개수는 그대로)", () => {
    const card = read("src/components/my/homework/SubmissionCard.tsx");
    expect(card).toContain("const files = all.filter((f) => !isPastRetention(f.created_at));");
    expect(card).toContain("{homeworkFilesLabel(gone)} · {PURGED_NOTE}");
    const hw = read("src/app/admin/homework/page.tsx");
    expect(hw).toContain("const kept = files.filter((f) => !isPastRetention(f.created_at));");
    expect(hw).toContain("homeworkFilesLabel(files)");
    expect(hw).toContain("purged: files.length - kept.length,");
    expect(read("src/components/admin/homework/HomeworkDetail.tsx")).toContain("{PURGED_NOTE}");
    const ck = read("src/app/admin/study-checkins/page.tsx");
    expect(ck).toContain("`사진 ${sorted.length}장`");
    expect(ck).toContain("purged: sorted.length - photos.length,");
    expect(read("src/components/admin/study-checkins/CheckinBoard.tsx")).toContain('{row.purged > 0 ? PURGED_NOTE : "올린 사진이 없어요."}');
  });
});

describe("마이그레이션 · 크론 등록", () => {
  const sql = read("supabase/migrations/20261209130000_student_file_retention.sql");
  it("purged_at 칸 · 학생 insert 는 칸 단위 (purged_at 을 학생이 못 채운다)", () => {
    expect(sql).toContain("alter table public.homework_files add column if not exists purged_at timestamptz;");
    expect(sql).toContain("alter table public.study_checkin_files add column if not exists purged_at timestamptz;");
    expect(sql).toContain("revoke insert on public.homework_files from authenticated;");
    expect(sql).toContain("grant insert (submission_id, file_path, file_name, file_size, content_type) on public.homework_files to authenticated;");
    expect(sql).toContain("revoke insert on public.study_checkin_files from authenticated;");
    expect(sql).toContain("grant insert (checkin_id, file_path, file_name, file_size, content_type) on public.study_checkin_files to authenticated;");
    // 앱이 넣는 칸이 grant 와 같다
    expect(read("src/app/my/homework/actions.ts")).toContain("({ submission_id: created.id, file_path: f.path, file_name: String(f.name).slice(0, 200), file_size: f.size, content_type: f.type })");
    expect(read("src/app/my/study/actions.ts")).toContain("({ checkin_id: created.id, file_path: f.path, file_name: String(f.name).slice(0, 200), file_size: f.size, content_type: f.type })");
  });

  it("Vercel 크론 · 인수인계 문서에 있다", () => {
    expect(read("vercel.ts")).toContain('{ path: "/api/cron/purge-student-files", schedule: "30 18 * * *" }');
    const handover = read("docs/HANDOVER.md");
    expect(handover).toContain("purge-student-files");
  });
});

/* ---------- /files 라우트 ---------- */

type FileRow = { file_path: string; file_name: string; content_type: string; created_at: string };
const files = vi.hoisted(() => ({
  row: null as FileRow | null,
  cols: "" as string,
  table: "" as string,
  signs: [] as { bucket: string; path: string; transform: unknown }[],
  missing: new Set<string>(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: UID } } }) },
    from: (table: string) => ({
      select: (cols: string) => {
        files.table = table;
        files.cols = cols;
        return { eq: () => ({ maybeSingle: async () => ({ data: files.row, error: null }) }) };
      },
    }),
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, _exp: number, opts?: { transform?: unknown }) => {
          files.signs.push({ bucket, path, transform: opts?.transform });
          if (files.missing.has(path)) return { data: null, error: { message: "Object not found" } };
          return { data: { signedUrl: `https://x.supabase.co/sign/${bucket}/${path}?token=t` }, error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/stable-signed-url", () => ({ COVER_REDIRECT_MAX_AGE: 1, stableCoverUrl: async () => "https://x/cover" }));

const { GET: getFile } = await import("@/app/files/[kind]/[id]/route");

async function open(kind: string, query = "") {
  const res = await getFile(new NextRequest(`https://winner.test/files/${kind}/7${query}`), { params: Promise.resolve({ kind, id: "7" }) });
  return { status: res.status, location: res.headers.get("location"), text: res.status >= 400 ? await res.text() : "", res };
}

describe("/files — 줄인 사진은 변환 없이, 30일 지난 파일은 410", () => {
  const fresh = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  beforeEach(() => {
    files.signs = [];
    files.missing = new Set();
  });

  it("줄인 숙제 사진 — 썸네일 크기는 썸네일 파일, 크게는 본 사진, 둘 다 변환 없음", async () => {
    files.row = { file_path: `${UID}/650/rc/${ID}-c.jpg`, file_name: "a.jpg", content_type: "image/jpeg", created_at: fresh };
    expect((await open("homework", "?w=300")).location).toContain(`/homework/${UID}/650/rc/${ID}-c.t.jpg`);
    expect((await open("homework", "?w=1200")).location).toContain(`/homework/${UID}/650/rc/${ID}-c.jpg`);
    expect((await open("homework")).location).toContain(`${ID}-c.jpg?token=t`);
    expect(files.signs.every((s) => s.transform === undefined)).toBe(true);
    expect(files.cols).toBe("file_path, file_name, content_type, created_at");
  });

  it("썸네일이 없으면 본 사진으로 — 사진이 깨지지 않는다", async () => {
    files.row = { file_path: `${UID}/9/${ID}-c.jpg`, file_name: "a.jpg", content_type: "image/jpeg", created_at: fresh };
    files.missing.add(`${UID}/9/${ID}-c.t.jpg`);
    const r = await open("checkin", "?w=200");
    expect(r.location).toContain(`/study-checkins/${UID}/9/${ID}-c.jpg`);
    expect(files.table).toBe("study_checkin_files");
  });

  it("예전 사진은 예전처럼 변환", async () => {
    files.row = { file_path: `${UID}/650/rc/${ID}.png`, file_name: "a.png", content_type: "image/png", created_at: fresh };
    await open("homework", "?w=300");
    expect(files.signs.at(-1)).toEqual({ bucket: "homework", path: `${UID}/650/rc/${ID}.png`, transform: { width: 300, resize: "contain", quality: 70 } });
  });

  it("받기는 원래 이름 그대로", async () => {
    files.row = { file_path: `${UID}/650/rc/${ID}-c.jpg`, file_name: "풀이.jpg", content_type: "image/jpeg", created_at: fresh };
    expect((await open("homework", "?download=1")).location).toContain(`&download=${encodeURIComponent("풀이.jpg")}`);
  });

  it("올린 지 30일이 지난 숙제 · 인증 파일은 410 과 문구 (음성도)", async () => {
    const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    files.row = { file_path: `${UID}/650/rc/${ID}.m4a`, file_name: "a.m4a", content_type: "audio/mp4", created_at: old };
    const r = await open("homework");
    expect(r.status).toBe(410);
    expect(r.text).toBe(`${PURGED_NOTE}.`);
    expect(r.res.headers.get("x-file-message")).toBe("1");
    expect(files.signs).toHaveLength(0);
    files.row = { file_path: `${UID}/9/${ID}-c.jpg`, file_name: "a.jpg", content_type: "image/jpeg", created_at: old };
    expect((await open("checkin", "?w=200")).status).toBe(410);
  });

  it("다른 파일(수업자료 등)은 올린 시각과 상관없다", async () => {
    files.row = { file_path: "m/a.pdf", file_name: "a.pdf", content_type: "application/pdf", created_at: "2020-01-01T00:00:00Z" };
    const r = await open("class");
    expect(r.status).toBe(302);
    expect(files.cols).toBe("file_path, file_name, content_type");
  });
});

/* ---------- 30일 삭제 크론 ---------- */

type Row = { id: number; file_path: string; created_at: string; purged_at: string | null };
const cron = vi.hoisted(() => ({
  admin: null as unknown,
  removed: [] as { bucket: string; paths: string[] }[],
  removeFail: false,
  markNoop: false,
  chatPruned: [] as string[],
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => cron.admin }));
vi.mock("@/lib/cron-auth", () => ({ authorizedCron: () => true }));

function fakeAdmin(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const rows = tables[table] ?? [];
    const filters: ((r: Row) => boolean)[] = [];
    let limit = Infinity;
    let patch: Partial<Row> | null = null;
    const b = {
      select: () => b,
      is: (c: keyof Row, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
      lt: (c: keyof Row, v: string) => (filters.push((r) => String(r[c]) < v), b),
      order: () => b,
      limit: (n: number) => ((limit = n), b),
      in: (c: keyof Row, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
      update: (p: Partial<Row>) => ((patch = p), b),
      delete: () => (cron.chatPruned.push(table), b),
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) => {
        const hit = rows.filter((r) => filters.every((f) => f(r))).slice(0, limit);
        if (patch) {
          if (cron.markNoop) return Promise.resolve({ data: [], error: null }).then(resolve);
          for (const r of hit) Object.assign(r, patch);
        }
        return Promise.resolve({ data: hit.map((r) => ({ ...r })), error: null }).then(resolve);
      },
    };
    return b;
  };
  return {
    from,
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          if (cron.removeFail) return { data: null, error: { message: "storage down" } };
          cron.removed.push({ bucket, paths });
          return { data: [], error: null };
        },
      }),
    },
  };
}

const { GET: purge } = await import("@/app/api/cron/purge-student-files/route");

describe("30일 삭제 크론 (/api/cron/purge-student-files)", () => {
  const OLD = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
  const NEW = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const hw = (i: number, created = OLD, shrunk = false): Row => ({
    id: i,
    file_path: shrunk ? `${UID}/650/rc/${ID.slice(0, 24)}${String(i).padStart(12, "0")}-c.jpg` : `${UID}/650/rc/f${i}.jpg`,
    created_at: created,
    purged_at: null,
  });

  async function run(tables: Record<string, Row[]>) {
    cron.removed = [];
    cron.admin = fakeAdmin(tables);
    const res = await purge(new Request("https://winner.test/api/cron/purge-student-files") as never);
    return { status: res.status, body: (await res.json()) as { ok: boolean; purged: Record<string, number>; error?: string } };
  }

  beforeEach(() => {
    cron.removeFail = false;
    cron.markNoop = false;
  });

  it("30일 지난 것만 — 숙제 · 인증 둘 다, 500개씩 나눠 전부, 줄여 올린 사진은 썸네일도", async () => {
    const homework = [...Array.from({ length: 1203 }, (_, i) => hw(i + 1, OLD, i % 2 === 0)), hw(5000, NEW)];
    const checkins = [hw(1, OLD, true), hw(2, NEW, true)];
    const { status, body } = await run({ homework_files: homework, study_checkin_files: checkins });
    expect(status).toBe(200);
    expect(body.purged).toEqual({ homework_files: 1203, study_checkin_files: 1 });
    expect(homework.filter((r) => r.purged_at).length).toBe(1203);
    expect(homework.find((r) => r.id === 5000)?.purged_at).toBeNull();
    expect(checkins[1].purged_at).toBeNull();
    const hwRemoved = cron.removed.filter((r) => r.bucket === "homework").flatMap((r) => r.paths);
    expect(hwRemoved).toContain(homework[0].file_path.replace(/-c\.jpg$/, "-c.t.jpg"));
    expect(hwRemoved).toHaveLength(1203 + 602);
    expect(Math.max(...cron.removed.map((r) => r.paths.length))).toBeLessThanOrEqual(1000);
    expect(cron.removed.filter((r) => r.bucket === "study-checkins").flatMap((r) => r.paths)).toEqual([checkins[0].file_path, checkins[0].file_path.replace(/-c\.jpg$/, "-c.t.jpg")]);
  });

  it("저장소에서 못 지우면 지운 표시를 남기지 않는다 — 다음 날 다시", async () => {
    cron.removeFail = true;
    const rows = [hw(1), hw(2)];
    const { status, body } = await run({ homework_files: rows, study_checkin_files: [] });
    expect(status).toBe(500);
    expect(body.ok).toBe(false);
    expect(rows.every((r) => r.purged_at === null)).toBe(true);
  });

  it("표시가 한 줄도 안 남으면 멈춘다 — 같은 줄을 끝없이 다시 집지 않는다", async () => {
    cron.markNoop = true;
    const { status, body } = await run({ homework_files: [hw(1), hw(2)], study_checkin_files: [] });
    expect(status).toBe(500);
    expect(body.error).toContain("지운 표시");
    expect(cron.removed).toHaveLength(1);
  });

  it("같은 새벽에 90일 지난 수업 도우미 대화도 지운다 (2026-12-11 — 적을 때만 지우면 챗봇이 쉬는 동안 남았다)", async () => {
    cron.chatPruned = [];
    const { body } = await run({ homework_files: [], study_checkin_files: [] });
    expect(cron.chatPruned).toEqual(["chat_logs"]);
    expect(body).toMatchObject({ ok: true, chatLogsPruned: true });
  });

  it("지울 것이 없으면 그대로 끝", async () => {
    const { status, body } = await run({ homework_files: [hw(1, NEW)], study_checkin_files: [] });
    expect(status).toBe(200);
    expect(body.purged).toEqual({ homework_files: 0, study_checkin_files: 0 });
    expect(cron.removed).toHaveLength(0);
  });
});
