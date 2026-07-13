// src/app/manifest.ts
// PWA 웹 앱 매니페스트 — /manifest.webmanifest로 서빙되며 모든 페이지에 자동 링크된다.
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "근무표 관리 시스템",
    short_name: "근무표",
    description: "대상자·지원인력 근무 일정 관리",
    lang: "ko",
    start_url: "/dashboard",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0A5FB8",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
