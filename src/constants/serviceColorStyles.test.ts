// src/constants/serviceColorStyles.test.ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SERVICE_COLOR_STYLE,
  SERVICES,
  SERVICE_COLORS,
  SERVICE_COLOR_STYLES,
} from "./index";

describe("SERVICE_COLOR_STYLES", () => {
  it("defines badge/card classes for every service", () => {
    SERVICES.forEach((s) => {
      const st = SERVICE_COLOR_STYLES[s];
      expect(st, `${s} 스타일 누락`).toBeDefined();
      expect(st.badge).toMatch(/^bg-/);
      expect(st.card).toMatch(/^bg-/);
    });
  });

  it("keeps accent hex in sync with SERVICE_COLORS", () => {
    SERVICES.forEach((s) => {
      expect(SERVICE_COLOR_STYLES[s].accent, s).toBe(SERVICE_COLORS[s]);
    });
  });

  it("has no styles for removed/unknown services beyond the list", () => {
    expect(Object.keys(SERVICE_COLOR_STYLES).sort()).toEqual([...SERVICES].sort());
  });

  it("provides a fallback style for legacy service names", () => {
    expect(DEFAULT_SERVICE_COLOR_STYLE.badge).toMatch(/^bg-/);
    expect(DEFAULT_SERVICE_COLOR_STYLE.card).toMatch(/^bg-/);
  });
});
