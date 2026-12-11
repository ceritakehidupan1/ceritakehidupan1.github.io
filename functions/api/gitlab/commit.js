import { jsonResponse, validateSafeGitlabHost, verifyOwnerRequest } from '../_auth.js';

export async function onRequestPost(context) {
  const auth = await verifyOwnerRequest(context.request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  try {
    const body = await context.request.json();
    const { gitlabHost, projectId, branch, token, commitMessage, files } = body || {};
    const resolvedToken =
      typeof token === 'string' && token.trim().length > 0
        ? token.trim()
        : String((context.env && context.env.GITLAB_TOKEN) || '').trim();

    if (!resolvedToken) {
      return jsonResponse({ error: 'Token GitLab (Personal Access Token) wajib diisi.' }, 400);
    }
    if (typeof projectId !== 'string' || projectId.trim().length === 0 || projectId.length > 120) {
      return jsonResponse({ error: 'Project ID GitLab tidak valid.' }, 400);
    }
    if (typeof branch !== 'string' || branch.trim().length === 0 || branch.length > 64) {
      return jsonResponse({ error: 'Nama branch GitLab tidak valid.' }, 400);
    }
    if (!Array.isArray(files) || files.length === 0 || files.length > 5) {
      return jsonResponse({ error: 'Daftar file untuk commit tidak valid.' }, 400);
    }

    const safeHost = validateSafeGitlabHost(
      typeof gitlabHost === 'string' && gitlabHost.trim() ? gitlabHost : 'https://gitlab.com'
    );
    const encodedProject = encodeURIComponent(projectId.trim());
    const cleanBranch = branch.trim();
    const actions = [];

    for (const f of files) {
      if (
        !f ||
        typeof f.filePath !== 'string' ||
        typeof f.content !== 'string' ||
        f.filePath.trim().length === 0 ||
        f.filePath.includes('..') ||
        f.filePath.startsWith('/')
      ) {
        return jsonResponse({ error: 'Path file GitLab tidak valid.' }, 400);
      }
      const cleanPath = f.filePath.trim();
      const checkUrl = `${safeHost}/api/v4/projects/${encodedProject}/repository/files/${encodeURIComponent(
        cleanPath
      )}?ref=${encodeURIComponent(cleanBranch)}`;

      const checkRes = await fetch(checkUrl, {
        method: 'HEAD',
        headers: { 'PRIVATE-TOKEN': resolvedToken },
      });

      actions.push({
        action: checkRes.ok ? 'update' : 'create',
        file_path: cleanPath,
        content: f.content,
      });
    }

    const commitUrl = `${safeHost}/api/v4/projects/${encodedProject}/repository/commits`;
    const glRes = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'PRIVATE-TOKEN': resolvedToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        branch: cleanBranch,
        commit_message:
          typeof commitMessage === 'string' && commitMessage.trim().length > 0
            ? commitMessage.trim().slice(0, 220)
            : 'chore(links): update short links untuk ceritakehidupan.web.id',
        actions,
      }),
    });

    if (!glRes.ok) {
      const errText = await glRes.text();
      return jsonResponse(
        { error: `GitLab commit gagal (${glRes.status}): ${errText.slice(0, 220)}` },
        glRes.status
      );
    }

    const commitData = await glRes.json();
    return jsonResponse({
      ok: true,
      commitId: commitData.id,
      shortId: commitData.short_id,
      webUrl: commitData.web_url || '',
      createdAt: commitData.created_at || new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Gagal mengirim commit ke GitLab.' },
      400
    );
  }
}
