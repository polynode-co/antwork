'use client';

import { useCallback, useRef, useState } from 'react';

interface UploadResult {
  success: true;
  mediaId: string;
  url: string;
  type: string;
  name: string;
  size: number;
}

interface UploadMediaClientProps {
  token: string;
}

const ACCEPT = 'image/*,video/*,application/pdf';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadMediaClient({ token }: UploadMediaClientProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<UploadResult | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const upload = useCallback(
    async (file: File) => {
      setError(null);
      setDone(null);
      setIsUploading(true);
      try {
        const form = new FormData();
        form.append('file', file);
        const res = await fetch('/api/mcp/upload-media', {
          method: 'POST',
          headers: { 'x-mcp-token': token },
          body: form,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          setError((data?.error as string) || 'Upload failed.');
          return;
        }
        setDone(data as UploadResult);
      } catch (err) {
        console.error('[upload-media] failed:', err);
        setError('Upload failed. Please try again.');
      } finally {
        setIsUploading(false);
      }
    },
    [token],
  );

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLLabelElement>) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) void upload(file);
    },
    [upload],
  );

  if (done) {
    return (
      <div className="border border-[#E5E2DC] bg-white rounded-md p-8 text-center">
        <div className="text-[#16A34A] font-sans text-[15px] font-semibold mb-2">
          ✓ Uploaded — added to your media library.
        </div>
        <div className="font-sans text-[14px] text-[#555555] mb-6">
          {done.name} · {formatSize(done.size)} · {done.type}
        </div>
        <p className="font-sans text-[13px] text-[#777777] mb-4">
          You can close this tab and return to your chat. Tell the assistant
          the upload is done — they&apos;ll find this file via{' '}
          <code className="font-mono text-[12px] bg-[#FAF7F1] px-1.5 py-0.5 rounded">
            list_media
          </code>
          .
        </p>
        <button
          type="button"
          onClick={() => {
            setDone(null);
            setError(null);
          }}
          className="font-sans text-[13px] text-[#FF6D1F] hover:underline"
        >
          Upload another file
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        className={[
          'flex flex-col items-center justify-center gap-3',
          'min-h-[260px] rounded-md border-2 border-dashed',
          'cursor-pointer transition-colors px-6 text-center',
          isDragging
            ? 'border-[#FF6D1F] bg-[#FF6D1F]/[0.04]'
            : 'border-[#D6D2C8] bg-white hover:border-[#FF6D1F]/60 hover:bg-[#FAF7F1]/40',
          isUploading ? 'pointer-events-none opacity-70' : '',
        ].join(' ')}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
        <div className="font-sans text-[15px] font-semibold text-[#1A1A1A]">
          {isUploading ? 'Uploading…' : 'Drop a file here'}
        </div>
        {!isUploading && (
          <div className="font-sans text-[13px] text-[#777777]">
            or click to browse · images, videos, or PDFs
          </div>
        )}
        {!isUploading && (
          <div className="font-sans text-[12px] text-[#999999]">
            Image / PDF up to 25 MB · Video up to 100 MB
          </div>
        )}
      </label>

      {error ? (
        <div className="font-sans text-[13px] text-[#B91C1C] bg-[#FEE2E2] border border-[#FECACA] rounded-md px-3 py-2">
          {error}
        </div>
      ) : null}
    </div>
  );
}
