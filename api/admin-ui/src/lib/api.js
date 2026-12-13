// Thin wrapper around the existing Express JSON API.
// On 401 (session expired) it bounces to the old login page, which redirects back
// into the SPA after a successful sign-in.
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, raw } = {}) {
  const opts = { method, cache: "no-store", headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);

  if (res.status === 401) {
    // Session gone — hand off to the login page
    window.location.href = "/login";
    throw new ApiError("กรุณาเข้าสู่ระบบใหม่", 401);
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = (data && data.error) || `เกิดข้อผิดพลาด (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return raw ? text : data;
}

// Read a File into a data URL (for photo / logo uploads)
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
