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

/**
 * The other participant's connection dropped. `vacated` is true when their
 * seat was freed (they left, or the reconnect grace ran out): their shared
 * settings no longer apply and the relay uses the defaults for that role.
 */
export const PeerLeftSchema = z.strictObject({
  ...base,
  type: z.literal('peer.left'),
  role: RoleSchema,
  vacated: z.boolean().optional(),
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
 * see exactly what will be felt. `pending` is true when the other
 * participant is not connected: the message is held for them, and a later
 * `msg.status` says whether it reached them or was dropped.
 */
export const MsgAckSchema = z.strictObject({
  ...base,
  type: z.literal('msg.ack'),
  id: MessageIdSchema,
  at: TimestampSchema,
  text: MessageTextSchema.optional(),
  pending: z.boolean().optional(),
});

export const DELIVERY_STATUSES = ['delivered', 'expired'] as const;
export const DeliveryStatusSchema = z.enum(DELIVERY_STATUSES);

/** Most status updates in one frame (the room history holds 50 messages). */
export const MAX_STATUS_UPDATES = 100;

/**
 * What happened to messages that were held for an absent participant:
 * `delivered` once they reconnect and receive them, `expired` when their
 * seat was freed first and the held messages were deleted unread.
 */
export const MsgStatusSchema = z.strictObject({
  ...base,
  type: z.literal('msg.status'),
  updates: z
    .array(z.strictObject({ id: MessageIdSchema, status: DeliveryStatusSchema }))
    .min(1)
    .max(MAX_STATUS_UPDATES),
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
  MsgStatusSchema,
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
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>;
export type MsgStatus = z.infer<typeof MsgStatusSchema>;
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
  'msg.status',
  'error',
  'pong',
];
