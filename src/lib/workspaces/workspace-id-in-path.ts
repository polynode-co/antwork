/** The workspace id in a signed-in address (`/es/workspace/<id>/compose`), if any. */
export function workspaceIdInPath(pathname: string | null): string | null {
  const id = pathname?.match(/\/workspace\/([^/?#]+)/)?.[1]
  return id && id !== 'new' ? id : null
}
