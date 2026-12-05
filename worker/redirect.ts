// Sends everything on the old japango address to the same path on the
// game's new address (wrangler.redirect.toml).
export default {
  fetch(request: Request, env: { TARGET: string }): Response {
    const url = new URL(request.url)
    return Response.redirect(env.TARGET.replace(/\/$/, '') + url.pathname + url.search, 301)
  },
}
