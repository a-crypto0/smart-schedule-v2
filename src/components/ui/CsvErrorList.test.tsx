// @vitest-environment jsdom
// src/components/ui/CsvErrorList.test.tsx
// CSV 오류 목록 내려받기 — 파일 이름은 "{종류}-오류목록.csv", 내용은 BOM이 붙은 오류 리포트다.
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CsvErrorList } from "@/components/ui/CsvErrorList";
import { generateParseErrorReport } from "@/domain/shared/csv/core";

afterEach(() => vi.restoreAllMocks());

describe("CsvErrorList 오류 목록 내려받기", () => {
  it("BOM 붙은 리포트를 '{종류}-오류목록.csv'로 내려받고 주소를 바로 돌려준다", async () => {
    // 6건 이상이어야 '오류 전체 다운로드'가 보인다(화면에는 앞 5건만).
    const errors = Array.from({ length: 6 }, (_, i) => ({ lineNumber: i + 2, content: "a,b", errors: ["이름은 필수입니다."] }));
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return "blob:errors"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });

    render(<CsvErrorList errors={errors} fileLabel="패턴" />);
    fireEvent.click(screen.getByRole("button", { name: "오류 전체 다운로드" }));

    expect(downloads).toEqual(["패턴-오류목록.csv"]);
    expect(blobs[0].type).toBe("text/csv;charset=utf-8;");
    // Blob.text()는 BOM을 떼고 읽으므로 바이트로 비교한다.
    expect(Array.from(new Uint8Array(await blobs[0].arrayBuffer()))).toEqual(Array.from(new TextEncoder().encode(generateParseErrorReport(errors))));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:errors");
  });
});
