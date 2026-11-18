/** `src/lib/media/share-links.ts`: drive share links to the address of their file. */

import { driveFileId, driveFolderId, driveWithheldFile, filenameFromContentDisposition, oneDriveShareToken, resolveShareLink } from '@/lib/media/share-links'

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

  it('fetches a personal OneDrive link through the shares API', () => {
    const link = 'https://1drv.ms/i/s!AkGh3xyzAbCdEfGh?e=AbC123'
    const token = `u!${Buffer.from(link).toString('base64url')}`
    expect(oneDriveShareToken(link)).toBe(token)
    expect(token).not.toMatch(/[=+/]/)
    expect(resolveShareLink(link)).toEqual({
      provider: 'onedrive',
      fetchUrl: `https://api.onedrive.com/v1.0/shares/${token}/root/content`,
    })
    expect(resolveShareLink('https://1drv.ms/v/c/abc123/EdEfGh?e=x')).toMatchObject({ provider: 'onedrive' })
    expect(resolveShareLink('https://onedrive.live.com/?cid=ABC&resid=ABC%21123&authkey=%21k')).toMatchObject({ provider: 'onedrive' })
  })

  it('asks SharePoint for the download of a work or school link', () => {
    expect(resolveShareLink('https://contoso-my.sharepoint.com/:i:/g/personal/ana_contoso_com/EabcDEF?e=xyz')).toEqual({
      provider: 'onedrive',
      fetchUrl: 'https://contoso-my.sharepoint.com/:i:/g/personal/ana_contoso_com/EabcDEF?e=xyz&download=1',
    })
  })

  it('refuses OneDrive and SharePoint folders', () => {
    expect(resolveShareLink('https://1drv.ms/f/s!AkGh3xyz')).toEqual({ provider: 'onedrive', refusal: 'folder_link' })
    expect(resolveShareLink('https://contoso.sharepoint.com/:f:/s/team/EabcDEF')).toEqual({ provider: 'onedrive', refusal: 'folder_link' })
  })

  it.each([
    'https://onedrive.live.com/',
    'https://1drv.ms/',
    'https://contoso.sharepoint.com/sites/team/Shared%20Documents/a.png',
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

describe('driveWithheldFile', () => {
  it('is a 401/403/404, a sign-in redirect, or a page where the file should be', () => {
    expect(driveWithheldFile('google_drive', { status: 403, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(driveWithheldFile('google_drive', { status: 404, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(driveWithheldFile('google_drive', { status: 200, finalUrl: 'https://accounts.google.com/ServiceLogin?x', html: false })).toBe(true)
    expect(driveWithheldFile('google_drive', { status: 200, finalUrl: DOWNLOAD, html: true })).toBe(true)
    expect(driveWithheldFile('google_drive', { status: 200, finalUrl: DOWNLOAD, html: false })).toBe(false)
    expect(driveWithheldFile('google_drive', { status: 500, finalUrl: DOWNLOAD, html: true })).toBe(false)
  })

  it('reads a OneDrive refusal or sign-in page as withheld', () => {
    const api = 'https://api.onedrive.com/v1.0/shares/u!x/root/content'
    expect(driveWithheldFile('onedrive', { status: 500, finalUrl: api, html: false })).toBe(true)
    expect(driveWithheldFile('onedrive', { status: 200, finalUrl: 'https://login.live.com/login.srf', html: true })).toBe(true)
    expect(driveWithheldFile('onedrive', { status: 200, finalUrl: 'https://login.microsoftonline.com/x', html: false })).toBe(true)
    expect(driveWithheldFile('onedrive', { status: 200, finalUrl: api, html: false })).toBe(false)
    expect(driveWithheldFile('dropbox', { status: 200, finalUrl: 'https://www.dropbox.com/scl/fi/a', html: true })).toBe(true)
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

describe('driveFileId: one Drive file, many link spellings', () => {
  const id = '1ZyXwVuTsRqPoNmLkJiHgFeDcBa543210'
  it.each([
    `https://drive.google.com/file/d/${id}/view?usp=drivesdk`,
    `https://drive.google.com/file/d/${id}/view?usp=sharing`,
    `https://drive.google.com/u/1/file/d/${id}/view`,
    `https://drive.google.com/open?id=${id}`,
    `https://drive.google.com/uc?export=download&id=${id}`,
    `https://drive.usercontent.google.com/download?id=${id}&export=download`,
  ])('%s', (link) => {
    expect(driveFileId(link)).toBe(id)
  })

  it('is null for a folder, a Doc and anything else', () => {
    expect(driveFileId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp')).toBeNull()
    expect(driveFileId('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit')).toBeNull()
    expect(driveFileId('https://example.com/file/d/1AbCdEfGhIjKlMnOp/view')).toBeNull()
    expect(driveFileId('not a url')).toBeNull()
  })
})

describe('driveFolderId', () => {
  const id = '1AbCdEfGhIjKlMnOpQr'
  it.each([
    `https://drive.google.com/drive/folders/${id}?usp=sharing`,
    `https://drive.google.com/drive/u/0/folders/${id}`,
    `https://drive.google.com/drive/mobile/folders/${id}?usp=drivesdk`,
  ])('%s', (link) => {
    expect(driveFolderId(link)).toBe(id)
  })
  it('is null for a file link and other hosts', () => {
    expect(driveFolderId(`https://drive.google.com/file/d/${id}/view`)).toBeNull()
    expect(driveFolderId(`https://example.com/drive/folders/${id}`)).toBeNull()
  })
})
