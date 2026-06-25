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
  themeColor: "#6366f1",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className="bg-background" suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased font-sans">
        {/* 글자 크기 설정 부트스트랩 — 페인트 전에 적용해 깜빡임/hydration mismatch 방지 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              `try{var s=localStorage.getItem("fontScale");if(s==="large"||s==="xlarge")document.documentElement.dataset.fontScale=s;}catch(e){}`,
          }}
        />
        <AuthProvider>
          {children}
          <Toaster 
            position="top-right"
            toastOptions={{
              className: "!bg-card !text-foreground !border !border-border !shadow-lg",
              duration: 3000,
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
