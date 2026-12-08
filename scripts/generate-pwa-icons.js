// scripts/generate-pwa-icons.js
/* eslint-env node */
/*
 * PWA 아이콘 생성 (일회성 — 산출 PNG는 public/에 커밋한다)
 *
 * 아이콘 디자인의 원본이라 남긴다(A7-046). 디자인을 바꿀 때만 다시 돌리고, npm 스크립트는 두지 않는다.
 * sharp는 package.json에 없다 — next의 optionalDependencies(sharp ^0.34.3 || ^0.35.5)로 함께 설치된다.
 * 플랫폼 바이너리가 없어 설치되지 않았으면 `npm install --no-save sharp`로 받은 뒤 돌린다(package.json은 바뀌지 않는다).
 * 2026-11-30 확인: sharp 0.35.5로 돌리면 커밋된 PNG 4개가 바이트까지 같게 다시 나온다.
 *
 * 사용: node scripts/generate-pwa-icons.js
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const sharp = require("sharp");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const fs = require("node:fs");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const path = require("node:path");

const BRAND = "#3B82F6";
const BRAND_DARK = "#1D4ED8";

/** 달력 글리프 (좌표계 512 기준, 중앙 배치) */
function calendarGlyph(scale = 1) {
  const g = (n) => 256 + (n - 256) * scale;
  const s = (n) => n * scale;
  return `
    <!-- 바인더 링 -->
    <rect x="${g(164)}" y="${g(104)}" width="${s(28)}" height="${s(72)}" rx="${s(14)}" fill="#ffffff"/>
    <rect x="${g(320)}" y="${g(104)}" width="${s(28)}" height="${s(72)}" rx="${s(14)}" fill="#ffffff"/>
    <!-- 달력 본체 -->
    <rect x="${g(104)}" y="${g(144)}" width="${s(304)}" height="${s(256)}" rx="${s(36)}" fill="#ffffff"/>
    <!-- 헤더 밴드 -->
    <path d="M ${g(104)} ${g(180)}
             a ${s(36)} ${s(36)} 0 0 1 ${s(36)} -${s(36)}
             h ${s(232)}
             a ${s(36)} ${s(36)} 0 0 1 ${s(36)} ${s(36)}
             v ${s(44)} h -${s(304)} z" fill="${BRAND_DARK}"/>
    <!-- 날짜 점 (2행 3열, 마지막 점 강조) -->
    <rect x="${g(148)}" y="${g(260)}" width="${s(52)}" height="${s(44)}" rx="${s(12)}" fill="#BFDBFE"/>
    <rect x="${g(230)}" y="${g(260)}" width="${s(52)}" height="${s(44)}" rx="${s(12)}" fill="#BFDBFE"/>
    <rect x="${g(312)}" y="${g(260)}" width="${s(52)}" height="${s(44)}" rx="${s(12)}" fill="#BFDBFE"/>
    <rect x="${g(148)}" y="${g(324)}" width="${s(52)}" height="${s(44)}" rx="${s(12)}" fill="#BFDBFE"/>
    <rect x="${g(230)}" y="${g(324)}" width="${s(52)}" height="${s(44)}" rx="${s(12)}" fill="${BRAND}"/>
  `;
}

/** 일반 아이콘: 투명 캔버스 + 라운드 사각 배경 */
const regularSvg = `
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" rx="100" fill="${BRAND}"/>
  ${calendarGlyph(1)}
</svg>`;

/** maskable: 풀블리드 배경 + 글리프를 중앙 80% 세이프존에 축소 배치 */
const maskableSvg = `
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" fill="${BRAND}"/>
  ${calendarGlyph(0.78)}
</svg>`;

/** apple-touch-icon: 풀블리드 정사각 (iOS가 자체적으로 모서리를 라운딩) */
const appleSvg = `
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" fill="${BRAND}"/>
  ${calendarGlyph(0.92)}
</svg>`;

async function main() {
  const pub = path.join(__dirname, "..", "public");
  const icons = path.join(pub, "icons");
  fs.mkdirSync(icons, { recursive: true });

  const jobs = [
    { svg: regularSvg, size: 512, out: path.join(icons, "icon-512.png") },
    { svg: regularSvg, size: 192, out: path.join(icons, "icon-192.png") },
    { svg: maskableSvg, size: 512, out: path.join(icons, "maskable-512.png") },
    { svg: appleSvg, size: 180, out: path.join(pub, "apple-touch-icon.png") },
  ];

  for (const { svg, size, out } of jobs) {
    await sharp(Buffer.from(svg)).resize(size, size).png().toFile(out);
    console.log(`  생성: ${path.relative(process.cwd(), out)} (${size}x${size})`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
