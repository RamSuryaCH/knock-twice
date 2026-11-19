import { z } from 'zod';
import {
  MessageIdSchema,
  MessageSourceSchema,
  MessageTextSchema,
  RequestIdSchema,
  ResumeTokenSchema,
  RoleSchema,
  RoomCodeSchema,
  SettingsPatchSchema,
  TimestampSchema,
  VersionSchema,
} from './common.js';

/** Fields every client message carries. */
const base = {
  v: VersionSchema,
  reqId: RequestIdSchema.optional(),
};

/** Open a new room. The creator chooses their own role. */
export const RoomCreateSchema = z.strictObject({
  ...base,
  type: z.literal('room.create'),
  role: RoleSchema,
});

/**
 * Join an existing room by its six-character code. Send the `resumeToken`
 * from an earlier room.created / room.joined to reclaim your seat after a
 * dropped connection.
 */
export const RoomJoinSchema = z.strictObject({
  ...base,
  type: z.literal('room.join'),
  code: RoomCodeSchema,
  role: RoleSchema,
  resumeToken: ResumeTokenSchema.optional(),
});

/** Leave the current room. */
export const RoomLeaveSchema = z.strictObject({
  ...base,
  type: z.literal('room.leave'),
});

/** Send a conversation message to the other participant. */
export const MsgTextSchema = z.strictObject({
  ...base,
  type: z.literal('msg.text'),
  id: MessageIdSchema,
  text: MessageTextSchema,
  source: MessageSourceSchema,
});

/** Typing indicator: the tapper (or speaker) started or stopped composing. */
export const MsgTappingSchema = z.strictObject({
  ...base,
  type: z.literal('msg.tapping'),
  active: z.boolean(),
});

/** Share delivery preferences (speed, haptics, compression) with the room. */
export const SettingsSyncSchema = z.strictObject({
  ...base,
  type: z.literal('settings.sync'),
  settings: SettingsPatchSchema,
});

/** Keep-alive and latency probe. `t` is echoed back in `pong`. */
export const PingSchema = z.strictObject({
  ...base,
  type: z.literal('ping'),
  t: TimestampSchema,
});

export const ClientMessageSchema = z.discriminatedUnion('type', [
  RoomCreateSchema,
  RoomJoinSchema,
  RoomLeaveSchema,
  MsgTextSchema,
  MsgTappingSchema,
  SettingsSyncSchema,
  PingSchema,
]);

export type RoomCreate = z.infer<typeof RoomCreateSchema>;
export type RoomJoin = z.infer<typeof RoomJoinSchema>;
export type RoomLeave = z.infer<typeof RoomLeaveSchema>;
export type MsgText = z.infer<typeof MsgTextSchema>;
export type MsgTapping = z.infer<typeof MsgTappingSchema>;
export type SettingsSync = z.infer<typeof SettingsSyncSchema>;
export type Ping = z.infer<typeof PingSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type ClientMessageType = ClientMessage['type'];

export const CLIENT_MESSAGE_TYPES: readonly ClientMessageType[] = [
  'room.create',
  'room.join',
  'room.leave',
  'msg.text',
  'msg.tapping',
  'settings.sync',
  'ping',
];
