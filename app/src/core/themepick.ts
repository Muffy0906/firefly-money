/* ================= The theme list: key, name and swatch. The switcher that shows it is core/themeedit.ts ================= */
export const THEMES = [
  ['auto', 'Calm (follows your system)', 'linear-gradient(135deg,#f6f5f1 50%,#1d1e1b 50%)'],
  ['light', 'Calm light', '#f6f5f1'], ['dark', 'Calm dark', '#1d1e1b'],
  ['soft-auto', 'Soft (follows your system)', 'linear-gradient(135deg,#e7ecf3 50%,#272f3b 50%)'],
  ['soft', 'Soft light', 'linear-gradient(135deg,#e7ecf3 0 55%,#364f6a 55%)'], ['soft-dark', 'Soft dark', 'linear-gradient(135deg,#272f3b 0 55%,#7db0ff 55%)'],
  ['neumorph', 'Neumorphic coral', 'linear-gradient(135deg,#1c1f27 45%,#f4694a 45%,#f89c7c)'],
  ['carbon', 'Carbon neon', 'linear-gradient(135deg,#1f1f23 45%,#39ff9f 45%,#19e3ff)'],
  ['midnight', 'Midnight', 'linear-gradient(135deg,#7c5cff,#38bdf8)'], ['neon', 'Neon', 'linear-gradient(135deg,#ff2e97,#00e0ff)'],
  ['glass', 'Liquid glass neon', 'radial-gradient(circle at 30% 30%,#ffffffcc 0 12%,transparent 13%),linear-gradient(135deg,#37f5ff,#b86bff 50%,#ff4fd8)'],
  ['frosted', 'Frosted glass', 'radial-gradient(circle at 30% 30%,#ffffffd9 0 14%,transparent 15%),linear-gradient(135deg,#efe4d6,#b98a64 55%,#e2552c)'],
  ['spatial', 'Spatial glass', 'radial-gradient(circle at 30% 30%,#ffffff99 0 12%,transparent 13%),linear-gradient(135deg,#5a6678,#343c48 60%,#9ac6ff)'],
  ['matte', 'Matte glass', 'radial-gradient(circle at 30% 30%,#ffffff40 0 12%,transparent 13%),linear-gradient(135deg,#3a3f47 0 45%,#14151a 45% 72%,#ff5f00 72%)'],
  ['polar', 'Polar glass', 'radial-gradient(circle at 30% 30%,#ffffffcc 0 12%,transparent 13%),linear-gradient(135deg,#f5f8fb 0 45%,#b3d3e8 45% 72%,#e4002b 72%)'],
  ['interstellar', 'Interstellar', 'radial-gradient(circle at 68% 34%,#0a0805 0 9%,#c98a3c 10% 13%,transparent 14%),linear-gradient(160deg,#04060a,#1a2b40 62%,#5a3a22)'],
  ['ocean', 'Ocean', 'linear-gradient(135deg,#14b8a6,#3b9eff)'], ['sunrise', 'Sunrise', 'linear-gradient(135deg,#e8452c,#f59e0b)'],
  ['forest', 'Forest', 'linear-gradient(135deg,#15211b 45%,#6fcf97 45%,#f2c94c)'], ['nord', 'Nord', 'linear-gradient(135deg,#2e3440 45%,#88c0d0 45%,#b48ead)'],
  ['rose', 'Rosé', 'linear-gradient(135deg,#d6456e,#9b6bdf)'],
  // Pastels: the page colour, the soft accent and the deeper tone that carries text and buttons
  ['sakura', 'Sakura Milk', 'linear-gradient(135deg,#fff5f7 0 38%,#e8a0b4 38% 68%,#a04b67 68%)'],
  ['mint', 'Mint Cream', 'linear-gradient(135deg,#f2fbf6 0 38%,#8fd3b0 38% 68%,#2f7a57 68%)'],
  ['lavender', 'Lavender Haze', 'linear-gradient(135deg,#f6f3fd 0 38%,#b7a6e8 38% 68%,#6a55b5 68%)'],
  ['peach', 'Peach Fizz', 'linear-gradient(135deg,#fff6ef 0 38%,#f4b393 38% 68%,#a44e27 68%)'],
  ['sky', 'Sky Powder', 'linear-gradient(135deg,#f1f7fd 0 38%,#9cc6ee 38% 68%,#2f6da6 68%)'],
  ['butter', 'Butter & Sage', 'linear-gradient(135deg,#fbfaee 0 38%,#a9c7a0 38% 68%,#4e7044 68%)'],
];
// The groups the switcher shows them in
export const GROUPS: [string, string[]][] = [
  ['Calm', ['auto', 'light', 'dark']], ['Soft', ['soft-auto', 'soft', 'soft-dark']],
  ['Pastel', ['sakura', 'mint', 'lavender', 'peach', 'sky', 'butter', 'sunrise', 'rose']],
  ['Bold', ['neumorph', 'carbon', 'midnight', 'neon', 'ocean', 'forest', 'nord']],
  ['Glass', ['glass', 'frosted', 'spatial', 'matte', 'polar', 'interstellar']],
];
export const themeLabel = (k: string) => (THEMES.find(t => t[0] === k) || [k, k])[1];
export const themeSwatch = (k: string) => (THEMES.find(t => t[0] === k) || [k, k, ''])[2];
