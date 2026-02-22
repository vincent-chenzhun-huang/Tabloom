/**
 * React hook that subscribes to chrome.runtime.onMessage and
 * provides a send() helper. Handles listener cleanup on unmount.
 */

import { useEffect, useCallback, useRef } from 'react';
import type { ExtensionMessage, MessageResponse } from '../../types/messages';

type MessageHandler = (message: ExtensionMessage) => void;

export function useExtensionMessages(onMessage: MessageHandler) {
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;

  useEffect(() => {
    const listener = (message: ExtensionMessage) => {
      handlerRef.current(message);
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const send = useCallback(
    async (message: ExtensionMessage): Promise<MessageResponse> => {
      return chrome.runtime.sendMessage(message);
    },
    [],
  );

  return { send };
}
