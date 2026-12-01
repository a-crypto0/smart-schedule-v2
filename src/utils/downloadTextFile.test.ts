// src/utils/downloadTextFile.test.ts
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadTextFile } from "@/utils/downloadTextFile";

afterEach(() => vi.restoreAllMocks());

describe("downloadTextFile", () => {
  it("내용을 CSV Blob으로 만들어 파일 이름으로 내려받고 임시 주소를 돌려준다", async () => {
    const blobs: Blob[] = [];
    const clicks: Array<{ href: string; download: string }> = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return "blob:file"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download });
      // 클릭 시점에는 아직 주소가 살아 있어야 한다.
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    downloadTextFile("﻿이름\n홍길동", "client_template.csv");

    expect(clicks).toEqual([{ href: "blob:file", download: "client_template.csv" }]);
    expect(blobs[0].type).toBe("text/csv;charset=utf-8;");
    // Blob.text()는 BOM을 떼고 읽으므로 바이트로 비교한다.
    expect(Array.from(new Uint8Array(await blobs[0].arrayBuffer()))).toEqual(Array.from(new TextEncoder().encode("﻿이름\n홍길동")));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:file");
  });

  it("MIME을 바꿀 수 있다", () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return "blob:x"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadTextFile("a", "a.txt", "text/plain");
    expect(blobs[0].type).toBe("text/plain");
  });
});
