/**
 * **브라우저에서 줄여 올린 사진**의 저장 이름 (2026-12-09 Alan "사진미리보기 용량을 줄이는 거").
 *
 * 숙제 사진 · 비대면 인증 사진은 올리기 전에 휴대폰에서 줄인다 (`photo-shrink.ts`) — 본 사진(긴 변 2000px JPEG)과
 * 작은 썸네일(긴 변 480px) 두 장을 같은 폴더에 올린다:
 *  - 본 사진 `{uuid}-c.jpg` — DB(`homework_files` · `study_checkin_files`)에 적히는 것은 이것 하나다
 *  - 썸네일 `{uuid}-c.t.jpg` — DB 에 적지 않는다. 이름이 본 사진에서 정해지므로 따로 적을 까닭이 없다
 *
 * **까닭**: 예전에는 원본(한 장 수 MB)을 그대로 올리고 화면이 `?w=` 로 Supabase 이미지 변환을 불렀다. 변환은 한 달에 원본 100장까지만
 * 요금에 들어 있고 넘으면 1,000장에 5달러다 — 2026-12 실측 한 달 12,329장(방학 600명이면 3만 장 남짓). 이제 새 사진은 변환을 부르지 않는다
 * (`/files/{kind}/{id}` 가 이 이름을 보고 썸네일 · 본 사진을 그대로 준다).
 *
 * 줄이지 못한 사진(브라우저가 못 여는 HEIC · GIF 등)은 예전처럼 원본 이름(`{uuid}.heic`)으로 올라가고 예전처럼 변환으로 본다.
 */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MAIN = new RegExp(`(?:^|/)${UUID}-c\\.jpg$`);

/** 본 사진의 긴 변 (px). 숙제 글씨가 또렷하게 읽히는 크기 */
export const PHOTO_MAIN_EDGE = 2000;
/** 썸네일의 긴 변 (px). 화면의 작은 칸(가장 큰 것이 300px)을 고해상도 화면에서도 채운다 */
export const PHOTO_THUMB_EDGE = 480;

/** 새로 줄여 올릴 사진 한 장의 두 경로 */
export function shrunkPhotoPaths(folder: string, id: string = crypto.randomUUID()) {
  return { main: `${folder}/${id}-c.jpg`, thumb: `${folder}/${id}-c.t.jpg` };
}

/** 줄여 올린 사진의 본 사진 경로인가 */
export const isShrunkPhotoPath = (path: string) => MAIN.test(path);

/** 본 사진 경로 → 썸네일 경로. 줄여 올린 사진이 아니면 null */
export function thumbPathOf(path: string): string | null {
  return isShrunkPhotoPath(path) ? path.replace(/-c\.jpg$/, "-c.t.jpg") : null;
}

/** 지울 경로 목록에 썸네일도 붙인다 — 제출 취소 · 인증 지우기 · 30일 삭제 · 업로드 실패 정리가 모두 이것을 거친다 */
export function withThumbPaths(paths: readonly string[]): string[] {
  return paths.flatMap((p) => {
    const thumb = thumbPathOf(p);
    return thumb ? [p, thumb] : [p];
  });
}

/**
 * 화면이 `?w=` 로 달라는 크기에 줄 파일 — 썸네일 크기 이하면 썸네일, 그보다 크면 본 사진.
 * 변환을 부르지 않으므로 정확한 크기가 아니라 "이보다 작지 않은 것" 을 준다 (화면은 object-cover · contain 으로 맞춘다).
 */
export function shrunkPathForWidth(path: string, width: number): string {
  const thumb = thumbPathOf(path);
  return thumb && width > 0 && width <= PHOTO_THUMB_EDGE ? thumb : path;
}

/** 줄여 올린 사진의 파일 이름 — 내용이 JPEG 이므로 확장자를 `.jpg` 로 (받기 이름이 `.HEIC` 로 남으면 열리지 않는다) */
export function jpgName(name: string): string {
  const base = name.replace(/\.[^./\\]{1,8}$/, "").trim();
  return `${base || "사진"}.jpg`;
}
