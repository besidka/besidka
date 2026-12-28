import type { OrganizationTelemetryAction } from '#shared/utils/organization-features'
import type { TelemetryDeliveryError } from '#shared/utils/organization-telemetry'

/** The key is never part of it. */
export interface OrganizationTelemetryItem {
  endpoint: string
  lastDeliveredAt: string | null
  /** Set while the last delivery is a failed one. */
  lastError: TelemetryDeliveryError | null
  lastErrorAt: string | null
  /** When Besidka tries again after a failure. */
  nextAttemptAt: string | null
}

export interface OrganizationTelemetryEventItem {
  id: string
  action: OrganizationTelemetryAction
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationTelemetryPayload {
  telemetry: OrganizationTelemetryItem | null
  events: OrganizationTelemetryEventItem[]
}

export interface OrganizationTelemetryCheckResult {
  error: TelemetryDeliveryError | null
}
