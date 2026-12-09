import { h } from "./util.js";

// Portraits put together from parts, like a police sketch.
const INK = "#15171c", SKIN = "#fff";
const COLORS = { dark: INK, brown: "#70431f", fair: "#b8741a", grey: "#8d939d" };
const line = (d, width = 2) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dots = (c, r, spots) => spots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join("");

const BACK = {
  long: (c) => `<path d="M27 46C24 14 76 14 73 46L77 78C70 83 62 80 60 74H40C38 80 30 83 23 78Z" fill="${c}"/>`,
  curly: (c) => dots(c, 9.5, [[30, 34], [27, 45], [29, 56], [70, 34], [73, 45], [71, 56], [38, 25], [50, 21], [62, 25]]),
  bun: (c) => dots(c, 8.5, [[50, 14.5]]),
};
const FRONT = {
  short: (c) => `<path d="M30.5 47C27 26 38 18.5 51 18.5C65 18.5 72 28 69.5 47C68 41 66.5 36 62 33C52 36 41 34 36 31.5C33 36 32 41 30.5 47Z" fill="${c}"/>`,
  long: (c) => `<path d="M30 50C27 27 38 19 50 19C63 19 73 27 70 50C68 41 62 35 53 28C47 36 34 38 30 50Z" fill="${c}"/>`,
  bun: (c) => `<path d="M30.5 46C29 27 39 20 50 20C61 20 71 27 69.5 46C66 35 59 30 50 30C41 30 34 35 30.5 46Z" fill="${c}"/>`,
  curly: (c) => dots(c, 7, [[36, 30], [44, 26], [53, 26], [62, 29]]),
  bald: (c) => `<path d="M31 40C28 42 29 50 31.5 53C32 48 32 44 33 40ZM69 40C72 42 71 50 68.5 53C68 48 68 44 67 40Z" fill="${c}"/>`,
};

/** The portrait of somebody with {sex, age, looks: {hair, hair_color, glasses, beard}}. */
export function face({ sex, age, looks = {} }) {
  const c = COLORS[looks.hair_color] ?? INK;
  const hair = FRONT[looks.hair] ? looks.hair : sex === "F" ? "long" : "short";
  const woman = sex === "F", beard = looks.beard && !woman && age > 18;
  const el = h("div.face", { "aria-hidden": "true" });
  // Only fixed pieces go in here, nothing that anybody has typed.
  el.innerHTML = `<svg viewBox="0 0 100 100">${[
    BACK[hair]?.(c),
    `<path d="M12 101C13 84 30 78 50 78C70 78 87 84 88 101Z" fill="${INK}"/>`,
    `<path d="${woman ? "M42.5 60H57.5V73C58.5 78 62 79.5 65 80.5C60 91 40 91 35 80.5C38 79.5 41.5 78 42.5 73Z" : "M42.5 60H57.5V77C57.5 84 42.5 84 42.5 77Z"}" fill="${SKIN}" stroke="${INK}" stroke-width="2"/>`,
    !woman && `<path d="M41 77L50 88L59 77L63 80L55 95L50 88L45 95L37 80Z" fill="${SKIN}"/>`,
    `<g fill="${SKIN}" stroke="${INK}" stroke-width="2"><circle cx="31" cy="50" r="4.5"/><circle cx="69" cy="50" r="4.5"/>`,
    `<path d="M31 42C31 29 39 24 50 24C61 24 69 29 69 42C69 58 62 70 50 70C38 70 31 58 31 42Z"/></g>`,
    beard && `<path d="M31 46C33 55 38 56 43 55C47 53.5 53 53.5 57 55C62 56 67 55 69 46C70 62 62 73.5 50 73.5C38 73.5 30 62 31 46Z" fill="${c}"/>`,
    FRONT[hair](c),
    line("M40 42.5Q43 40.8 46 42.2M54 42.2Q57 40.8 60 42.5", 1.8),
    dots(INK, 2, [[43.2, 47.5], [56.8, 47.5]]),
    looks.glasses
      ? `<g fill="none" stroke="${INK}" stroke-width="2"><circle cx="43" cy="47.5" r="6.3"/><circle cx="57" cy="47.5" r="6.3"/><path d="M36.5 46.5L31.5 45M63.5 46.5L68.5 45"/></g>`
      : line("M50.5 48L49 54H51.5", 1.6),
    beard ? `<path d="M45 60Q50 63.5 55 60" fill="none" stroke="${SKIN}" stroke-width="2.6" stroke-linecap="round"/>` : line("M43.5 59.5Q50 65 56.5 59.5"),
    age >= 58 && line("M37.5 53.5Q39 55.5 41 55.5M62.5 53.5Q61 55.5 59 55.5M44 35Q50 33.6 56 35", 1.2),
  ].filter(Boolean).join("")}</svg>`;
  return el;
}

const any = (list) => list[Math.floor(Math.random() * list.length)];
export const anybody = () => ({
  sex: any(["F", "M"]), age: any([22, 35, 48, 66]),
  looks: { hair: any(Object.keys(FRONT)), hair_color: any(Object.keys(COLORS)), glasses: Math.random() < 0.35, beard: Math.random() < 0.4 },
});
