export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  let data: any = null;
  try { data = await response.json(); } catch { /* noop */ }
  if (!response.ok) throw new ApiError(data?.error || `Ошибка ${response.status}`, response.status);
  return data as T;
}

export function prettyDate(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

export function publicUrl(slug: string) {
  return `${window.location.origin}/w/${slug}`;
}
