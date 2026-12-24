import { useLayoutEffect, useRef } from 'react';
import { useHeld } from '@earendil-works/pi-roam/v1/web';
import { AgentConversation, SessionPresence } from '@earendil-works/pi-roam/v1/sessions';
import { AttachDrop, SessionComposer, Transcript, TranscriptDock, useMarkRead } from '@earendil-works/pi-roam/v1/web/transcript';

function EmbeddedChat() {
  const { session, conversation } = window.pippiChat;
  const composer = useRef(null);
  useLayoutEffect(() => {
    void window.webkit.messageHandlers.pippiRuntime.postMessage('rendered').catch(() => {});
  }, []);
  const feed = useHeld(AgentConversation, { session, conversation }, []);
  const { onShown, error } = useMarkRead(session);
  useHeld(SessionPresence, { session }, []);
  const writes = feed.kind === 'ready' && feed.held.can.send !== undefined;
  return <main style={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
    <AttachDrop to={composer}>
      {error && <p role="alert">{error}</p>}
      <Transcript session={session} conversation={conversation} onShown={onShown}
        onQuote={writes ? quote => composer.current?.quote(quote) : undefined}
        onPickModel={writes ? () => composer.current?.pickModel() : undefined} />
      <TranscriptDock>
        {writes && <SessionComposer session={session} conversation={conversation} ref={composer} />}
        {feed.kind === 'ready' && !writes && <small>Read-only chat</small>}
      </TranscriptDock>
    </AttachDrop>
  </main>;
}
