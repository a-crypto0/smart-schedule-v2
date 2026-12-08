// scripts/lib/privateFiles.js
/* eslint-env node */
/*
 * 운영 스크립트가 내려받는 파일(백업 덤프·마이그레이션 변경 기록)은 개인정보 원문이다 — 만든 사람만 읽게 쓴다
 * (폴더 0700 · 파일 0600, 종합분석 B5-021 · A7-033). 예전 백업은 기본 권한(보통 0644)이라 같은 PC의 다른 계정도 읽었다.
 * Windows는 POSIX 권한이 없어 mode가 무시된다 — 그곳에서는 사용자 폴더 안에 두는 것이 보호다.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const fs = require("node:fs");

const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;

/**
 * 폴더를 만들고(상위 폴더 포함) 소유자 전용으로 맞춘다.
 * @param {string} dir
 * @param {{ requireEmpty?: boolean }} [options] requireEmpty — 이미 파일이 있는 폴더면 멈춘다(덮어쓰기·섞임 방지)
 */
function ensurePrivateDir(dir, { requireEmpty = false } = {}) {
  if (fs.existsSync(dir)) {
    if (!fs.statSync(dir).isDirectory()) throw new Error(`${dir}는 폴더가 아닙니다.`);
    if (requireEmpty && fs.readdirSync(dir).length > 0) {
      throw new Error(`${dir}에 이미 파일이 있습니다. 비어 있는 새 폴더를 --out=으로 지정하세요(덮어쓰지 않습니다).`);
    }
  } else {
    fs.mkdirSync(dir, { recursive: true, mode: PRIVATE_DIR_MODE });
  }
  // 이미 있던(빈) 폴더나 umask가 넓은 셸에서도 소유자 전용으로 맞춘다.
  fs.chmodSync(dir, PRIVATE_DIR_MODE);
}

/**
 * 새 파일을 소유자 전용으로 연다 — 같은 이름이 있으면 실패한다(남의 파일·옛 덤프를 덮지 않는다).
 * @returns {number} 파일 기술자
 */
function openPrivateFile(file) {
  const fd = fs.openSync(file, "wx", PRIVATE_FILE_MODE);
  fs.fchmodSync(fd, PRIVATE_FILE_MODE);
  return fd;
}

/** 새 파일에 내용을 한 번에 쓴다(소유자 전용). */
function writePrivateFile(file, content) {
  const fd = openPrivateFile(file);
  try {
    fs.writeSync(fd, content);
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { PRIVATE_DIR_MODE, PRIVATE_FILE_MODE, ensurePrivateDir, openPrivateFile, writePrivateFile };
