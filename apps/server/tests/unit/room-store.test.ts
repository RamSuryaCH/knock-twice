import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, isRoomCode } from '@knock-twice/protocol';
import type { MsgDeliver } from '@knock-twice/protocol';
import { HISTORY_LIMIT, MemoryRoomStore, generateRoomCode } from '../../src/rooms/RoomStore.js';
import { ManualClock } from '../helpers.js';

function deliver(id: string, from: 'speaker' | 'tapper' = 'speaker'): MsgDeliver {
  return { v: 1, type: 'msg.deliver', id, text: 'HI', morse: '.... ..', from, source: 'typed', at: 1 };
}

function store(clock: ManualClock, extra: Partial<ConstructorParameters<typeof MemoryRoomStore>[0]> = {}) {
  return new MemoryRoomStore({ ttlMs: 60 * 60_000, maxRooms: 10, reconnectGraceMs: 60_000, ...extra });
}

describe('generateRoomCode', () => {
  it('produces valid codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 500; i += 1) {
      const code = generateRoomCode();
      expect(isRoomCode(code)).toBe(true);
      for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
    }
  });
});

describe('MemoryRoomStore', () => {
  it('creates rooms and enforces MAX_ROOMS', async () => {
    const clock = new ManualClock();
    const s = store(clock, { maxRooms: 2 });
    expect(await s.create(clock.now())).not.toBeNull();
    expect(await s.create(clock.now())).not.toBeNull();
    expect(await s.create(clock.now())).toBeNull();
    expect((await s.stats()).rooms).toBe(2);
  });

  it('retries on a code collision instead of merging rooms', async () => {
    const clock = new ManualClock();
    const codes = ['AAAAAA', 'AAAAAA', 'BBBBBB'];
    const s = store(clock, { generateCode: () => codes.shift() ?? 'CCCCCC' });
    const a = await s.create(clock.now());
    const b = await s.create(clock.now());
    expect(a?.code).toBe('AAAAAA');
    expect(b?.code).toBe('BBBBBB');
  });

  it('seats one speaker and one tapper, then reports ROOM_FULL or ROLE_TAKEN', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const room = await s.create(clock.now());
    const code = room?.code ?? '';
    const a = await s.join(code, 'speaker', undefined, clock.now());
    expect(a.ok && a.peers).toEqual([]);
    expect(await s.join(code, 'speaker', undefined, clock.now())).toEqual({ ok: false, reason: 'ROLE_TAKEN' });
    const b = await s.join(code, 'tapper', undefined, clock.now());
    expect(b.ok && b.peers).toEqual(['speaker']);
    expect(await s.join(code, 'tapper', undefined, clock.now())).toEqual({ ok: false, reason: 'ROOM_FULL' });
    expect(await s.join('ZZZZZZ', 'tapper', undefined, clock.now())).toEqual({ ok: false, reason: 'ROOM_NOT_FOUND' });
  });

  it('lets a dropped participant resume with the token, rotating it', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    const first = await s.join(code, 'tapper', undefined, clock.now());
    if (!first.ok) throw new Error('join failed');
    await s.markAway(code, 'tapper', clock.now());
    expect((await s.join(code, 'tapper', undefined, clock.now())).ok).toBe(false);
    expect((await s.join(code, 'tapper', 'wrong-token-wrong-token', clock.now())).ok).toBe(false);
    const again = await s.join(code, 'tapper', first.resumeToken, clock.now());
    expect(again.ok && again.resumed).toBe(true);
    if (again.ok) expect(again.resumeToken).not.toBe(first.resumeToken);
  });

  it('frees an away seat after the grace period', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    await s.markAway(code, 'tapper', clock.now());
    clock.advance(60_001);
    const fresh = await s.join(code, 'tapper', undefined, clock.now());
    expect(fresh.ok && fresh.resumed).toBe(false);
  });

  it('replays undelivered messages to a late joiner and to a resumed seat', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.record(code, 'tapper', deliver('m1'), clock.now());
    await s.record(code, 'tapper', deliver('m2'), clock.now());
    const tapper = await s.join(code, 'tapper', undefined, clock.now());
    if (!tapper.ok) throw new Error('join failed');
    expect(tapper.missed.map((m) => m.message.id)).toEqual(['m1', 'm2']);
    await s.markDelivered(code, 'tapper', tapper.missed[1]?.seq ?? 0);

    await s.markAway(code, 'tapper', clock.now());
    await s.record(code, 'tapper', deliver('m3'), clock.now());
    const resumed = await s.join(code, 'tapper', tapper.resumeToken, clock.now());
    expect(resumed.ok && resumed.missed.map((m) => m.message.id)).toEqual(['m3']);
  });

  it('starts a new occupant with an empty history after the seat is left', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    const reader = await s.join(code, 'tapper', undefined, clock.now());
    if (!reader.ok) throw new Error('join failed');
    await s.record(code, 'tapper', deliver('private-1'), clock.now());
    await s.record(code, 'speaker', deliver('reply-1', 'tapper'), clock.now());
    await s.leave(code, 'tapper', clock.now());

    const stranger = await s.join(code, 'tapper', undefined, clock.now());
    expect(stranger.ok && stranger.resumed).toBe(false);
    expect(stranger.ok && stranger.missed).toEqual([]);
    // Messages sent after the seat was freed are still for whoever sits there next.
    await s.record(code, 'tapper', deliver('for-next'), clock.now());
    await s.leave(code, 'tapper', clock.now());
    await s.record(code, 'tapper', deliver('after-leave'), clock.now());
    const next = await s.join(code, 'tapper', undefined, clock.now());
    expect(next.ok && next.missed.map((m) => m.message.id)).toEqual(['after-leave']);
  });

  it('starts a new occupant with an empty history after the grace period frees the seat', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    await s.markAway(code, 'tapper', clock.now());
    await s.record(code, 'tapper', deliver('unread-by-owner'), clock.now());
    clock.advance(60_001);
    const stranger = await s.join(code, 'tapper', undefined, clock.now());
    expect(stranger.ok && stranger.missed).toEqual([]);
  });

  it('recalls recorded messages by sender and id', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    expect(await s.recall(code, 'speaker', 'm1', clock.now())).toBeNull();
    await s.record(code, 'tapper', deliver('m1'), clock.now());
    expect(await s.recall(code, 'speaker', 'm1', clock.now())).toMatchObject({
      message: { id: 'm1', text: 'HI' },
      pending: false,
    });
    expect(await s.recall(code, 'tapper', 'm1', clock.now())).toBeNull();
    for (let i = 0; i < HISTORY_LIMIT; i += 1) await s.record(code, 'tapper', deliver(`x${i}`), clock.now());
    expect(await s.recall(code, 'speaker', 'm1', clock.now())).toBe('seen');
    expect(await s.recall('ZZZZZZ', 'speaker', 'm1', clock.now())).toBeNull();
  });

  it('reports held messages to their sender as delivered once the recipient receives them', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.record(code, 'tapper', deliver('live'), clock.now());
    await s.record(code, 'tapper', deliver('h1'), clock.now(), { held: true });
    await s.record(code, 'tapper', deliver('h2'), clock.now(), { held: true });
    expect(await s.recall(code, 'speaker', 'h1', clock.now())).toMatchObject({ pending: true });
    const reader = await s.join(code, 'tapper', undefined, clock.now());
    if (!reader.ok) throw new Error('join failed');
    expect(await s.takeNotices(code, 'speaker')).toEqual([]);
    await s.markDelivered(code, 'tapper', reader.missed.at(-1)?.seq ?? 0);
    expect(await s.takeNotices(code, 'speaker')).toEqual([
      { kind: 'status', id: 'h1', status: 'delivered' },
      { kind: 'status', id: 'h2', status: 'delivered' },
    ]);
    // Drained, and the messages are no longer pending.
    expect(await s.takeNotices(code, 'speaker')).toEqual([]);
    expect(await s.recall(code, 'speaker', 'h1', clock.now())).toMatchObject({ pending: false });
  });

  it('reports held messages as expired when the grace period frees the seat', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    await s.record(code, 'tapper', deliver('felt'), clock.now());
    await s.markAway(code, 'tapper', clock.now());
    await s.record(code, 'tapper', deliver('lost'), clock.now(), { held: true });
    await s.record(code, 'speaker', deliver('reply', 'tapper'), clock.now());
    clock.advance(60_001);
    await s.sweep(clock.now());
    expect(await s.takeNotices(code, 'speaker')).toEqual([
      { kind: 'status', id: 'lost', status: 'expired' },
      { kind: 'vacated', role: 'tapper' },
    ]);
    // The freed seat's own notices are not inherited by the next occupant.
    expect(await s.takeNotices(code, 'tapper')).toEqual([]);
  });

  it('reports a held message pushed out of the history buffer as expired', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.record(code, 'tapper', deliver('oldest'), clock.now(), { held: true });
    for (let i = 0; i < HISTORY_LIMIT; i += 1) await s.record(code, 'tapper', deliver(`x${i}`), clock.now(), { held: true });
    expect(await s.takeNotices(code, 'speaker')).toEqual([{ kind: 'status', id: 'oldest', status: 'expired' }]);
  });

  it('forgets a vacated notice once someone takes the freed seat', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    await s.leave(code, 'tapper', clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    expect(await s.takeNotices(code, 'speaker')).toEqual([]);
  });

  it('keeps only the last 50 messages and de-duplicates by sender and id', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) await s.record(code, 'tapper', deliver(`m${i}`), clock.now());
    expect(await s.record(code, 'tapper', deliver('m59'), clock.now())).toEqual({ ok: true, duplicate: true });
    const sameIdOtherSender = await s.record(code, 'speaker', deliver('m59', 'tapper'), clock.now());
    expect(sameIdOtherSender.ok && sameIdOtherSender.duplicate).toBe(false);
    const tapper = await s.join(code, 'tapper', undefined, clock.now());
    expect(tapper.ok && tapper.missed).toHaveLength(HISTORY_LIMIT - 1);
    expect(tapper.ok && tapper.missed[0]?.message.id).toBe('m11');
  });

  it('merges settings and shares them with the joining peer', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'tapper', undefined, clock.now());
    const merged = await s.updateSettings(code, 'tapper', { wpm: 8, compression: 'telegraphese' }, clock.now());
    expect(merged).toMatchObject({ wpm: 8, compression: 'telegraphese', haptics: true });
    const speaker = await s.join(code, 'speaker', undefined, clock.now());
    expect(speaker.ok && speaker.peerSettings).toEqual({ tapper: { wpm: 8, compression: 'telegraphese' } });
    expect(await s.updateSettings(code, 'speaker', {}, clock.now())).not.toBeNull();
    expect(await s.updateSettings('ZZZZZZ', 'speaker', { wpm: 9 }, clock.now())).toBeNull();
  });

  it('expires idle rooms after the sliding TTL and unjoined rooms sooner', async () => {
    const clock = new ManualClock();
    const s = new MemoryRoomStore({ ttlMs: 30 * 60_000, maxRooms: 10, unjoinedTtlMs: 5 * 60_000 });
    const unjoined = (await s.create(clock.now()))?.code ?? '';
    const used = (await s.create(clock.now()))?.code ?? '';
    await s.join(used, 'speaker', undefined, clock.now());
    clock.advance(5 * 60_000);
    expect(await s.sweep(clock.now())).toEqual([unjoined]);
    clock.advance(20 * 60_000);
    await s.record(used, 'tapper', deliver('keepalive'), clock.now());
    clock.advance(20 * 60_000);
    expect(await s.sweep(clock.now())).toEqual([]);
    clock.advance(10 * 60_000 + 1);
    expect(await s.sweep(clock.now())).toEqual([used]);
  });

  it('forgets a room as soon as both people leave', async () => {
    const clock = new ManualClock();
    const s = store(clock);
    const code = (await s.create(clock.now()))?.code ?? '';
    await s.join(code, 'speaker', undefined, clock.now());
    await s.join(code, 'tapper', undefined, clock.now());
    await s.leave(code, 'speaker', clock.now());
    expect(await s.getRoom(code)).not.toBeNull();
    await s.leave(code, 'tapper', clock.now());
    expect(await s.getRoom(code)).toBeNull();
  });
});
