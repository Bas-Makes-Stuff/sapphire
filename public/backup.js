/* Putting a backup file back. Making one is a plain download. */
import { h, call, toast } from './ui.js';

const NAMES = { chat: ['chat', 'chats'], project: ['project', 'projects'], image: ['picture', 'pictures'], memory: ['memory', 'memories'] };
function summary(added) {
  const parts = Object.entries(NAMES).filter(([k]) => added[k]).map(([k, [one, more]]) => `${added[k]} ${added[k] === 1 ? one : more}`);
  return parts.length ? `Added ${parts.join(', ')}.` : 'Everything in this backup was already here.';
}

/** A button that asks for a backup file and puts it back. `after` gets the user as saved by then. */
export function restoreButton(label, after, look = 'btn.small') {
  const file = h('input', { type: 'file', accept: '.sapphire', hidden: true, onchange: async () => {
    const [f] = file.files;
    file.value = '';
    if (!f) return;
    button.disabled = true;
    button.textContent = 'Restoring…';
    try {
      const { added, user } = await call('POST', 'backup', f);
      await after(user);
      toast(`${summary(added)} Connect your AIs again, because keys are never in a backup.`, { ms: 7000, mood: 'happy' });
    } catch (e) { toast(e.message, 6000); }
    button.disabled = false;
    button.textContent = label;
  } });
  const button = h(`button.${look}`, { type: 'button', onclick: () => file.click() }, label);
  return h('span', file, button);
}
