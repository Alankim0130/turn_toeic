import { PHOTO_MAIN_EDGE, PHOTO_THUMB_EDGE } from "./photo-paths";

/**
 * 사진을 **올리기 전에 브라우저에서 줄인다** (2026-12-09 Alan "사진미리보기 용량을 줄이는 거") — 숙제 사진 · 비대면 인증 사진.
 * 본 사진은 긴 변 2000px JPEG(품질 0.82), 썸네일은 긴 변 480px JPEG(품질 0.72). 이름 규칙 · 까닭은 `photo-paths.ts`.
 *
 * **줄이지 못하면 null** — 부르는 쪽이 원본을 예전처럼 올린다. 학생이 사진을 못 내는 일은 만들지 않는다:
 *  - 브라우저가 못 여는 형식(안드로이드 크롬의 HEIC 등) · 움직이는 GIF(첫 장만 남는다)
 *  - 길게 이어 찍은 화면 — 줄이면 짧은 변이 800px 아래로 내려가 글씨가 안 읽힌다 (`MIN_SHORT_EDGE`)
 *  - 그림판(canvas)을 못 만들거나 JPEG 로 못 바꾼 경우
 *
 * 휴대폰 사진의 돌림 정보(EXIF)는 `<img>` 로 열 때 브라우저가 반영한다 — 줄인 사진은 바로 선 모습으로 저장된다.
 * 투명한 부분(PNG 캡처)은 흰 바탕으로 채운다 (JPEG 에는 투명이 없어 그대로 두면 검게 된다).
 */
export type ShrunkPhoto = { main: Blob; thumb: Blob };

const MAIN_QUALITY = 0.82;
const THUMB_QUALITY = 0.72;
/** 한 번에 그리는 그림판의 긴 변 한도 — 아이폰 사파리는 그림판 넓이가 약 1,670만 px 를 넘으면 빈 그림이 된다 */
const STEP_MAX_EDGE = 4000;
/**
 * 줄인 본 사진의 짧은 변이 이보다 작아지면 줄이지 않고 원본을 올린다 (2026-12-11 점검) — 길게 이어 찍은 화면(1080×6000 · 1170×20000)을
 * 긴 변 2000 에 맞추면 폭이 360 · 117 px 가 되어 선생님이 글씨를 못 읽는다. 보통 휴대폰 화면 캡처(1170×2532 → 924×2000)는 넘는다
 */
const MIN_SHORT_EDGE = 800;

function fit(w: number, h: number, edge: number): [number, number] {
  const s = Math.min(1, edge / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

function paint(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return canvas;
}

/** 반씩 나눠 줄인다 — 한 번에 크게 줄이면 손글씨 · 작은 글자가 깨진다 */
function downscale(src: CanvasImageSource, sw: number, sh: number, edge: number): HTMLCanvasElement {
  let cur = src;
  let [cw, ch] = [sw, sh];
  while (Math.max(cw, ch) > edge * 2) {
    [cw, ch] = fit(cw, ch, Math.max(edge, Math.min(Math.max(cw, ch) / 2, STEP_MAX_EDGE)));
    cur = paint(cur, cw, ch);
  }
  const [w, h] = fit(cw, ch, edge);
  return paint(cur, w, h);
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b && b.size > 0 ? resolve(b) : reject(new Error("toBlob"))), "image/jpeg", quality));
}

export async function shrinkPhoto(file: File): Promise<ShrunkPhoto | null> {
  if (typeof document === "undefined" || !file.type.startsWith("image/") || file.type === "image/gif") return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;
    // 아주 긴 그림 — 줄이면 글씨가 안 읽힌다. 원본을 예전처럼 (부르는 쪽이 원본 이름으로 올리고 화면은 변환으로 본다)
    const [mw, mh] = fit(w, h, PHOTO_MAIN_EDGE);
    if (Math.min(mw, mh) < MIN_SHORT_EDGE && Math.min(w, h) >= MIN_SHORT_EDGE) return null;

    const mainCanvas = downscale(img, w, h, PHOTO_MAIN_EDGE);
    const main = await toJpeg(mainCanvas, MAIN_QUALITY);
    const thumb = await toJpeg(downscale(mainCanvas, mainCanvas.width, mainCanvas.height, PHOTO_THUMB_EDGE), THUMB_QUALITY);
    // 이미 작은 JPEG 는 다시 굽지 않는다 — 줄인 것이 더 크면 화질만 잃는다
    const keepOriginal = file.type === "image/jpeg" && Math.max(w, h) <= PHOTO_MAIN_EDGE && file.size <= main.size;
    return { main: keepOriginal ? file : main, thumb };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
