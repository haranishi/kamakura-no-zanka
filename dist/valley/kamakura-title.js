// A map may name itself. Absent, every walking-mode text stays the town name it has today.
// One code point counts as one character, so a Japanese name of 20 letters fits. The name goes on one line of the screen and
// into a spoken label: no line break, tab, other control character or direction mark, and no space at either end.
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const usable = title => typeof title === 'string' && [...title].length >= 1 && [...title].length <= 20
  && title === title.trim() && !UNPRINTABLE.test(title);
export function validateTitle(title) {
  if (title === undefined) return;
  if (!usable(title)) throw new Error('題名の指定が不正です');
}
// A bad value falls back rather than inventing a label.
export function walkingPlaceName(meta) {
  return usable(meta?.title) ? meta.title : '鎌倉';
}
