/** Keep waiting through silent recognition rounds, but release the mic before answering. */
export function waitForQuestion(listenOnce, lang, onHeard, onQuestion, shouldIgnore = () => false) {
  let stopped = false;
  let current = null;
  let retry = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (retry !== null) clearTimeout(retry);
    current?.stop();
    current = null;
  };

  const round = async () => {
    if (stopped) return;
    let last = '';
    let finished = false;
    const listener = await listenOnce(lang, (text, final) => {
      if (stopped || finished) return;
      last = text.trim();
      onHeard(last, final);
    }, () => {
      if (stopped || finished) return;
      finished = true;
      if (last && !shouldIgnore(last)) {
        stop();
        onQuestion(last);
      } else {
        onHeard('', false);
        retry = setTimeout(round, 300);
      }
    });
    // The completion callback can run before the async start resolves.
    if (stopped || finished) listener.stop();
    else current = listener;
  };

  void round();
  return { stop };
}