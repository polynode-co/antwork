/**
 * Shared media-file shape used by the compose flow and post previews.
 *
 * The drag-and-drop `MediaUpload` component that once lived here was removed —
 * nothing rendered it. Media attachment goes through the compose media picker
 * (the MCP tools link to it with `focus=media`). Only the type survives; the
 * module path is kept so existing `@/components/ui/media-upload` imports stay
 * valid.
 */
export interface MediaFile {
  file: File;
  preview: string;
  type: 'image' | 'video' | 'pdf' | 'other';
  firebaseUrl?: string; // Optional Firebase Storage URL if already uploaded
  /**
   * Video length in seconds, when it could be measured.
   *
   * Read in the browser at pick time (`readVideoDurationFromFile`) or carried
   * over from the library doc. `undefined` means unknown and must never be
   * treated as zero — every duration check here refuses only on a number it
   * actually read. Persisted onto the media doc so later surfaces (MCP, the
   * server-side publish gate) can enforce the platform cap without
   * downloading the file.
   */
  durationSeconds?: number | null;
}
