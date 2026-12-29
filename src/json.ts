/** Parse syntax first, then visit every object key before duplicate names can be lost. */
export function parseInput(text: string) {
  const data = JSON.parse(text);
  const scopes: Set<string>[] = [];
  for (const [token, literal] of text.matchAll(
    /[{}]|("(?:[^"\\]|\\.)*")\s*:?/g,
  )) {
    if (token === "{") scopes.push(new Set());
    else if (token === "}") scopes.pop();
    else if (token.endsWith(":")) {
      const key: string = JSON.parse(literal);
      const scope = scopes.at(-1)!;
      if (scope.has(key)) throw Error("Duplicate JSON key: " + key);
      scope.add(key);
    }
  }
  return data;
}
