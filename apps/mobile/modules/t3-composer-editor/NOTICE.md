# Origin

This module is the composer editor of T3 Code, copied from
https://github.com/pingdotgg/t3code at commit 70d6d9af3bcbc6d5f3a808357a35c8ff33ef6083
(`apps/mobile/modules/t3-composer-editor`), without its tests.

`src/composerEditorRevision.ts` is `apps/mobile/src/native/composerEditorRevision.ts` of the same commit.

T3 Code is licensed under the MIT License, see `LICENSE-T3`.

## Changes for clots

Each change has a comment that starts with `clots:`.

- The chip has a fill with round corners, the padding and the picture size of the chips of the clots clients.
- The chip has the font of the text at the medium weight.
- `android/build.gradle` has no test setup.
- A field with the height of one line shows one whole line, never parts of two lines (Android).
- A field with room for more lines shows a long placeholder on more lines.
