import { describe, expect, it } from "vitest";
import {
  amendment_dependency_hold_for,
  classify_legislative_version_failure,
  is_rosetta_intake_guard_refusal,
} from "./civic-genome-legislative-version-queue-worker";
import { is_rosetta_amendment_base_refusal } from "./civic-genome-legislative-version-pipeline";

// Real error codes as stored on Lighthouse queue rows, Dec 19-20 2026.
const P1A07 = "legislative_version_rosetta_request_failed:400:__code_:_P1A07___details_:____replacement_char_count__:_1____hint_:null__message_:_Docket_operational_source_contains_replacement_characters__";
const P1A42 = "legislative_version_rosetta_request_failed:400:__code_:_P1A42___details_:null__hint_:null__message_:_Docket_operational_authority_is_outside_the_current_Docket_epoch__";
const CONFLICT = "legislative_version_rosetta_content_registration_failed:409:__code_:_23505___details_:null__hint_:null__message_:_source_version_content_conflict__";
const P1A03 = 'legislative_amendment_attachment_registration_failed:400:{"code":"P1A03","details":null,"hint":null,"message":"exact amendment base content is absent or ambiguous"}';

describe("Rosetta intake refusals are recorded once, not retried", () => {
  it("recognizes the three version-intake refusals", () => {
    for (const code of [P1A07, P1A42, CONFLICT]) {
      expect(is_rosetta_intake_guard_refusal(code)).toBe(true);
    }
  });

  it("records them on the first attempt with the reason", () => {
    for (const code of [P1A07, P1A42, CONFLICT]) {
      const decision = classify_legislative_version_failure({
        error: new Error(code), prior_attempt_count: 0,
      });
      expect(decision.terminal).toBe(true);
      expect(decision.failure_class).toBe("deterministic_contract");
      expect(decision.error_code).toBe(code);
    }
  });

  it("leaves other Rosetta errors on the normal retry path", () => {
    for (const code of [
      "legislative_version_rosetta_request_failed:500:__code_:_XX000___message_:_boom__",
      "legislative_version_rosetta_request_failed:400:__code_:_P1A99___message_:_other__",
      "legislative_version_rosetta_content_registration_failed:409:__code_:_23505___message_:_other_unique__",
      "legislative_version_rosetta_request_timeout:30000",
    ]) {
      expect(is_rosetta_intake_guard_refusal(code)).toBe(false);
      const decision = classify_legislative_version_failure({
        error: new Error(code), prior_attempt_count: 0,
      });
      expect(decision.terminal).toBe(false);
    }
  });

  it("recognizes the amendment base refusal (P1A03) only", () => {
    expect(is_rosetta_amendment_base_refusal(new Error(P1A03))).toBe(true);
    expect(is_rosetta_amendment_base_refusal(new Error(
      'legislative_amendment_attachment_registration_failed:400:{"code":"P1A04"}',
    ))).toBe(false);
    expect(is_rosetta_amendment_base_refusal(new Error(
      "legislative_amendment_attachment_registration_timeout:30000",
    ))).toBe(false);
  });

  it("parks an in-queue P1A03 in the awaiting-base lane", () => {
    expect(amendment_dependency_hold_for(new Error(P1A03))?.failure_class).toBe("awaiting_amendment_base");
    expect(amendment_dependency_hold_for(new Error(
      "legislative_amendment_attachment_registration_timeout:30000",
    ))).toBeNull();
  });
});
