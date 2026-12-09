// What is in the two forms, kept with the user's account: still there next time, on any computer.
const saved = { form: {}, people: {} };
const changed = new Set();
let timer;

export function remember(user) {
  saved.form = user.form;
  saved.people = user.people;
}
export const left = (which) => saved[which];
export function keep(which, values) {
  if (JSON.stringify(values) === JSON.stringify(saved[which])) return;
  saved[which] = values;
  changed.add(which);
  clearTimeout(timer);
  timer = setTimeout(send, 800);
}
export async function send() {
  clearTimeout(timer);
  if (!changed.size) return;
  const body = JSON.stringify(Object.fromEntries([...changed].map((which) => [which, saved[which]])));
  changed.clear();
  // keepalive: gets there even if the page is being closed
  await fetch("/api/me", { method: "PATCH", keepalive: true, body, headers: { "Content-Type": "application/json" } }).catch(() => {});
}
addEventListener("pagehide", send);
