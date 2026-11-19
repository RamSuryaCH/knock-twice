import type { Role } from '@knock-twice/protocol';

export interface ThreadItem {
  id: string;
  text: string;
  from: Role;
  at: number;
  original?: string | undefined;
  acked?: boolean | undefined;
  source?: string;
}

/** Conversation log. Speaker messages in parchment, tapped replies glowing in ectoplasm. */
export default function Thread({
  items,
  me,
  onReplay,
  emptyText = 'No messages yet.',
}: {
  items: readonly ThreadItem[];
  me: Role | 'both';
  onReplay?: (item: ThreadItem) => void;
  emptyText?: string;
}) {
  const time = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="thread" role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation">
      {items.length === 0 ? (
        <p className="thread-empty">{emptyText}</p>
      ) : (
        <ol className="thread-list">
          {items.map((m) => {
            const mine = me !== 'both' && m.from === me;
            return (
              <li key={m.id} className={`bubble bubble-${m.from}${mine ? ' is-mine' : ''}`}>
                <div className="bubble-meta">
                  <span className="bubble-who">{m.from === 'speaker' ? (mine ? 'You said' : 'Speaker') : mine ? 'You tapped' : 'Tapped reply'}</span>
                  <time dateTime={new Date(m.at).toISOString()}>{time(m.at)}</time>
                  {mine && m.acked !== undefined && <span className="bubble-ack">{m.acked ? 'Delivered' : 'Sending'}</span>}
                </div>
                <p className="bubble-text">{m.from === 'tapper' ? m.text.toLowerCase() : m.text}</p>
                {m.original !== undefined && m.original !== m.text && (
                  <p className="bubble-original">
                    <span className="sr-only">Original wording: </span>
                    {m.original}
                  </p>
                )}
                {onReplay !== undefined && m.from === 'speaker' && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onReplay(m)}>
                    Replay
                    <span className="sr-only"> message: {m.text}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
