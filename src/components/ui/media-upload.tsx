/**
 * Shared media-file shape used by the compose flow and post previews.
 *
 * The drag-and-drop `MediaUpload` component that once lived here was removed —
 * nothing rendered it. Media attachment goes through the compose media picker
 * and the post-card MCP iframe. Only the type survives; the module path is kept
 * so existing `@/components/ui/media-upload` imports stay valid.
 */
export interface MediaFile {
  file: File;
  preview: string;
  type: 'image' | 'video' | 'pdf' | 'other';
  firebaseUrl?: string; // Optional Firebase Storage URL if already uploaded
}
