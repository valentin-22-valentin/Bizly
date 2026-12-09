import { h } from "./util.js";

let count = 0;

/** A text input with a suggestion list. source(text) -> [{label, detail?, group?, value}], may be async. */
export function combo({ input, source, onPick, onFree, delay = 0 }) {
  const id = `menu${++count}`;
  const menu = h("ul.menu", { id, role: "listbox", hidden: true });
  let items = [], active = -1, timer, asked = 0;
  const attrs = { role: "combobox", "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list", autocomplete: "off" };
  Object.entries(attrs).forEach(([k, v]) => input.setAttribute(k, v));

  function close() {
    asked++;
    clearTimeout(timer);
    menu.hidden = true;
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function mark(i, scroll = true) {
    active = i;
    menu.querySelectorAll("[role=option]").forEach((li, n) => {
      li.setAttribute("aria-selected", String(n === i));
      if (n !== i) return;
      input.setAttribute("aria-activedescendant", li.id);
      if (scroll) li.scrollIntoView({ block: "nearest" });
    });
  }
  function pick(item) {
    input.value = "";
    close();
    onPick(item.value);
  }
  function draw(markFirst) {
    let group;
    menu.replaceChildren(...items.flatMap((item, i) => {
      const li = h("li", {
        id: `${id}-${i}`, role: "option", "aria-selected": "false",
        onmousedown: (e) => { e.preventDefault(); if (e.button === 0) pick(item); },
        onmousemove: () => active !== i && mark(i, false),
      }, item.label, item.detail && h("small", item.detail));
      const rows = item.group && item.group !== group ? [h("li.group", { role: "presentation" }, item.group), li] : [li];
      group = item.group;
      return rows;
    }));
    menu.hidden = !items.length;
    menu.scrollTop = 0;
    input.setAttribute("aria-expanded", String(!menu.hidden));
    active = -1;
    if (items.length && markFirst) mark(0, false);
  }
  function ask() {
    const mine = ++asked, text = input.value.trim();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const found = await source(text);
      if (mine !== asked || document.activeElement !== input) return;
      items = found;
      draw(Boolean(text));
    }, text ? delay : 0);
  }

  input.addEventListener("input", ask);
  input.addEventListener("click", () => menu.hidden && ask());
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (menu.hidden) ask();
      else mark((active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const text = input.value.trim();
      if (!menu.hidden && active >= 0) pick(items[active]);
      else if (text && onFree) {
        input.value = "";
        close();
        onFree(text);
      }
    } else if (e.key === "Escape") close();
  });
  return menu;
}
