import { expect, test } from "bun:test";

import { CHIP_MARK, knownNames, prepareReferences } from "./references.ts";

const known = knownNames(["review"], ["Designer"]);

test("a bot reply gets chips and keeps its markdown line breaks", () => {
  const { markdown, chips } = prepareReferences("Ask @Designer\nabout `@Designer`.", known, false);

  expect(markdown).toBe(`Ask \`${CHIP_MARK}0\`\nabout \`@Designer\`.`);
  expect(chips).toEqual([{ kind: "bot", name: "Designer" }]);
});

test("a typed message keeps each line break", () => {
  const { markdown } = prepareReferences("Run /review\nnow", known, true);

  expect(markdown).toBe(`Run \`${CHIP_MARK}0\`  \nnow`);
});
