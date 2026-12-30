/** Whether two questions are the same to a reader: capitals, spaces and the sign at the end do not make another one. */
const plain = (words: string): string => words.toLowerCase().replace(/\s+/g, " ").trim().replace(/[\s.?!]+$/, "");
export const sameWords = (a: string, b: string): boolean => plain(a) === plain(b);
