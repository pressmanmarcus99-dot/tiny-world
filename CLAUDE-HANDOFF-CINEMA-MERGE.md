# Checkpoint 59 — Cinema + Fishing/Aquarium merge

This archive is based on Claude's `checkpoint-59-fishing-aquarium` project. The project root is `f1-game/` so the existing `lifestart` helper can find `f1-game/package.json`.

## Cinema integration
- Added the Grand Cinema runtime source: `src/watch/cinema.ts`, `cinema3d.ts`, `cinemaSequences.ts`, and `cinemaFeatureSequences.ts`.
- Merged the cinema entry point and playback lifecycle into `src/watch/placeMode.ts` without replacing Claude's fishing/aquarium updates.
- Preserved Claude's aquarium furniture/catalog changes and fishing/aquarium files.
- Included the ten film screenplays, production bible, trailer voiceover scripts, and roadmap in `cinema-production/`.

## Film runtime
The complete films are browser-rendered 3D sequences, not standalone MP4 files. Each film's feature plan contains 12 scenes at 24 seconds per scene, for a target runtime of 288 seconds (4 minutes 48 seconds). The separate trailers run 32 seconds. The runtime renderer is `src/watch/cinema3d.ts`.

The earlier 90-second MP4 prototypes are intentionally not substituted for these 4:48 films.

## Important merge rule
Keep Claude's `src/watch/catalog.ts` and `package.json` as the base: they contain the aquarium and fishing checkpoint changes. Cinema was integrated into `placeMode.ts` as a targeted patch rather than replacing the whole file.
