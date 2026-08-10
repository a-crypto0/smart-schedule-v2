// src/features/access/TermsPage.tsx
"use client";
import { useRouter } from "next/navigation";

export function TermsPage() {
  const router = useRouter();

  return (
    <div className="min-h-screen bg-muted/30 px-4 py-8">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-foreground">약관 및 개인정보 보호</h1>
          <button
            onClick={() => router.back()}
            className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        {/* Content */}
        <div className="bg-card rounded-2xl shadow-lg border border-border p-8 space-y-6">
          {/* Terms of Service */}
          <section>
            <h2 className="text-lg font-semibold text-foreground mb-3">이용약관</h2>
            <div className="text-sm text-muted-foreground space-y-2">
              <p>본 근무표 관리 시스템(&quot;서비스&quot;)을 이용하시는 경우, 다음 약관에 동의하는 것으로 간주됩니다.</p>
              <p>1. 사용자는 자신의 계정정보에 대한 모든 책임을 지며, 서비스 이용 중 발생하는 모든 활동에 대해 책임집니다.</p>
              <p>2. 서비스는 근무표 관리, 바우처 추적, 스케줄 관리를 위한 목적으로만 사용되어야 합니다.</p>
              <p>3. 사용자는 타인의 계정을 무단으로 사용하거나, 시스템 보안을 훼손하는 행위를 하지 않기로 약속합니다.</p>
              <p>4. 센터는 서비스 이용 중 발생한 손실에 대해 책임을 지지 않습니다.</p>
              <p>5. 본 약관은 변경될 수 있으며, 변경 시 공지하기로 합니다.</p>
            </div>
          </section>

          {/* Privacy Policy */}
          <section className="border-t border-border pt-6">
            <h2 className="text-lg font-semibold text-foreground mb-3">개인정보 처리방침</h2>
            <div className="text-sm text-muted-foreground space-y-2">
              <p className="font-medium">1. 수집하는 개인정보 항목</p>
              <p className="ml-4">- 로그인 ID, 이름, 비밀번호(암호화)</p>
              <p className="ml-4">- 계정 생성 시간, 마지막 로그인 시간</p>
              <p className="ml-4">- 근무 기록 및 관련 활동 정보</p>

              <p className="font-medium mt-3">2. 개인정보의 이용 목적</p>
              <p className="ml-4">- 서비스 제공 및 근무표 관리</p>
              <p className="ml-4">- 바우처 사용 시간 추적</p>
              <p className="ml-4">- 센터 운영 관리 및 통계</p>

              <p className="font-medium mt-3">3. 개인정보 보유 및 이용 기간</p>
              <p className="ml-4">- 회원 탈퇴 시까지 보유 (법령에서 다른 기간을 요구하지 않는 한)</p>

              <p className="font-medium mt-3">4. 개인정보 보안</p>
              <p className="ml-4">- 개인정보는 암호화되어 저장됩니다.</p>
              <p className="ml-4">- 관리자 이외에는 접근이 제한됩니다.</p>
              <p className="ml-4">- 정기적인 보안 감사를 실시합니다.</p>

              <p className="font-medium mt-3">5. 사용자의 권리</p>
              <p className="ml-4">- 개인정보 열람, 정정, 삭제를 요청할 수 있습니다.</p>
              <p className="ml-4">- 센터 관리자에게 문의하여 요청하실 수 있습니다.</p>

              <p className="font-medium mt-3">6. 개인정보 처리방침 변경</p>
              <p className="ml-4">- 본 방침은 변경될 수 있으며, 변경 시 사전 공지하겠습니다.</p>
            </div>
          </section>

          {/* Last Updated */}
          <div className="border-t border-border pt-4 text-xs text-muted-foreground">
            마지막 업데이트: 2026년 4월 27일
          </div>
        </div>

        {/* Back Button */}
        <div className="mt-6 text-center">
          <button
            onClick={() => router.back()}
            className="text-primary font-medium hover:underline"
          >
            돌아가기
          </button>
        </div>
      </div>
    </div>
  );
}
