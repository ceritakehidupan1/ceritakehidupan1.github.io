import { jsonResponse, verifyOwnerRequest } from './_auth.js';

export async function onRequestGet(context) {
  const auth = await verifyOwnerRequest(context.request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  const url = new URL(context.request.url);
  return jsonResponse({
    appUrl: (context.env && context.env.APP_URL) || url.origin,
    hasServerGitlabToken: Boolean(
      context.env && context.env.GITLAB_TOKEN && String(context.env.GITLAB_TOKEN).trim().length > 0
    ),
  });
}
