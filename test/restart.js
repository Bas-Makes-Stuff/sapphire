// TEST ONLY: starts Sapphire on an existing data folder, prints what it remembers, and stops.
const { start } = await import('../server/index.js');
const { server, url, open } = await start();
const cookie = (await fetch(open, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
const headers = { cookie, Origin: url, 'Content-Type': 'application/json' };
if (process.argv[2]) await fetch(`${url}/api/user`, { method: 'POST', headers, body: process.argv[2] });
console.log(await (await fetch(`${url}/api/state`, { headers })).text());
server.closeAllConnections();
server.close();
