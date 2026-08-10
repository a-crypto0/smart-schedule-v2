// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AuthProvider } from "@/lib/auth-context";
import { Toaster } from "react-hot-toast";
import "./globals.css";

// Pretendard Variable — 한글 UI 가독성용 자체 호스팅(오프라인 안전). font-family만 설정 →
// data-font-scale 줌·16px iOS 줌 가드·인쇄 100%(rem 기반) 전부 불변.
const pretendard = localFont({
  src: "./fonts/PretendardVariable.woff2",
  display: "swap",
  weight: "45 920",
  variable: "--font-pretendard",
  fallback: [
    "-apple-system",
    "BlinkMacSystemFont",
    "system-ui",
    "Apple SD Gothic Neo",
    "Noto Sans KR",
    "Malgun Gothic",
    "sans-serif",
  ],
});

export const metadata: Metadata = {
  title: "근무표 관리 시스템",
  description: "효율적인 근무 일정 관리를 위한 스마트 스케줄 시스템",
  applicationName: "근무표",
  appleWebApp: {
    capable: true,
    title: "근무표",
    statusBarStyle: "default",
  },
  icons: {
    // icon을 지정하지 않으면 브라우저가 /favicon.ico를 자동 요청하는데 그 파일이 없어
    // 모든 페이지에서 404가 콘솔에 찍혔다(기능 영향은 없지만 실오류 판독을 방해).
    icon: "/icons/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0A5FB8",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${pretendard.variable} ${pretendard.className} bg-background`} suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased">
        {/* 글자 크기 설정 부트스트랩 — 페인트 전에 적용해 깜빡임/hydration mismatch 방지 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              `try{var s=localStorage.getItem("fontScale");if(s==="large"||s==="xlarge")document.documentElement.dataset.fontScale=s;}catch(e){}`,
          }}
        />
        <AuthProvider>
          {children}
          {/* 고령 사용자 배려: 화면 중앙 상단 + 넉넉한 표시 시간(오류는 더 길게) + 큰 글자 */}
          <Toaster
            position="top-center"
            toastOptions={{
              className: "!bg-card !text-foreground !border !border-border !shadow-lg !text-base !max-w-[92vw]",
              duration: 6000,
              error: { duration: 8000 },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
