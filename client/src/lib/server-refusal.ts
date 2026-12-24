/** Why a page got no answer: the visitor is signed out, their account isn't let in, or nothing came back. */
export type ServerRefusal = "sign_in" | "not_admitted" | "no_answer";

/** Every reason a page can give for having no answer to show. */
export type NoAnswerReason = ServerRefusal | "own_error" | "conversation_full";

/** The front gate's own answers (server/_core/invite-only-gate.ts). */
const REFUSAL_BY_GATE_ERROR: Readonly<Record<string, ServerRefusal>> = {
  invite_only_sign_in_required: "sign_in",
  invite_only_not_invited: "not_admitted",
};

/** The reason, or null when the request reached Lighthouse and it answered with its own error. */
export function server_refusal(error: unknown): ServerRefusal | null {
  const { data, meta } = (error ?? {}) as { data?: { code?: string } | null; meta?: { responseJSON?: { error?: unknown } } };
  if (data) return data.code === "UNAUTHORIZED" ? "sign_in" : null;
  const gate_error = meta?.responseJSON?.error;
  return typeof gate_error === "string" && Object.hasOwn(REFUSAL_BY_GATE_ERROR, gate_error)
    ? REFUSAL_BY_GATE_ERROR[gate_error]
    : "no_answer";
}
