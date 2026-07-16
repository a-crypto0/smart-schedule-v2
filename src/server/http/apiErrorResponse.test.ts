import { describe, expect, it } from "vitest";
import { apiError, apiErrorResponse, DEFAULT_API_ERROR, getApiErrorMessage } from "@/server/http/apiErrorResponse";

describe("getApiErrorMessage", () => {
  it("preserves the domain error contract", () => {
    expect(getApiErrorMessage(new Error("invalid-todo-input"))).toBe("invalid-todo-input");
  });

  it("does not expose arbitrary thrown values", () => {
    expect(getApiErrorMessage({ secret: "value" })).toBe(DEFAULT_API_ERROR);
  });

  it("supports explicit and domain-specific status policies", async () => {
    const explicit = apiError("conflict", 409, { operationId: "reset-1" });
    expect(explicit.status).toBe(409);
    expect(await explicit.json()).toEqual({ error: "conflict", operationId: "reset-1" });

    const mapped = apiErrorResponse(new Error("custom"), () => 422);
    expect(mapped.status).toBe(422);
    expect(await mapped.json()).toEqual({ error: "custom" });
  });
});
