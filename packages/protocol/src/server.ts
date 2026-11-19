import { z } from 'zod';
import {
  ErrorCodeSchema,
  MessageIdSchema,
  MessageSourceSchema,
  MessageTextSchema,
  MorseStringSchema,
  RequestIdSchema,
  ResumeTokenSchema,
  RoleSchema,
  RoomCodeSchema,
  SettingsPatchSchema,
  TimestampSchema,
  VersionSchema,
} from './common.js';

/** Fields every server message carries. `reqId` echoes the client request. */
const base = {
  v: VersionSchema,
  reqId: RequestIdSchema.optional(),
};

/** A new room exists; share `code` with the other person. */
export const RoomCreatedSchema = z.strictObject({
  ...base,
  type: z.literal('room.created'),
  code: RoomCodeSchema,
  role: RoleSchema,
  expiresAt: TimestampSchema,
  resumeToken: ResumeTokenSchema.optional(),
});

/** You are in the room. `peers` lists the roles already present. */
export const RoomJoinedSchema = z.strictObject({
  ...base,
  type: z.literal('room.joined'),
  code: RoomCodeSchema,
  role: RoleSchema,
  peers: z.array(RoleSchema).max(2),
  expiresAt: TimestampSchema,
  resumeToken: ResumeTokenSchema.optional(),
  /** True when this join reclaimed an existing seat with a resume token. */
  resumed: z.boolean().optional(),
});

export const PeerJoinedSchema = z.strictObject({
  ...base,
  type: z.literal('peer.joined'),
  role: RoleSchema,
});

export const PeerLeftSchema = z.strictObject({
  ...base,
  type: z.literal('peer.left'),
  role: RoleSchema,
});

/** The other participant started or stopped composing. */
export const PeerTappingSchema = z.strictObject({
  ...base,
  type: z.literal('peer.tapping'),
  from: RoleSchema,
  active: z.boolean(),
});

/** The other participant changed their delivery preferences. */
export const PeerSettingsSchema = z.strictObject({
  ...base,
  type: z.literal('peer.settings'),
  from: RoleSchema,
  settings: SettingsPatchSchema,
});

/**
 * A message to render. `text` is what to deliver (possibly compressed),
 * `morse` its Morse rendering, `original` the uncompressed text when it differs.
 */
export const MsgDeliverSchema = z.strictObject({
  ...base,
  type: z.literal('msg.deliver'),
  id: MessageIdSchema,
  text: MessageTextSchema,
  morse: MorseStringSchema,
  original: MessageTextSchema.optional(),
  from: RoleSchema,
  source: MessageSourceSchema,
  at: TimestampSchema,
});

/**
 * The server accepted and relayed message `id`. `text` is the form the
 * other participant receives (after relay compression), so the sender can
 * see exactly what will be felt.
 */
export const MsgAckSchema = z.strictObject({
  ...base,
  type: z.literal('msg.ack'),
  id: MessageIdSchema,
  at: TimestampSchema,
  text: MessageTextSchema.optional(),
});

export const ErrorMessageSchema = z.strictObject({
  ...base,
  type: z.literal('error'),
  code: ErrorCodeSchema,
  message: z.string().min(1).max(300),
});

export const PongSchema = z.strictObject({
  ...base,
  type: z.literal('pong'),
  t: TimestampSchema,
  serverTime: TimestampSchema,
});

export const ServerMessageSchema = z.discriminatedUnion('type', [
  RoomCreatedSchema,
  RoomJoinedSchema,
  PeerJoinedSchema,
  PeerLeftSchema,
  PeerTappingSchema,
  PeerSettingsSchema,
  MsgDeliverSchema,
  MsgAckSchema,
  ErrorMessageSchema,
  PongSchema,
]);

export type RoomCreated = z.infer<typeof RoomCreatedSchema>;
export type RoomJoined = z.infer<typeof RoomJoinedSchema>;
export type PeerJoined = z.infer<typeof PeerJoinedSchema>;
export type PeerLeft = z.infer<typeof PeerLeftSchema>;
export type PeerTapping = z.infer<typeof PeerTappingSchema>;
export type PeerSettings = z.infer<typeof PeerSettingsSchema>;
export type MsgDeliver = z.infer<typeof MsgDeliverSchema>;
export type MsgAck = z.infer<typeof MsgAckSchema>;
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;
export type Pong = z.infer<typeof PongSchema>;
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
export type ServerMessageType = ServerMessage['type'];

export const SERVER_MESSAGE_TYPES: readonly ServerMessageType[] = [
  'room.created',
  'room.joined',
  'peer.joined',
  'peer.left',
  'peer.tapping',
  'peer.settings',
  'msg.deliver',
  'msg.ack',
  'error',
  'pong',
];
