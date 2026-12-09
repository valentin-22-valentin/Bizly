// On a phone the map is a page of its own, over the rest. The phone's back button closes it too.
const phone = matchMedia("(max-width: 860px), (max-width: 960px) and (max-height: 500px)");
const main = document.getElementById("main");

export const isPhone = () => phone.matches;
export const mapIsOpen = () => main.dataset.map === "open";
export function openMap() {
  if (!phone.matches || mapIsOpen()) return;
  document.activeElement?.blur(); // puts the keyboard away
  main.dataset.map = "open";
  history.pushState({ map: true }, "");
}
export function closeMap() {
  if (mapIsOpen()) history.back();
}
export const onMapClosed = (then) => {
  const pop = () => then();
  addEventListener("popstate", pop);
  return () => removeEventListener("popstate", pop);
};
addEventListener("popstate", () => delete main.dataset.map);
document.getElementById("map-back").addEventListener("click", closeMap);
document.getElementById("map-open").addEventListener("click", openMap);
export const mapSays = (text) => (document.getElementById("map-says").textContent = text);
