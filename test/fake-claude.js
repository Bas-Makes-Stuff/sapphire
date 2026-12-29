// TEST ONLY: answers like the Claude Code program would, without any account.
import fs from 'node:fs';

const args = process.argv.slice(2);
const state = process.env.FAKE_STATE;
const say = (j) => process.stdout.write(`${JSON.stringify(j)}\n`);

if (args[0] === 'auth') {
  say({ loggedIn: state !== 'signedout', authMethod: { signedout: 'none', key: 'api_key' }[state] || 'claude.ai' });
  process.exitCode = state === 'signedout' ? 1 : 0;
} else {
  let input = '';
  for await (const c of process.stdin) input += c;
  fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({
    args, input, system: fs.readFileSync(args[args.indexOf('--system-prompt-file') + 1], 'utf8'),
    billed: Object.keys(process.env).filter((k) => k.startsWith('ANTHROPIC_')),
  }));
  if (state === 'limit') {
    say({ type: 'assistant', error: 'rate_limit' });
    say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit, resets 3pm" });
  } else {
    const delta = (d) => say({ type: 'stream_event', event: { type: 'content_block_delta', delta: d } });
    say({ type: 'system', subtype: 'init' });
    delta({ type: 'thinking_delta', thinking: 'Hm. ' });
    delta({ type: 'text_delta', text: 'Answer from ' });
    delta({ type: 'text_delta', text: 'the Claude plan.' });
    say({ type: 'result', subtype: 'success', is_error: false, result: 'Answer from the Claude plan.' });
  }
}
