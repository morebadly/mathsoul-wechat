export async function api(path, method = 'GET', body) {
  const isFile = body instanceof File;
  const response = await fetch(`/api${path}`, {
    method,
    headers: isFile ? { 'Content-Type': 'application/pdf', 'X-Resume-Name': encodeURIComponent(body.name) }
      : body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: isFile || body === undefined ? body : JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? '连接失败，请稍后重试。');
  return result;
}
