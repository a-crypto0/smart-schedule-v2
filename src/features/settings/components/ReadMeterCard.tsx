// src/features/settings/components/ReadMeterCard.tsx — 관리 › 데이터 '읽기 나눠 보기'(설계 D7-03 · 실행 목록 E43)
// 오늘(무료 한도의 하루 — 한국 오후 5시 또는 4시에 바뀐다) 읽기가 어느 서버 경로·어느 화면 구독에서 나왔는지 많은 순으로 보인다.
// 누를 때만 부른다(계측 문서 1건). 못 센 몫 = Monitoring 총량 − 두 계측 — rules 확인·한 번 읽기·오래 끊겼다 다시 붙은 구독의 몫이다.
// 줄이기(설계 실행 묶음 5-2)는 이 숫자를 1주 모은 기준선을 보고 고른다(설계 D10-06).
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { ReadMeterResponse } from "@/domain/admin/readMeter";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { fetchReadMeterToday } from "@/services/firestore-usage.service";

const number = (value: number) => value.toLocaleString("ko-KR");

export function ReadMeterCard() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReadMeterResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await fetchReadMeterToday());
    } catch (caught) {
      setResult(null);
      setError(apiErrorText(caught, "읽기 나눠 보기를 불러오지 못했습니다. 잠시 후 다시 눌러 주세요."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-xl p-5 space-y-4" aria-labelledby="read-meter-title">
      <div>
        <h4 id="read-meter-title" className="text-sm font-semibold text-foreground">읽기 나눠 보기</h4>
        <p className="text-sm text-muted-foreground mt-1">
          오늘 읽기가 어느 서버 경로와 어느 화면 구독에서 나왔는지 많은 순으로 봅니다. 숫자는 5분마다 모아 더하므로 몇 분 늦습니다.
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={() => void load()} disabled={busy}>
        {busy ? "불러오는 중…" : result ? "다시 보기" : "읽기 나눠 보기"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result?.status === "disabled" && (
        <p role="status" className="text-sm text-muted-foreground">
          이 배포에서는 읽기를 세지 않습니다(시험용 에뮬레이터이거나 운영자가 꺼 두었습니다).
        </p>
      )}
      {result?.status === "ok" && <ReadMeterResult result={result} />}
    </section>
  );
}

function ReadMeterResult({ result }: { result: Extract<ReadMeterResponse, { status: "ok" }> }) {
  return (
    <div role="status" className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <div><dt className="text-muted-foreground">날짜(한도 기준)</dt><dd className="font-semibold text-foreground">{result.date}</dd></div>
        <div><dt className="text-muted-foreground">서버 경로</dt><dd className="font-semibold text-foreground">{number(result.metered.server)}</dd></div>
        <div><dt className="text-muted-foreground">화면 구독</dt><dd className="font-semibold text-foreground">{number(result.metered.browser)}</dd></div>
        <div>
          <dt className="text-muted-foreground">못 센 몫</dt>
          <dd className="font-semibold text-foreground">
            {result.unmetered === null ? "총량을 받지 못함" : `${number(result.unmetered)} / 총 ${number(result.monitoringTotal ?? 0)}`}
          </dd>
        </div>
      </dl>
      <MeterList title="서버 경로" empty="아직 센 서버 읽기가 없습니다." rows={result.server.map((row) => ({ key: row.key, reads: row.reads }))} />
      <MeterList
        title="화면 구독"
        empty="아직 보고된 화면 구독이 없습니다."
        rows={result.browser.map((row) => ({ key: row.key, reads: row.reads, detail: `처음 ${number(row.first)} · 바뀜 ${number(row.changes)}` }))}
      />
    </div>
  );
}

function MeterList({ title, empty, rows }: { title: string; empty: string; rows: Array<{ key: string; reads: number; detail?: string }> }) {
  return (
    <div className="space-y-1">
      <p className="font-semibold text-foreground">{title} — 많은 순</p>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ol className="space-y-1">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-md bg-muted/40 px-3 py-1.5">
              <span className="font-mono text-xs text-foreground break-all">{row.key}</span>
              <span className="text-foreground">
                {number(row.reads)}
                {row.detail && <span className="ml-2 text-xs text-muted-foreground">{row.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
