/* Skills: instructions you use more than once. Picked in the message box, kept in Settings > Skills or in a project. */
import { h, icon, call, toast, ask, menu, dropDialog } from './ui.js';
import { S, drawComposer, projectNow, EFFORTS } from './app.js';
import { openSettings } from './settings.js';

export const loadSkills = async () => { S.skills = await call('GET', 'skills'); };
const usable = () => S.skills.filter((s) => !s.project || s.project === projectNow()?.id);

/** Uses a skill in this chat, with its own model, effort and research. Taking it off puts those back. */
export function useSkill(s) {
  if (S.skill) { Object.assign(S, S.skill.before); S.skill = null; }
  if (s) {
    const before = { model: S.model, effort: S.effort, web: S.web };
    S.skill = { id: s.id, name: s.name, before };
    if (s.model) {
      if (['fusion', 'auto'].includes(s.model) || S.models.some((x) => x.id === s.model && x.ready)) S.model = s.model;
      else toast(`The AI of "${s.name}" isn't connected right now, so your own choice stays.`, 4500);
    }
    if (s.effort) S.effort = s.effort;
    if (s.web !== null) S.web = s.web;
  }
  drawComposer();
}
export function skillMenu(anchor) {
  menu(anchor, [
    ...usable().map((s) => ({ icon: S.skill?.id === s.id ? 'check' : 'spark', label: s.name, run: () => useSkill(S.skill?.id === s.id ? null : s) })),
    S.skill && { icon: 'x', label: 'No skill', run: () => useSkill(null) },
    { icon: 'gear', label: 'Manage skills', run: () => openSettings('skills') },
  ]);
}
export const skillButton = () => (S.skill
  ? h('button.pill.skill', { type: 'button', 'aria-pressed': 'true', 'aria-haspopup': 'menu', title: `Skill: ${S.skill.name}`, onclick: (e) => skillMenu(e.currentTarget) }, icon('spark'), h('span', S.skill.name))
  : h('button.icon-btn.skill', { type: 'button', 'aria-label': 'Use a skill', title: 'Use a skill (type /)', 'aria-haspopup': 'menu', onclick: (e) => skillMenu(e.currentTarget) }, icon('spark')));

/** Makes or changes one. Gives true when something was saved. */
function edit(s, project) {
  return new Promise((resolve) => {
    let saved = false;
    const field = (label, control) => h('label.field', h('span', label), control);
    const select = (options, now) => h('select.input', Object.entries(options).map(([v, t]) => h('option', { value: v, selected: v === now }, t)));
    const name = h('input.input', { value: s?.name || '', maxlength: 60, placeholder: 'For example: Code review', autocomplete: 'off' });
    const prompt = h('textarea.input', { value: s?.prompt || '', maxlength: 8000, rows: 9, placeholder: 'What should the AI do, in which order, and what should the answer look like?' });
    const web = select({ '': 'As I set it', on: 'On', off: 'Off' }, s?.web === true ? 'on' : s?.web === false ? 'off' : '');
    const ready = S.models.filter((x) => x.ready).sort((a, b) => b.rank - a.rank).slice(0, 60);
    const model = select({ '': 'As I set it', fusion: 'Fusion', auto: 'Best free', ...Object.fromEntries(ready.map((x) => [x.id, x.name])), ...(s?.model && !['fusion', 'auto'].includes(s.model) && !ready.some((x) => x.id === s.model) ? { [s.model]: `${s.model} (not connected)` } : {}) }, s?.model || '');
    const effort = select({ '': 'As I set it', ...Object.fromEntries(Object.entries(EFFORTS).filter(([k]) => k !== 'auto')) }, s?.effort || '');
    const where = select({ '': 'In every chat', ...Object.fromEntries(S.projects.map((p) => [p.id, `Only in ${p.name}`])) }, String((s ? s.project : project) || ''));
    const d = h('dialog.sheet-form', h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const body = { name: name.value, prompt: prompt.value, web: { on: true, off: false }[web.value] ?? null, model: model.value, effort: effort.value, project: Number(where.value) || null };
      try { await call(s ? 'PATCH' : 'POST', s ? `skills/${s.id}` : 'skills', body); saved = true; await loadSkills(); d.close(); } catch (x) { toast(x.message); (name.value.trim() ? prompt : name).focus(); }
    } }, h('h2', s ? 'Change skill' : 'New skill'), field('Name', name), field('What the AI should do', prompt),
    h('div.form-cols', field('AI', model), field('Effort', effort), field('Research', web), field('Where', where)),
    h('div.row.end', h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button.btn.main', { type: 'submit' }, 'Save'))));
    d.addEventListener('close', () => { dropDialog(d); resolve(saved); });
    document.body.append(d);
    d.showModal();
    name.focus();
  });
}

/** The list with everything you can do. `project` shows only what belongs to that project. */
export function skillList(project) {
  const box = h('div.skill-list');
  const draw = () => {
    const list = S.skills.filter((s) => !project || s.project === project);
    const row = (s) => {
      const extra = [{ true: 'Research on', false: 'Research off' }[s.web], s.model && (s.model === 'fusion' ? 'Fusion' : s.model === 'auto' ? 'Best free' : S.models.find((x) => x.id === s.model)?.name || s.model), s.effort && `${EFFORTS[s.effort] || s.effort} effort`, !project && s.project && `only in ${S.projects.find((p) => p.id === s.project)?.name}`].filter(Boolean).join(', ');
      return h('div.opt', h('div', h('b', s.name), h('small', extra || s.prompt.split('\n')[0].slice(0, 90))), h('div.row',
        h('button.icon-btn', { type: 'button', title: 'Change', 'aria-label': `Change ${s.name}`, onclick: async () => { if (await edit(s)) draw(); } }, icon('pen')),
        h('button.icon-btn', { type: 'button', title: 'Delete', 'aria-label': `Delete ${s.name}`, onclick: async () => { if (!(await ask({ title: `Delete ${s.name}?`, text: 'Its instructions are gone for good.', ok: 'Delete', danger: true }))) return; try { await call('DELETE', `skills/${s.id}`); await loadSkills(); if (S.skill?.id === s.id) useSkill(null); draw(); } catch (x) { toast(x.message); } } }, icon('trash'))));
    };
    box.replaceChildren(...[list.length ? h('div.rows', list.map(row)) : null, h('div', h('button.btn.small', { type: 'button', onclick: async () => { if (await edit(null, project)) draw(); } }, icon('plus'), 'New skill'))].filter(Boolean));
  };
  draw();
  return box;
}
