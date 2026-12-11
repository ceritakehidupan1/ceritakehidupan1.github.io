export async function verifyOwnerRequest(request) {
  const authHeader = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match || !match[1]) {
    return { ok: false, status: 401, error: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.' };
  }

  // Firebase Web API key from firebase-applet-config.json (public client key)
  const apiKey = request.headers.get('X-Firebase-Api-Key') || '';
  if (!apiKey) {
    return { ok: false, status: 400, error: 'Konfigurasi Firebase API key tidak ditemukan.' };
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: match[1] }),
      }
    );

    if (!verifyRes.ok) {
      return { ok: false, status: 401, error: 'Sesi login tidak valid atau telah kedaluwarsa.' };
    }

    const payload = await verifyRes.json();
    const account = payload && payload.users && payload.users[0];
    if (
      !account ||
      !account.localId ||
      !account.emailVerified ||
      (account.email || '').toLowerCase() !== 'irhamnury@gmail.com'
    ) {
      return { ok: false, status: 403, error: 'Akses ditolak. Akun tidak memiliki izin.' };
    }

    return { ok: true, uid: account.localId, email: account.email };
  } catch {
    return { ok: false, status: 401, error: 'Gagal memverifikasi sesi login.' };
  }
}

export function validateSafeGitlabHost(rawHost) {
  const parsed = new URL(String(rawHost || '').trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Host GitLab wajib menggunakan protokol HTTPS.');
  }
  const hostname = parsed.hostname.toLowerCase();
  const forbiddenHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254'];
  if (
    forbiddenHosts.includes(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    /^169\.254\./.test(hostname)
  ) {
    throw new Error('Host GitLab tidak diizinkan mengarah ke alamat jaringan internal.');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
