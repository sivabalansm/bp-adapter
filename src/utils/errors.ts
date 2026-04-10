import { ChatHTTPError, isApiError } from '@botpress/chat'
import type { OpenAIErrorBody } from '../types'

export function createErrorResponse(
  message: string,
  type: string,
  param: string | null,
  code: string | null
): OpenAIErrorBody {
  return {
    error: { message, type, param, code },
  }
}

function mapHttpStatusToErrorType(status: number): string {
  if (status === 401 || status === 403) return 'authentication_error'
  if (status === 429) return 'rate_limit_error'
  if (status >= 400 && status < 500) return 'invalid_request_error'
  return 'server_error'
}

function extractStatusFromError(err: unknown): number {
  if (isApiError(err)) {
    return err.code
  }

  if (err instanceof ChatHTTPError && err.status !== undefined) {
    return err.status
  }

  if (err instanceof Error) {
    const msg = err.message.toLowerCase()
    if (msg.includes('timeout')) return 504
    if (msg.includes('not found')) return 404
  }

  return 502
}

export function mapBotpressErrorToStatus(err: unknown): { status: number; body: OpenAIErrorBody } {
  const bpStatus = extractStatusFromError(err)

  const adapterStatus =
    bpStatus === 401 || bpStatus === 403 ? 401 :
    bpStatus === 404 ? 404 :
    bpStatus === 429 ? 429 :
    bpStatus === 504 ? 504 :
    bpStatus >= 400 && bpStatus < 500 ? 400 :
    502

  const message = err instanceof Error ? err.message : 'An unexpected error occurred'

  return {
    status: adapterStatus,
    body: createErrorResponse(message, mapHttpStatusToErrorType(adapterStatus), null, null),
  }
}
