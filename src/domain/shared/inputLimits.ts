export const MAX_NOTE_LENGTH = 500;
export const MAX_NAME_LENGTH = 100;

export function isValidFreeText(value: unknown, maxLength = MAX_NOTE_LENGTH): value is string {
  return typeof value === "string" && value.length <= maxLength;
}
