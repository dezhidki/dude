// What a reply or forward appends after the message: the quote box as it is now, or nothing when it is empty.
export const quoteTail = (quote?: string) => (quote?.trim() ? `\n\n${quote}` : '');
