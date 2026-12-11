import { jsonResponse, validateSafeGitlabHost, verifyOwnerRequest } from '../_auth.js';

export async function onRequestPost(context) {
  const auth = await verifyOwnerRequest(context.request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  try {
    const body = await context.request.json();
    const { gitlabHost, projectId, token } = body || {};
    const resolvedToken =
      typeof token === 'string' && token.trim().length > 0
        ? token.trim()
        : String((context.env && context.env.GITLAB_TOKEN) || '').trim();

    if (!resolvedToken) {
      return jsonResponse({ error: 'Token GitLab (Personal Access Token) wajib diisi.' }, 400);
    }
    if (typeof projectId !== 'string' || projectId.trim().length === 0 || projectId.length > 120) {
      return jsonResponse({ error: 'Project ID atau path repositori GitLab tidak valid.' }, 400);
    }

    const safeHost = validateSafeGitlabHost(
      typeof gitlabHost === 'string' && gitlabHost.trim() ? gitlabHost : 'https://gitlab.com'
    );

    const apiUrl = `${safeHost}/api/v4/projects/${encodeURIComponent(projectId.trim())}`;
    const glRes = await fetch(apiUrl, {
      headers: {
        'PRIVATE-TOKEN': resolvedToken,
        Accept: 'application/json',
      },
    });

    if (!glRes.ok) {
      const errText = await glRes.text();
      return jsonResponse(
        { error: `GitLab menolak koneksi (${glRes.status}): ${errText.slice(0, 180)}` },
        glRes.status
      );
    }

    const project = await glRes.json();
    return jsonResponse({
      ok: true,
      projectId: String(project.id),
      projectName: project.name_with_namespace || project.path_with_namespace || projectId,
      defaultBranch: project.default_branch || 'main',
      webUrl: project.web_url || '',
      visibility: project.visibility || 'private',
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Gagal terhubung ke GitLab API.' },
      400
    );
  }
}
