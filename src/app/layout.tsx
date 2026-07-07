// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/lib/auth-context";
import { Toaster } from "react-hot-toast";
import "./globals.css";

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
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#3B82F6",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className="bg-background" suppressHydrationWarning>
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
