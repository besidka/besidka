import type { ToolApprovalTaintKind } from '#shared/utils/tool-approval-policy'

/**
 * A guard that records which kinds of untrusted content a runtime marked, in
 * place of the approval state of a real send.
 */
export function createRecordingGuard() {
  const kinds = new Set<ToolApprovalTaintKind>()

  return {
    kinds,
    get untrustedResultSeen(): boolean {
      return kinds.size > 0
    },
    markUntrusted(kind: ToolApprovalTaintKind) {
      kinds.add(kind)
    },
  }
}
