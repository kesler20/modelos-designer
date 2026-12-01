import Zod from "zod";

export function generateRandomId(length: number): string {
  let result = "";
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const charactersLength = characters.length;
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

export function adjustArraySize(arr: any[], size: number): any[] {
  if (arr.length > size) {
    return arr.slice(0, size);
  } else if (arr.length < size) {
    return [...arr, ...new Array(size - arr.length).fill(null)];
  } else {
    return arr;
  }
}


export const safeParseIO = <Input, Output>(
  schema: Zod.ZodType<Output, any, Input>,
  stringifiedObject: string
): Output => {
  // Parse raw JSON into the schema's input type
  const parsedInput = JSON.parse(stringifiedObject) as Input;
  try {
    // Return fully validated & transformed output (defaults applied)
    return schema.parse(parsedInput);
  } catch (e) {
    console.error(e);
    // Fallback: return the unvalidated input coerced to Output (maintains old behavior)
    return parsedInput as unknown as Output;
  }
};

export const safeParse = <T>(
  ObjectSchema: Zod.Schema<T>,
  stringifiedObject: string
): T => {
  const parsedObject: T = JSON.parse(stringifiedObject);
  try {
    return ObjectSchema.parse(parsedObject);
  } catch (e) {
    console.error(e);
    return parsedObject;
  }
};

export const defaultAbbreviationLimit = 39;

export const abbreviateName = (
  name: string,
  abbreviationLimit: number = defaultAbbreviationLimit
) => {
  return name.length > abbreviationLimit
    ? `${name.substring(0, abbreviationLimit)}...`
    : name;
};
