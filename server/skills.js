/* Skills: instructions you use more than once, with the settings that go with them. */
import { all, get, run, transaction } from './db.js';
import { HttpError } from './errors.js';

/** Everyone starts with these three. They can be changed and deleted like any other. */
const FIRST = [
  ['Code review', `Review the code the user gives or points to.
1. Look for bugs first: wrong logic, missed edge cases, errors nobody handles, security holes, things that go wrong when two happen at once.
2. Then what will make it hard to change later.
List what you find from most to least serious. For each one: where it is, what goes wrong with a concrete example, and the fix as a short piece of code.
Say plainly what you could not check, for example code you did not get to see. Leave out matters of taste. If the code is fine, say so in one sentence.`, 0],
  ['UX critique', `Look at the design, screen or flow the user describes or shows, as someone who has never seen it before.
Judge: is it clear what this is and what to do first, does the most important thing stand out, how many steps does the main task take, what happens when something is empty, slow or goes wrong, is the wording plain, does it work with a keyboard, small screen and poor eyesight.
Name the three problems that cost users the most, worst first. For each one: what a user would do or think, why, and one concrete change. Then list small fixes in one line each. End with what works well and should stay, in one sentence.`, 0],
  ['Spec writer', `Turn the request into a spec that someone else can build from without asking questions.
Write it as a file named spec.md with these parts: the goal in two sentences, who it is for, what is included and what is not, the steps a user takes, numbered requirements that can each be tested, what happens when something is empty or fails, the data that is kept, and open questions.
Where the user left something open, choose the simplest sensible option and mark it as an assumption. Only ask first when the spec would be worthless without the answer.`, null],
];

const shape = (s) => ({ ...s, web: s.web === null ? null : Boolean(s.web) });
const FIELDS = 'id, name, prompt, web, model, effort, project_id AS project';

export function list(user) {
  if (!user.skills) {
    transaction(() => {
      run('UPDATE users SET skills=1 WHERE id=?', user.id);
      for (const [name, prompt, web] of FIRST) run('INSERT INTO skills(user_id,name,prompt,web,created) VALUES(?,?,?,?,?)', user.id, name, prompt, web, Date.now());
    });
    user.skills = 1;
  }
  return all(`SELECT ${FIELDS} FROM skills WHERE user_id=? ORDER BY name COLLATE NOCASE`, user.id).map(shape);
}
export const one = (user, id) => { const s = get(`SELECT ${FIELDS} FROM skills WHERE id=? AND user_id=?`, Number(id), user.id); return s ? shape(s) : null; };

/** Checks and saves a skill. `projectOf` makes sure the project is the user's own. */
export function save(user, id, body, projectOf) {
  const old = id ? one(user, id) : { name: '', prompt: '', web: null, model: '', effort: '', project: null };
  if (!old) throw new HttpError(404, 'That skill is already gone.');
  const s = { ...old };
  if (body.name !== undefined) s.name = String(body.name).replace(/\s+/g, ' ').trim().slice(0, 60);
  if (body.prompt !== undefined) s.prompt = String(body.prompt).trim().slice(0, 8000);
  if (body.web !== undefined) s.web = typeof body.web === 'boolean' ? body.web : null;
  if (body.model !== undefined) s.model = String(body.model || '').slice(0, 200);
  if (body.effort !== undefined) s.effort = String(body.effort || '').slice(0, 20);
  if (body.project !== undefined) s.project = body.project ? projectOf(user, body.project).id : null;
  if (!s.name) throw new HttpError(400, 'Give the skill a name.');
  if (!s.prompt) throw new HttpError(400, 'Write what the AI should do.');
  const values = [s.name, s.prompt, s.web === null ? null : Number(s.web), s.model, s.effort, s.project];
  if (id) run('UPDATE skills SET name=?, prompt=?, web=?, model=?, effort=?, project_id=? WHERE id=?', ...values, s.id);
  else s.id = Number(run('INSERT INTO skills(name,prompt,web,model,effort,project_id,user_id,created) VALUES(?,?,?,?,?,?,?,?)', ...values, user.id, Date.now()).lastInsertRowid);
  return s;
}
export const remove = (user, id) => run('DELETE FROM skills WHERE id=? AND user_id=?', Number(id), user.id);
