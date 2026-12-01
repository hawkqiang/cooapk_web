'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./feed.js');
const auth = require('./core/coolapk-auth.js');
const md5 = require('./lib/md5.js');
const { paths, https, mediaUrl, normalize, entities, hotBoards, extractHotCapsules } = globalThis.FeedUI;

test('MD5 matches RFC 1321 test vectors and Token V3 is deterministic', () => {
  assert.equal(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5('hello'), '5d41402abc4b2a76b9719d911017c592');
  const t1 = auth.tokenAt('synthetic-device-001', 1770000000);
  const t2 = auth.tokenAt('synthetic-device-001', 1770000000);
  assert.equal(t1, t2);
  assert.ok(t1.startsWith('v3') && t1.length > 70);
});

test('upgrades Coolapk HTTP media URLs to HTTPS and rejects unsafe schemes', () => {
  assert.equal(mediaUrl('http://image.coolapk.com/feed/a.jpg'), 'https://image.coolapk.com/feed/a.jpg');
  assert.equal(mediaUrl('//avatar.coolapk.com/u.jpg'), 'https://avatar.coolapk.com/u.jpg');
  assert.equal(mediaUrl('feed/pic.png'), 'https://image.coolapk.com/feed/pic.png');
  assert.equal(mediaUrl('https://evil.example/a.jpg'), '');
  assert.equal(https('javascript:alert(1)'), '');
});

test('normalizes feed, apk, topic, product, user and skips config cards', () => {
  const rows = entities([
    { entityTemplate: 'configCard', id: '1' },
    { entityTemplate: 'feedListCard', entities: [{ id: '1001', username: 'alice', message: 'hello', pic: 'http://image.coolapk.com/a.jpg' }] },
    { entityType: 'apk', id: '2001', apkname: 'com.demo.app', title: 'DemoApp', score: '4.8' },
    { entityType: 'topic', id: '3001', title: '手机摄影', hot_num: 12000 },
    { entityType: 'product', id: '4001', title: '小米18', star_average_score: '4.6' },
    { entityType: 'user', uid: '5001', username: 'bob', fans: 99 }
  ]);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].kind, 'feed');
  assert.equal(rows[0].pics[0], 'https://image.coolapk.com/a.jpg');
  assert.equal(rows[1].kind, 'apk');
  assert.equal(rows[2].kind, 'topic');
  assert.equal(rows[3].kind, 'product');
  assert.equal(rows[4].kind, 'user');
});

test('renders emoji syntax and keeps fid on comments', () => {
  const { renderCoolapkEmoji, getEmojiUrl, EMOJI_MAP } = globalThis.FeedUI;
  assert.ok(Object.keys(EMOJI_MAP).length > 100);
  assert.equal(getEmojiUrl('滑稽'), 'https://static.coolapk.com/emoticons/v9/coolapk_emotion_62_huaji.png');
  const out = renderCoolapkEmoji('好活[滑稽]普通[不存在]');
  assert.ok(out.includes('coolapk_emotion_62_huaji.png'));
  assert.ok(out.includes('[不存在]'));
  const row = normalize({ id: '617746240', fid: '75283171', username: 'alice', message: 'hi', entityType: 'feed_reply' });
  assert.equal(row.fid, '75283171');
});

test('builds search, hotBoards, replyDetail, subReplies and extracts hot capsules', () => {
  assert.equal(hotBoards.length, 5);
  assert.equal(paths.search('小米', 'feed', { page: 2 }), '/v6/search?searchValue=%E5%B0%8F%E7%B1%B3&type=feed&show_flag=1&page=2');
  assert.equal(paths.replyDetail('617746240'), '/v6/feed/replyDetail?id=617746240');
  assert.equal(paths.subReplies('75283171', '617746240', { page: 1 }), '/v6/feed/hotReplyList?id=75283171&rid=617746240&discussMode=1&page=1');
  const caps = extractHotCapsules([{ entityTemplate: 'capsuleListCard', entities: [{ title: '小米17', url: '/t/小米17' }] }]);
  assert.equal(caps.length, 1);
  assert.equal(caps[0].title, '小米17');
});
