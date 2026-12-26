# R188 Island 17U1: Room Foley recordings

These are local, non-musical recordings published under the [CC0 1.0 Universal public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/). No subscription, account, personal recording or musical work is needed for this feature.

| Local asset | Actual recording / author | Author's publication/license page | Public download used |
|---|---|---|---|
| drawer-open.ogg | Solid wood armoire bottom drawer opening 1 — FOSSarts (2024-06-09; Zoom H1essential) | https://freesound.org/people/FOSSarts/sounds/740188/ | https://cdn.freesound.org/previews/740/740188_14631530-hq.mp3 |
| drawer-close.ogg | Solid wood armoire closed shut 1 — FOSSarts (2024-06-09; Zoom H1essential) | https://freesound.org/people/FOSSarts/sounds/740189/ | https://cdn.freesound.org/previews/740/740189_14631530-hq.mp3 |
| chair-out.ogg, chair-in.ogg | Office Chair - Rolling (Various).wav — MWsfx (2021-05-31; Zoom H4N pro; actual office chair with casters rolling on laminate floor) | https://freesound.org/people/MWsfx/sounds/573720/ | https://cdn.freesound.org/previews/573/573720_12956274-hq.mp3 |
| key1.ogg–key4.ogg | IBM M2 sound.ogg — Anonimski (2014-05-17; own recording of a mechanical IBM M2 keyboard) | https://commons.wikimedia.org/wiki/File:IBM_M2_sound.ogg | https://upload.wikimedia.org/wikipedia/commons/1/16/IBM_M2_sound.ogg |

License verified 2026-12-26 (China local date). Freesound author pages explicitly display CC0; the HQ URLs are ordinary public page-player previews, not the login-restricted original-file download endpoint. Wikimedia author release is CC0; downloaded original SHA-1 3c64c15dd174840d8e4e8b2d5f02a35c6680ec63 matched the published checksum. All source bytes are in this development run's isolated work/17U1_RoomLife/foley-source directory (not needed/shipped in runtime). The unused public-domain Hugh wooden desk drawer comparison recording was not put in the runtime.

Conversion: selected audible slices from the recordings (seconds: drawer open 1.02+1.27, speed 1.9×; close 1.60+1.31, speed 2×; chair out 2.00+1.61, speed 2×; chair in 9.49+1.39, speed 1.75×, chair clips gain +12dB before peak limiting; keys 0.095+0.175, 1.19+0.12, 2.48+0.125, 2.945+0.12). Downmixed to mono 48kHz, high-pass at 80Hz, short edge fades to prevent clicks, drawer/chair transparent peak limiter, compressed with Ogg Vorbis. Separate one-shot key variants are not a long fake typing loop. Runtime applies actual spatial position, existing portal and water filtering, and existing master volume/mute. No generated replacement or musical content.

Public source SHA256:
- FOSSarts open: 94F2A7CE9BA9CE4616CDCA34DDA7AC46F48CA1FD64423059D98709318990698A
- FOSSarts close: 062656C00F0A6F4E5043463091E70ED951808CD3A31DA5C42884AE0098DBD0B5
- MWsfx chair: 2BE051FF469A6C893E9E63870FFC82441BD93D459482964F73FEF551887A438E
- Anonimski keys: E620684E9B03B62319FB48DA6149392CFD4042615E17A891554F8A9F6AC8515E

Superseded CC0 chair-on-wood drag recording (harrietniamh, Freesound 219677) retained only in work/foley-source, not deployed; matched rolling-caster source selected for the actual chair model.
