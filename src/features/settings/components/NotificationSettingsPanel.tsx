"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { useAuth } from "@/lib/auth-context";
import { enablePushOnThisDevice, saveNotificationPrefs } from "@/services/push-token.service";
import { generateCalendarFeedToken, disableCalendarFeed, calendarFeedUrl } from "@/services/calendar-feed.service";
import { isPushSupported, pushPermission, onForegroundMessage } from "@/lib/messaging";
import { hasRole } from "@/domain/access/roles";
import { resolveNotificationPrefs, type NotificationPrefs } from "@/types";
import toast from "react-hot-toast";

const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60];

export function NotificationSettingsPanel() {
  const { user, refreshUser } = useAuth();
  const isStaff = hasRole(user, "staff");
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => resolveNotificationPrefs(user?.notificationPrefs));
  const [supported, setSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [enabling, setEnabling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedBusy, setFeedBusy] = useState(false);

  useEffect(() => {
    setPrefs(resolveNotificationPrefs(user?.notificationPrefs));
  }, [user?.notificationPrefs]);

  useEffect(() => {
    isPushSupported().then(setSupported);
    setPermission(pushPermission());
  }, []);

  // 앱을 연 상태에서 도착하는 알림은 토스트로 표시.
  useEffect(() => {
    return onForegroundMessage((payload) => {
      const title = payload.notification?.title ?? "알림";
      const body = payload.notification?.body ?? "";
      toast(`${title}${body ? ` — ${body}` : ""}`, { duration: 8000 });
    });
  }, []);

  const permissionLabel = useMemo(() => {
    if (supported === false) return "이 기기·브라우저는 푸시 알림을 지원하지 않습니다 (iOS는 홈 화면에 앱을 설치해야 합니다).";
    if (permission === "granted") return "이 기기에서 알림이 허용되어 있습니다.";
    if (permission === "denied") return "알림이 차단되어 있습니다. 브라우저 설정에서 알림을 허용해 주세요.";
    return "아직 이 기기에서 알림을 켜지 않았습니다.";
  }, [supported, permission]);

  async function handleEnable() {
    setEnabling(true);
    try {
      const { token } = await enablePushOnThisDevice(prefs);
      setPermission(pushPermission());
      await refreshUser();
      if (token) toast.success("이 기기에서 알림을 켰습니다.");
      else toast.error("알림을 켤 수 없습니다. 권한을 허용했는지 확인해 주세요.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "알림 설정에 실패했습니다.");
    } finally {
      setEnabling(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await saveNotificationPrefs(prefs);
      await refreshUser();
      toast.success("알림 설정을 저장했습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  }

  function toggle(key: keyof NotificationPrefs) {
    setPrefs((p) => ({ ...p, [key]: !p[key] }));
  }

  async function handleGenerateFeed() {
    setFeedBusy(true);
    try {
      await generateCalendarFeedToken();
      await refreshUser();
      toast.success("캘린더 구독 주소를 만들었습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "구독 주소 생성에 실패했습니다.");
    } finally {
      setFeedBusy(false);
    }
  }

  async function handleDisableFeed() {
    setFeedBusy(true);
    try {
      await disableCalendarFeed();
      await refreshUser();
      toast.success("캘린더 연동을 해제했습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "연동 해제에 실패했습니다.");
    } finally {
      setFeedBusy(false);
    }
  }

  async function copyFeedUrl() {
    if (!user?.calendarFeedToken) return;
    try {
      await navigator.clipboard.writeText(calendarFeedUrl(user.calendarFeedToken));
      toast.success("구독 주소를 복사했습니다.");
    } catch {
      toast.error("복사에 실패했습니다. 주소를 길게 눌러 복사해 주세요.");
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="알림"
        description="근무·할 일 시작 시각에 앱 푸시 알림을 받습니다. 기기마다 한 번씩 켜야 합니다."
      />

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h4 className="font-semibold text-foreground">이 기기 알림</h4>
        <p className="text-sm text-muted-foreground">{permissionLabel}</p>
        <Button onClick={handleEnable} disabled={enabling || supported === false || permission === "denied"}>
          {enabling ? "설정 중…" : permission === "granted" ? "이 기기 다시 등록" : "이 기기에서 알림 받기"}
        </Button>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-4">
        <h4 className="font-semibold text-foreground">받을 알림 선택</h4>
        <ToggleRow label="근무 시작 알림" checked={prefs.shiftReminder} onChange={() => toggle("shiftReminder")} />
        <ToggleRow label="할 일 알림" checked={prefs.todoReminder} onChange={() => toggle("todoReminder")} />
        <ToggleRow label="전체 공지" checked={prefs.announcements} onChange={() => toggle("announcements")} />

        <div className="pt-2">
          <label className="form-label" htmlFor="lead-minutes">시작 몇 분 전에 알림</label>
          <select
            id="lead-minutes"
            className="form-select"
            value={prefs.leadMinutes}
            onChange={(e) => setPrefs((p) => ({ ...p, leadMinutes: Number(e.target.value) }))}
          >
            {LEAD_OPTIONS.map((m) => (
              <option key={m} value={m}>{m === 0 ? "정시(시작 시각)" : `${m}분 전`}</option>
            ))}
          </select>
        </div>

        <div>
          <Button variant="secondary" onClick={handleSave} disabled={saving}>
            {saving ? "저장 중…" : "설정 저장"}
          </Button>
        </div>
      </section>

      {isStaff && (
        <section className="rounded-xl border border-border bg-card p-4 space-y-3">
          <h4 className="font-semibold text-foreground">캘린더 연동 (할 일)</h4>
          <p className="text-sm text-muted-foreground">
            구글 캘린더·아이폰(iCloud) 캘린더에 <b>할 일</b>을 자동으로 표시합니다(근무 일정은 포함되지 않습니다).
            아래 주소를 복사해 캘린더 앱의 <b>&quot;캘린더 구독/URL로 추가&quot;</b>에 붙여넣으세요.
          </p>
          {user?.calendarFeedToken ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  className="form-input flex-1 text-xs"
                  value={calendarFeedUrl(user.calendarFeedToken)}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" onClick={copyFeedUrl}>복사</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                이 주소를 아는 사람은 회원님의 할 일을 볼 수 있으니 공유하지 마세요. 유출되면 &quot;주소 재발급&quot;으로 이전 주소를 무효화하세요.
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={handleGenerateFeed} disabled={feedBusy}>주소 재발급</Button>
                <Button variant="ghost" onClick={handleDisableFeed} disabled={feedBusy}>연동 해제</Button>
              </div>
            </div>
          ) : (
            <Button onClick={handleGenerateFeed} disabled={feedBusy}>
              {feedBusy ? "만드는 중…" : "캘린더 구독 주소 만들기"}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex items-center justify-between gap-3 cursor-pointer">
      <span className="text-sm text-foreground">{label}</span>
      <input type="checkbox" className="size-5 accent-primary" checked={checked} onChange={onChange} />
    </label>
  );
}
