// Where a note that was kept from an answer says it came from: the conversation's own address in the app.
const PLACE = /^\/chat\/[A-Za-z0-9-]{1,64}$/;

export const answerPlace = (chatId: string): string => `/chat/${chatId}`;
/** The name of its source: who wrote it comes first, then the conversation it stands in. */
export const answerTitle = (writer: string, chat: string): string => `${writer}, in “${chat}”`;
/** Who wrote it, out of that name alone. Null when it is the name of something else. */
export const answerWriter = (title: string): string | null => (title.includes(", in “") ? title.split(", in “")[0]! : null);
/** Where a note that was kept from a recording says it came from. */
export const isRecordingPlace = (locator: string | null): boolean => locator !== null && /^\/recordings\/[A-Za-z0-9_-]{22}$/.test(locator);
export const isAnswerPlace = (locator: string | null): boolean => locator !== null && PLACE.test(locator);
