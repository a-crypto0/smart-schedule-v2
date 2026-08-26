// src/server/cache/singleFlight.ts
// 같은 키의 동시 계산을 하나로 합친다.
//
// 캐시가 식은 직후 여러 사용자가 동시에 들어오면 **같은 전체 조회가 인원수만큼** 나갔다 —
// 무료 한도에서 이 증폭은 그대로 비용이다. 서버리스 인스턴스 안에서만 합쳐지지만
// (분산 lease가 아니다) 실제 동시 진입은 대개 같은 인스턴스로 몰리므로 대부분을 흡수한다.
//
// 강제 재계산은 합치지 않는다 — "지금 다시 계산하라"는 뜻이라 진행 중인 계산에 얹으면
// 의미가 사라진다. 호출부가 그 분기를 판단한다.
const inFlight = new Map<string, Promise<unknown>>();

export function singleFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const started = run().finally(() => { inFlight.delete(key); });
  inFlight.set(key, started);
  return started;
}
