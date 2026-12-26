# 13 cloud and sky code provenance

Swash / Zicore © 2026 (MIT, full license at ../../../LICENSE); original local reference `references/swash` and the frozen prior production stage. The original clouds, atmosphere, star/solar/lunar disc, wave and room models have not been replaced.

New cloudShadow.wgsl integrates the existing Swash density and optical extinction, projecting its transmission into a small real world-space GPU map; cloudSample.wgsl reads the field using the existing renderer and no new filtering sampler. CloudShadow.ts is R188's lifecycle/readback glue. No new media, downloaded assets, atmosphere engine, cloud model, or third-party software introduced. Original license/credits remain.
