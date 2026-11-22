// Reading JSON request bodies, shared by server.js and bridge.js.
export const MAX_JOB = 64 * 1024; // largest translate/pronounce request

// Resolves to { body } or { status, error }; null when the client went away.
export async function readJson(req, max) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) return { status: 415, error: 'Expected JSON' };
  const parts = [];
  let size = 0;
  try {
    for await (const part of req) {
      size += part.length;
      if (size > max) return { status: 413, error: 'Text too large' };
      parts.push(part);
    }
  } catch { return null; }
  try {
    return { body: JSON.parse(Buffer.concat(parts).toString('utf8')) };
  } catch {
    return { status: 400, error: 'Invalid JSON' };
  }
}
