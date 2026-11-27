# Agent instructions

- The requirements are in `docs/SPEC.md`. Every item has an ID (E01–E40,
  M01–M30, T00–T73, R01–R30); name the IDs your change covers in the PR.
- Before handing off, run `npm run build` and `npm test`. Both must pass.
- No downloaded assets: geometry is procedural, textures are generated at
  runtime, and sound is synthesized with WebAudio.
- No TODO markers, placeholder objects or dead code paths for unbuilt
  features (R30).
