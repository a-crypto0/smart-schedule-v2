// src/architecture/functionLengths.test.ts
// 함수 길이 측정기 — 키(경로 › 이름 사슬)가 안정적이고 본문 줄 수를 그대로 세는지, 래칫 판정이 넷(새로 넘음·늘어남·줄어듦·해소)을 가르는지.
import { describe, expect, it } from "vitest";
import { functionLengthRatchet, measureFunctionLengths } from "./functionLengths";

const SOURCE = `
export function Panel() {
  const [a] = useState(0);
  useEffect(() => {
    run();
  }, []);
  useEffect(() => {
    other();
  }, []);
  const handleSave = async () => {
    await save();
  };
  return (
    <button onClick={() => {
      handleSave();
    }}>저장</button>
  );
}
const view = (x: number) =>
  x + 1;
class Store {
  load() {
    return 1;
  }
}
export const handlers = { onOpen: function () { return 2; } };
`;

describe("measureFunctionLengths", () => {
  const measured = Object.fromEntries(
    measureFunctionLengths("features/x/Panel.tsx", SOURCE).map((entry) => [entry.key, entry.lines]),
  );

  it("이름 없는 함수는 부른 함수·JSX 속성으로, 같은 사슬이 또 나오면 #2로 부른다", () => {
    expect(Object.keys(measured)).toEqual([
      "features/x/Panel.tsx › Panel",
      "features/x/Panel.tsx › Panel › useEffect(…)",
      "features/x/Panel.tsx › Panel › useEffect(…) #2",
      "features/x/Panel.tsx › Panel › handleSave",
      "features/x/Panel.tsx › Panel › onClick=",
      "features/x/Panel.tsx › view",
      "features/x/Panel.tsx › load",
      "features/x/Panel.tsx › onOpen",
    ]);
  });

  it("본문이 시작하는 줄부터 끝나는 줄까지 센다 — 안쪽 함수는 바깥 함수 길이에도 들어가고, 식 본문도 본문이다", () => {
    expect(measured["features/x/Panel.tsx › Panel"]).toBe(17);
    expect(measured["features/x/Panel.tsx › Panel › useEffect(…)"]).toBe(3);
    expect(measured["features/x/Panel.tsx › Panel › onClick="]).toBe(3);
    expect(measured["features/x/Panel.tsx › view"]).toBe(1);
    expect(measured["features/x/Panel.tsx › onOpen"]).toBe(1);
  });
});

describe("functionLengthRatchet", () => {
  it("상한을 새로 넘는 것·적힌 수보다 는 것·준 것·상한 안으로 들어오거나 사라진 항목을 가른다(적힌 수 그대로만 통과)", () => {
    const measured = [
      { key: "a › new", lines: 120 },
      { key: "a › grew", lines: 130 },
      { key: "a › shrank", lines: 110 },
      { key: "a › same", lines: 150 },
      { key: "a › fixed", lines: 90 },
      { key: "a › short", lines: 20 },
    ];
    const allowed = { "a › grew": 125, "a › shrank": 140, "a › same": 150, "a › fixed": 105, "a › gone": 200 };
    expect(functionLengthRatchet(measured, 100, allowed)).toEqual({
      unexpected: ["a › new: 120줄 > 100"],
      grown: ["a › grew: 130줄 > 125"],
      shrunk: ["a › shrank: 110줄 < 140 — 숫자를 110로 낮추세요"],
      resolved: ["a › fixed", "a › gone"],
    });
  });

  it("줄어든 뒤 숫자를 낮추지 않으면 다시 자라도 모른다 — 그래서 줄어든 것도 실패로 낸다", () => {
    // 177 → 110으로 줄였는데 목록을 그대로 두면, 나중에 177로 되돌아와도 grown이 비어 통과한다.
    const allowed = { "a › panel": 177 };
    expect(functionLengthRatchet([{ key: "a › panel", lines: 110 }], 100, allowed).shrunk).toEqual([
      "a › panel: 110줄 < 177 — 숫자를 110로 낮추세요",
    ]);
    expect(functionLengthRatchet([{ key: "a › panel", lines: 110 }], 100, { "a › panel": 110 })).toEqual({
      unexpected: [],
      grown: [],
      shrunk: [],
      resolved: [],
    });
  });
});
