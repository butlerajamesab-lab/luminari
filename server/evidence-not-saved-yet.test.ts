import { expect, it, vi } from "vitest";

const saved = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ verifyCaseOwnership: vi.fn(), createEvidenceItem: saved }));

import { evidenceLayerRouter } from "./routers/evidence-layer";

it("takes no evidence in while it can't be kept", async () => {
  const caller = evidenceLayerRouter.createCaller({ auth: { auth_status: "authenticated" }, user: { id: 1, role: "user" } } as never);
  await expect(caller.create({ caseId: 7, evidenceType: "letter", title: "A made-up letter" }))
    .rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "Evidence can't be saved here yet." });
  expect(saved).not.toHaveBeenCalled();
});
