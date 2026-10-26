import {
  escapeLittleText,
  resolveLinkedInMentions,
  toLittleTextCommentary,
  toUgcShareCommentary,
} from '@/lib/platforms/linkedin/mentions';
import { parseLinkedInCompanyRef } from '@/lib/platforms/linkedin/companies';
import type { UserTag } from '@/types/database';

const ACME: UserTag = {
  username: 'Acme Inc.',
  handle: 'acme',
  platformId: 'urn:li:organization:42',
  platform: 'linkedin',
  type: 'mention',
};
const JANE: UserTag = { username: 'Jane Smith', platformId: 'urn:li:person:abc', platform: 'linkedin', type: 'mention' };

describe('LinkedIn mentions', () => {
  it('links the exact name without the @ (LinkedIn ignores a span one character long)', () => {
    expect(toUgcShareCommentary('Hello @Acme Inc. team', [ACME])).toEqual({
      text: 'Hello Acme Inc. team',
      attributes: [
        {
          start: 6,
          length: 9,
          value: { 'com.linkedin.common.CompanyAttributedEntity': { company: 'urn:li:organization:42' } },
        },
      ],
    });
  });

  it('rewrites @vanity or another casing to the registered name', () => {
    expect(resolveLinkedInMentions('Thanks @ACME!', [ACME])).toEqual({
      text: 'Thanks Acme Inc.!',
      mentions: [{ start: 7, length: 9, urn: 'urn:li:organization:42' }],
    });
  });

  it('keeps offsets right with several mentions, members included', () => {
    const { text, attributes } = toUgcShareCommentary('@acme hired @Jane Smith', [JANE, ACME]);
    expect(text).toBe('Acme Inc. hired Jane Smith');
    expect(attributes?.map(a => text.slice(a.start, a.start + a.length))).toEqual(['Acme Inc.', 'Jane Smith']);
    expect(attributes?.[1].value).toEqual({ 'com.linkedin.common.MemberAttributedEntity': { member: 'urn:li:person:abc' } });
  });

  it('leaves email addresses, longer words and untagged @names alone', () => {
    expect(toUgcShareCommentary('mail sales@acme.com or @acmecorp or @Bob', [ACME])).toEqual({
      text: 'mail sales@acme.com or @acmecorp or @Bob',
    });
  });

  it('ignores non-LinkedIn tags and tags without a LinkedIn URN', () => {
    const ig: UserTag = { username: 'acme', platform: 'instagram', type: 'photo_tag' };
    const bare: UserTag = { username: 'acme', platform: 'linkedin' };
    expect(toUgcShareCommentary('Hi @acme', [ig, bare])).toEqual({ text: 'Hi @acme' });
  });

  it('writes little text for /rest/posts, escaping reserved characters but not hashtags', () => {
    expect(toLittleTextCommentary('Big news (really) from @acme! #launch * done', [ACME])).toBe(
      'Big news \\(really\\) from @[Acme Inc.](urn:li:organization:42)! #launch \\* done',
    );
    expect(escapeLittleText('a # b @ c_d')).toBe('a \\# b \\@ c\\_d');
  });
});

describe('parseLinkedInCompanyRef', () => {
  it.each([
    ['https://www.linkedin.com/company/acme-corp/', { kind: 'vanity', vanityName: 'acme-corp' }],
    ['linkedin.com/showcase/Acme-Labs?trk=x', { kind: 'vanity', vanityName: 'acme-labs' }],
    ['https://www.linkedin.com/company/1234/admin', { kind: 'id', id: '1234' }],
    ['urn:li:organization:99', { kind: 'id', id: '99' }],
    ['@acme', { kind: 'vanity', vanityName: 'acme' }],
    ['Acme Corp', { kind: 'vanity', vanityName: 'acme-corp' }],
  ])('%s', (input, expected) => {
    expect(parseLinkedInCompanyRef(input)).toEqual(expected);
  });

  it('refuses addresses that are not LinkedIn Pages', () => {
    expect(parseLinkedInCompanyRef('https://acme.com')).toBeNull();
    expect(parseLinkedInCompanyRef('https://www.linkedin.com/in/jane')).toBeNull();
    expect(parseLinkedInCompanyRef('  ')).toBeNull();
  });
});
