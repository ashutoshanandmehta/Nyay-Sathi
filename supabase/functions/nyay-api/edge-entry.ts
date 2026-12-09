// The UI preview is a separately deployed function. Keep the existing API
// route parsers and authorization checks identical after the gateway prefix.
export function canonicalEdgeRequest(request: Request): Request {
  const url = new URL(request.url)
  const previewPrefix = /^\/(?:functions\/v1\/)?nyay-api-ui-preview(?=\/|$)/
  if (!previewPrefix.test(url.pathname)) return request
  url.pathname = url.pathname.replace(previewPrefix, '/functions/v1/nyay-api')
  return new Request(url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: request.signal,
    duplex: 'half',
  } as RequestInit)
}
