import { test } from "node:test";
import assert from "node:assert/strict";
import { readRepoFile } from "./helpers.mjs";

test("the browser loads the same PDF.js version the fixtures are generated with", () => {
  const pinned = JSON.parse(readRepoFile("package.json")).devDependencies["pdfjs-dist"];
  const cdnVersion = readRepoFile("script.js").match(/pdfjs-dist@([\d.]+)/)[1];
  assert.equal(cdnVersion, pinned);
});
