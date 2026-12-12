import type { Status } from './shared/protocol.ts';

const badges: Record<Status, [string, string]> = {
  ready: ['ON', '#087660'],
  limited: ['!', '#AE420F'],
  loading: ['…', '#45566A'],
  ad: ['Ad', '#45566A'],
  off: ['', '#45566A'],
  idle: ['', '#45566A'],
};
chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.tab?.id === undefined ||
    sender.frameId !== 0 ||
    sender.origin !== 'https://www.youtube.com' ||
    typeof message !== 'string' ||
    !Object.hasOwn(badges, message)
  )
    return;
  const tabId = sender.tab.id;
  const [text, color] = badges[message as Status];
  // A tab may have closed between receipt and application.
  void Promise.all([
    chrome.action.setBadgeBackgroundColor({ tabId, color }),
    chrome.action.setBadgeText({ tabId, text }),
  ]).catch(() => {});
});
