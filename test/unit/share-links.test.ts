/** `src/lib/media/share-links.ts`: drive share links to the address of their file. */

import { filenameFromContentDisposition, googleWithheldFile, resolveShareLink } from '@/lib/media/share-links'

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const DOWNLOAD = `https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t`

describe('resolveShareLink', () => {
  it.each([
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com/u/1/file/d/${ID}/view`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?export=download&id=${ID}`,
    `https://docs.google.com/uc?export=download&id=${ID}`,
    `https://drive.usercontent.google.com/download?id=${ID}&export=download`,
    `  https://drive.google.com/file/d/${ID}/view  `,
  ])('fetches the Drive file behind %s', (link) => {
    expect(resolveShareLink(link)).toEqual({ provider: 'google_drive', fetchUrl: DOWNLOAD })
  })

  it('takes a Doc or a Slides deck as its PDF', () => {
    expect(resolveShareLink(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toEqual({
      provider: 'google_docs',
      fetchUrl: `https://docs.google.com/document/d/${ID}/export?format=pdf`,
    })
    expect(resolveShareLink(`https://docs.google.com/presentation/d/${ID}/edit#slide=id.p`)).toEqual({
      provider: 'google_docs',
      fetchUrl: `https://docs.google.com/presentation/d/${ID}/export/pdf`,
    })
  })

  it('refuses folders on either drive', () => {
    expect(resolveShareLink(`https://drive.google.com/drive/folders/${ID}?usp=sharing`)).toEqual({ provider: 'google_drive', refusal: 'folder_link' })
    expect(resolveShareLink(`https://drive.google.com/drive/u/0/folders/${ID}`)).toEqual({ provider: 'google_drive', refusal: 'folder_link' })
    expect(resolveShareLink('https://www.dropbox.com/scl/fo/abc123/def?rlkey=k&dl=0')).toEqual({ provider: 'dropbox', refusal: 'folder_link' })
    expect(resolveShareLink('https://www.dropbox.com/sh/abc123/def?dl=0')).toEqual({ provider: 'dropbox', refusal: 'folder_link' })
  })

  it('asks Dropbox for the download, keeping the link key', () => {
    expect(resolveShareLink('https://www.dropbox.com/scl/fi/abc123/clip.mp4?rlkey=k1&st=s1&dl=0')).toEqual({
      provider: 'dropbox',
      fetchUrl: 'https://www.dropbox.com/scl/fi/abc123/clip.mp4?rlkey=k1&st=s1&dl=1',
    })
    expect(resolveShareLink('https://dropbox.com/s/abc123/photo.jpg?raw=1')).toEqual({
      provider: 'dropbox',
      fetchUrl: 'https://dropbox.com/s/abc123/photo.jpg?dl=1',
    })
  })

  it.each([
    'https://cdn.example.com/a.png',
    'https://drive.google.com.evil.example/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
    'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit',
    'https://drive.google.com/file/d/short/view',
    'https://drive.google.com/drive/my-drive',
    'https://www.dropbox.com/home',
    'ftp://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
    'not a url',
  ])('leaves %s alone', (link) => {
    expect(resolveShareLink(link)).toBeNull()
  })
})

describe('googleWithheldFile', () => {
  it('is a 401/403/404, a sign-in redirect, or a page where the file should be', () => {
    expect(googleWithheldFile({ status: 403, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(googleWithheldFile({ status: 404, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(googleWithheldFile({ status: 200, finalUrl: 'https://accounts.google.com/ServiceLogin?x', html: false })).toBe(true)
    expect(googleWithheldFile({ status: 200, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(googleWithheldFile({ status: 200, finalUrl: DOWNLOAD, html: false })).toBe(false)
    expect(googleWithheldFile({ status: 500, finalUrl: DOWNLOAD, html: true })).toBe(false)
  })
})

describe('filenameFromContentDisposition', () => {
  it('prefers filename*, falls back to filename, and drops any path', () => {
    expect(filenameFromContentDisposition(`attachment; filename="a.mp4"; filename*=UTF-8''Sentadilla%20%C3%BAltima.mp4`)).toBe('Sentadilla última.mp4')
    expect(filenameFromContentDisposition('attachment; filename="clip.mov"')).toBe('clip.mov')
    expect(filenameFromContentDisposition('attachment; filename=plain.png')).toBe('plain.png')
    expect(filenameFromContentDisposition('attachment; filename="../../etc/passwd"')).toBe('passwd')
    expect(filenameFromContentDisposition(null)).toBeNull()
    expect(filenameFromContentDisposition('inline')).toBeNull()
  })
})
