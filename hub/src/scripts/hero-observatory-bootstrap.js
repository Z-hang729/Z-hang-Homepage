import { createHeroObservatoryEngine, describeProbeRegion } from './hero-observatory-engine.js';

globalThis.__zhHeroObservatory = {
  create: createHeroObservatoryEngine,
  describe: describeProbeRegion,
};
