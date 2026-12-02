import { sanitizeFileName, storageObjectPath } from '@/lib/media/upload-contract';

/**
 * Storage rules let anyone `get` an object under `workspaces/**` by its exact
 * path, so an uploaded file's name must carry something nobody can guess: the
 * workspace id, a time and the original file name are not enough on their own.
 */
describe('storageObjectPath', () => {
  const SHAPE = /^workspaces\/ws_1\/media\/(\d{13})-([0-9a-f]{32})-(.+)$/;

  it('puts 16 random bytes between the time and the file name', () => {
    const path = storageObjectPath('ws_1', 'media', 'holiday photo.jpg');
    const match = SHAPE.exec(path);
    expect(match).not.toBeNull();
    expect(match![3]).toBe('holiday photo.jpg');
  });

  it('never repeats for the same file in the same millisecond', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      const paths = new Set(Array.from({ length: 50 }, () => storageObjectPath('ws_1', 'media', 'a.png')));
      expect(paths.size).toBe(50);
    } finally {
      now.mockRestore();
    }
  });

  it('keeps the kind prefix and the sanitized name', () => {
    const path = storageObjectPath('ws_1', 'logo', '../../etc/passwd');
    expect(path.startsWith('workspaces/ws_1/logo/')).toBe(true);
    expect(path.endsWith(`-${sanitizeFileName('../../etc/passwd')}`)).toBe(true);
    expect(path.split('/')).toHaveLength(4);
  });
});
