import { describe, expect, it } from "vitest";
import { isAllowedGeminiUploadUrl } from "@/lib/server/geminiClient";

describe("isAllowedGeminiUploadUrl", () => {
  it("allows valid generativelanguage.googleapis.com resumable upload URLs", () => {
    expect(
      isAllowedGeminiUploadUrl(
        "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=AEM5jnGMCgY1gVK&upload_protocol=resumable"
      )
    ).toBe(true);
  });

  it("rejects insecure, foreign, lookalike, or non-upload URLs", () => {
    expect(
      isAllowedGeminiUploadUrl(
        "http://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=abc"
      )
    ).toBe(false);
    expect(
      isAllowedGeminiUploadUrl(
        "https://evil.com/upload/v1beta/files?upload_id=abc"
      )
    ).toBe(false);
    expect(
      isAllowedGeminiUploadUrl(
        "https://generativelanguage.googleapis.com.evil.com/upload/v1beta/files?upload_id=abc"
      )
    ).toBe(false);
    expect(
      isAllowedGeminiUploadUrl(
        "https://generativelanguage.googleapis.com/v1beta/models"
      )
    ).toBe(false);
    expect(isAllowedGeminiUploadUrl("not a url")).toBe(false);
  });
});
