type Heard = (text: string, final: boolean) => void;
type Listener = { stop: () => void };
export function waitForQuestion(
  listenOnce: (lang: string, onHeard: Heard, onDone: () => void) => Promise<Listener>,
  lang: string,
  onHeard: Heard,
  onQuestion: (text: string) => void,
  shouldIgnore?: (text: string) => boolean,
): Listener;