import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Role, SettingsPatch } from '@knock-twice/protocol';
import { browserClock } from '../output/clock';
import { RoomClient, configuredRelayOrigin, relayUrl, type RoomSnapshot, type SocketLike, type ThreadMessage } from './RoomClient';

export interface UseRoomOptions {
  role: Role;
  code?: string | undefined;
  settings?: SettingsPatch;
  onMessage?: (message: ThreadMessage) => void;
}

function browserSocket(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

function sessionStore(): Storage | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

/** React binding for RoomClient: one client per seat (role + code) for the component's life. */
export function useRoom(options: UseRoomOptions): { snapshot: RoomSnapshot; client: RoomClient } {
  const { role, code } = options;
  const onMessageRef = useRef(options.onMessage);
  onMessageRef.current = options.onMessage;
  const settingsRef = useRef(options.settings);
  settingsRef.current = options.settings;

  // A new client only when the seat changes; later settings go through syncSettings.
  const client = useMemo(
    () =>
      new RoomClient({
        url: relayUrl(window.location, configuredRelayOrigin()),
        role,
        ...(code !== undefined ? { code } : {}),
        socketFactory: browserSocket,
        clock: browserClock,
        storage: sessionStore(),
        ...(settingsRef.current !== undefined ? { settings: settingsRef.current } : {}),
        onMessage: (m) => onMessageRef.current?.(m),
      }),
    [role, code],
  );

  useEffect(() => {
    client.connect();
    return () => client.close();
  }, [client]);

  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  return { snapshot, client };
}
