import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import type { ApiError, ApiErrorBody, ErrorCode } from '@knock-twice/protocol';

/** Consistent REST error envelope: `{ "errors": [ { code, message, field? } ] }`. */

export function apiError(code: ErrorCode, message: string, field?: string): ApiError {
  const error: ApiError = { code, message: message.slice(0, 300) };
  if (field !== undefined && field !== '') error.field = field.slice(0, 100);
  return error;
}

export function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  errors: ApiError[],
  headers: Record<string, string> = {},
): Response {
  const body: ApiErrorBody = { errors };
  for (const [k, v] of Object.entries(headers)) c.header(k, v);
  return c.json(body, status);
}

/** Every validation issue at once, each with its field path. */
export function validationErrors(error: z.ZodError): ApiError[] {
  return error.issues.slice(0, 20).map((issue) => {
    const field = issue.path.map(String).join('.');
    return apiError('BAD_REQUEST', issue.message, field === '' ? undefined : field);
  });
}
