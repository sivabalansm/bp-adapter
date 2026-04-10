import { beforeEach, describe, expect, it, vi } from 'vitest'

const { isApiErrorMock } = vi.hoisted(() => ({
  isApiErrorMock: vi.fn<(value: unknown) => boolean>(),
}))

vi.mock('@botpress/chat', () => {
  class ChatHTTPError extends Error {
    status: number

    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  }

  return {
    ChatHTTPError,
    isApiError: isApiErrorMock,
  }
})

import { mapBotpressErrorToStatus, createErrorResponse } from './errors'

describe('errors utilities', () => {
  beforeEach(() => {
    isApiErrorMock.mockReset()
    isApiErrorMock.mockReturnValue(false)
  })

  it('createErrorResponse returns correct OpenAI error shape', () => {
    expect(createErrorResponse('Bad request', 'invalid_request_error', 'model', 'invalid_model')).toEqual({
      error: {
        message: 'Bad request',
        type: 'invalid_request_error',
        param: 'model',
        code: 'invalid_model',
      },
    })
  })

  it('maps SDK ApiError with code 401 to status 401', () => {
    isApiErrorMock.mockImplementation((value: unknown): value is { code: number } => {
      return typeof value === 'object' && value !== null && 'code' in value
    })

    const result = mapBotpressErrorToStatus({ code: 401, message: 'Unauthorized' })

    expect(result.status).toBe(401)
    expect(result.body.error.type).toBe('authentication_error')
    expect(result.body.error.message).toBe('An unexpected error occurred')
  })

  it('maps code 404 to status 404', () => {
    isApiErrorMock.mockImplementation((value: unknown): value is { code: number } => {
      return typeof value === 'object' && value !== null && 'code' in value
    })

    const result = mapBotpressErrorToStatus({ code: 404, message: 'Not found' })

    expect(result.status).toBe(404)
    expect(result.body.error.type).toBe('invalid_request_error')
  })

  it('maps code 429 to status 429', () => {
    isApiErrorMock.mockImplementation((value: unknown): value is { code: number } => {
      return typeof value === 'object' && value !== null && 'code' in value
    })

    const result = mapBotpressErrorToStatus({ code: 429, message: 'Rate limited' })

    expect(result.status).toBe(429)
    expect(result.body.error.type).toBe('rate_limit_error')
  })

  it('maps timeout Error to status 504', () => {
    const result = mapBotpressErrorToStatus(new Error('Timeout waiting for bot response'))

    expect(result.status).toBe(504)
    expect(result.body.error.type).toBe('server_error')
    expect(result.body.error.message).toBe('Timeout waiting for bot response')
  })

  it('maps unknown Error to status 502', () => {
    const result = mapBotpressErrorToStatus(new Error('Socket closed'))

    expect(result.status).toBe(502)
    expect(result.body.error.type).toBe('server_error')
    expect(result.body.error.message).toBe('Socket closed')
  })

  it('maps non-Error to status 502', () => {
    const result = mapBotpressErrorToStatus('boom')

    expect(result.status).toBe(502)
    expect(result.body).toEqual({
      error: {
        message: 'An unexpected error occurred',
        type: 'server_error',
        param: null,
        code: null,
      },
    })
  })
})
