# Web Studio sample library

The web app ships 1,500 mono 16-bit PCM WAV files at 32 kHz. The [catalog](../../docs/app/samples/index.json) is the credit and provenance record. Each id maps to a WAV of the same name. The native iOS bundle remains separate.

## Sources and edits

Each record links to the source under url and identifies the contributor, original filename or title, and [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/). Open ••• in the sample browser to inspect credits. Keep these records with the assets. CC0 does not establish consent for endorsements or clear third-party material in a recording.

The collection retains 76 existing cuts. New recordings come from individual Freesound uploads and instrument samples in VCSL, VSCO 2 CE, Virtuosity Drums, Karoryfer Black & Blue and Meta Open Sound. GitHub links pin the revision. For new assets sourceHash identifies the Git blob or the downloaded Freesound preview. Freesound previews were lossy before conversion. sha256 always covers the distributed WAV.

Edits include mono conversion, resampling, trimming, splitting, fades and gain adjustment. One recording can yield several cuts. Distinct files do not imply distinct performers or performances. No generative model was used to make sounds. Provenance relies on contributor disclosures. Pitch estimates, mood and similarity are browsing aids. A root of zero indicates unknown or unpitched material.

## Maintenance

Keep published ids stable because sessions and the offline cache reference them. Use a new id for replacement audio. Check the source, recording rights and redistribution terms before adding any sample. Exclude generated material, song excerpts and packs restricted to use in finished productions.

The voices flag groups 309 voice clips and 91 beatbox hits. The travel flag independently selects 400 sounds across 27 packs. Users can download the 400-sound collection or individual packs. An offline HTML export can embed the same selections. Multiple packs may reference the same offline files.

Run `node --test web/studio/library.test.mjs` to check the catalog, WAVs, transformations and ZIP exchange. Rebuild the portable page with `python3 scripts/build_offline.py` after changing web modules or assets. Bump the service worker shell version when deploying new files.
