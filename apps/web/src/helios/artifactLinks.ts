/** A Claude artifact page (claude.ai/artifact/…, claude.ai/code/artifact/…), which opens in the built-in browser. */
export function isClaudeArtifactUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { hostname, pathname } = new URL(url);
  return (
    (hostname === "claude.ai" || hostname === "www.claude.ai") && /\/artifacts?\//.test(pathname)
  );
}
