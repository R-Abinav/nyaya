export const apiRoot = import.meta.env.VITE_API_URL ?? '/api';

/** A failed API call, carrying the HTTP status and the backend's JSON body verbatim so the UI can show the
 *  real reason (court_not_configured + missing keys, llm_unavailable + attempts, rejected + reason, ...). */
export class ApiError extends Error {
  status: number;
  code: string;
  body: Record<string, unknown> | null;
  path: string;

  constructor(path: string, status: number, body: Record<string, unknown> | null, fallback: string) {
    const code = typeof body?.error === 'string' ? body.error : `http_${status}`;
    super(describeBody(body) ?? fallback);
    this.name = 'ApiError';
    this.path = path;
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function describeBody(body: Record<string, unknown> | null): string | null {
  if (!body) return null;
  const parts: string[] = [];
  if (typeof body.error === 'string') parts.push(body.error);
  if (Array.isArray(body.missing) && body.missing.length) parts.push(`missing ${body.missing.join(', ')}`);
  if (typeof body.reason === 'string') parts.push(body.reason);
  if (typeof body.source === 'string') parts.push(`source ${body.source}`);
  if (typeof body.message === 'string' && !parts.includes(body.message)) parts.push(body.message);
  return parts.length ? parts.join(': ') : null;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiRoot}${path}`, {
      ...options,
      headers: {
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
        ...options?.headers,
      },
    });
  } catch (err) {
    throw new ApiError(path, 0, null, `Network error reaching the Nyaya API at ${apiRoot}: ${errorMessage(err)}`);
  }
  const text = response.status === 204 ? '' : await response.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!response.ok) throw new ApiError(path, response.status, null, `HTTP ${response.status} from ${path}: ${text.slice(0, 160)}`);
      throw new ApiError(path, response.status, null, `Unreadable (non-JSON) response from ${path}`);
    }
  }
  if (!response.ok) throw new ApiError(path, response.status, data, `HTTP ${response.status} from ${path}`);
  return data as T;
}

export const jsonBody = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
