import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, isDateKey, safeYoutubeId, safeMatchId, safeHttpUrl, safeNwflUrl, safeChannelId } from '../src/safe.js';

test('escapeHtml encodes markup and quotes', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(escapeHtml(`"&'`), '&quot;&amp;&#39;');
});

test('date keys must be real calendar days', () => {
  assert.equal(isDateKey('2026-12-19'), true);
  assert.equal(isDateKey('2026-13-01'), false);
  assert.equal(isDateKey('19-12-2026'), false);
  assert.equal(isDateKey('2026-12-19T00:00:00Z'), false);
});

test('YouTube ids and match ids reject injection payloads', () => {
  assert.equal(safeYoutubeId('abcDEF12345'), 'abcDEF12345');
  assert.equal(safeYoutubeId('abc"><script>'), '');
  assert.equal(safeMatchId('match-101'), 'match-101');
  assert.equal(safeMatchId('<img src=x>'), '');
});

test('only https URLs are accepted, and NWFL links stay on thenwfl.com', () => {
  assert.equal(safeHttpUrl('https://wsrv.nl/?url=example.com'), 'https://wsrv.nl/?url=example.com');
  assert.equal(safeHttpUrl('http://example.com/logo.png'), 'https://example.com/logo.png');
  assert.equal(safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(safeHttpUrl('data:text/html,hi'), '');
  assert.equal(safeNwflUrl('https://thenwfl.com/preview/'), 'https://thenwfl.com/preview/');
  assert.equal(safeNwflUrl('https://evil.example/phish'), '');
  assert.equal(safeChannelId('UCG5qGWdu8nIRZqJ_GgDwQ-w'), 'UCG5qGWdu8nIRZqJ_GgDwQ-w');
  assert.equal(safeChannelId('../etc/passwd'), '');
});
