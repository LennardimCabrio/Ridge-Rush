/**
 * Ridge Rush — Central Configuration & Balance Tuning
 *
 * All key physics, fuel, reward, biome, and visual parameters live here
 * so gameplay can be fine-tuned quickly without touching simulation logic.
 */

export const CONFIG = {
  // Fixed-timestep simulation (consistent feel on 60 Hz, 90 Hz, and 120 Hz screens)
  fixedDt: 1 / 60,
  maxFrameDt: 0.05,

  // Default selections (structured for future vehicle & biome expansion)
  defaultVehicle: 'trailJeep',
  defaultBiome: 'alpine',

  physics: {
    gravity: -14.5,
    velocityIterations: 8,
    positionIterations: 3,

    // Crash ("Genickbruch") tuning
    neckGraceTime: 0.22,
    neckInvertedCosThreshold: 0.2, // cos(angle) < 0.2 => tilted past ~78 deg

    // Out-of-fuel coasting timeout
    outOfFuelStopSpeed: 0.45,
    outOfFuelStopGrace: 2.0,

    // Camera impact feedback
    landingShakeImpulse: 9.5,
    maxShake: 0.45,
  },

  vehicles: {
    trailJeep: {
      id: 'trailJeep',
      name: 'Trail-Jeep',

      // Start position in physics world meters (Y up; wheels settle cleanly onto y=0)
      startX: 2.5,
      startY: 0.96,

      // Chassis body & low-center-of-gravity ballast
      halfWidth: 1.28,
      halfHeight: 0.30,
      ballastHalfWidth: 0.98,
      ballastHalfHeight: 0.16,
      ballastOffsetY: -0.30,
      chassisDensity: 2.2,
      ballastDensity: 3.6,
      chassisFriction: 0.55,
      chassisRestitution: 0.04,
      angularDamping: 0.55,

      // Wheels & tires
      wheelRadius: 0.46,
      rearWheelX: -0.92,
      frontWheelX: 0.96,
      wheelOffsetY: -0.44,
      wheelDensity: 1.25,
      wheelFriction: 2.2,
      wheelRestitution: 0.05,
      wheelAngularDamping: 0.08,

      // Suspension (WheelJoint) — key tuning knobs!
      suspensionFrequencyHz: 5.0,  // Higher = stiffer springs
      suspensionDampingRatio: 0.72, // Higher = less bouncy (0.4..1.0)

      // Engine / Drive — key tuning knobs!
      maxForwardSpeed: 38,   // rad/s target wheel angular velocity (~63 km/h)
      maxReverseSpeed: 15,   // rad/s target reverse angular velocity
      rearTorque: 32,        // Rear wheel motor torque
      frontTorque: 22,       // Front wheel motor torque (AWD trail feel)
      brakeTorque: 42,       // Braking / reverse torque
      coastDragTorque: 1.4,  // Slight rolling resistance when coasting

      // Air control (in-air flip responsiveness) — key tuning knobs!
      airTorque: 11.5,          // Torque applied when fully airborne
      singleWheelPitchTorque: 0, // Optional extra pitch assist on 1 wheel
      maxAirAngularVel: 4.8,    // Clamp rad/s to prevent wild spinning

      // Driver head sensor (wobbles on a limited RevoluteJoint)
      neckX: -0.22,
      neckY: 0.50,
      headOffsetY: 0.36,
      headRadius: 0.28,
      headDensity: 0.20,
      neckLimitRad: 0.48,
      neckSpring: 10.0,
      neckDamping: 2.0,
    },
  },

  terrain: {
    chunkWidth: 40,
    segmentStep: 1.25,
    friction: 1.0,
    flatStartMeters: 20,
    rampEndMeters: 44,
    leftWallStart: -6,
    chunksBehind: 2,
    chunksAhead: 3,
    signIntervalMeters: 100,
  },

  fuel: {
    maxFuel: 100,
    baseDrainPerSec: 2.75,      // Passive engine drain
    throttleDrainPerSec: 3.1,   // Extra drain when pressing Gas or Brake
    distanceDrainScale: 0.00045, // Gentle scaling per meter driven
    lowThreshold: 25,           // Below this: red pulsing warning
    firstCanisterX: 88,
    baseSpacingMin: 86,
    baseSpacingMax: 102,
    spacingGrowthPerKm: 14,
    maxSpacing: 118,
    pickupRadius: 1.35,
  },

  rewards: {
    coinValues: [5, 25, 100],
    coinPickupRadius: 0.95,
    flipBonus: 100,
    flipAngleThreshold: Math.PI * 1.92, // Slightly forgiving 360° flip
    minAirTimeBonusSec: 1.2,
    airTimeBonusPerSec: 20,
  },

  render: {
    maxDpr: 2,
    targetWorldSpanX: 25, // Baseline visible horizontal meters
    minZoomFactor: 0.72,
    maxZoomFactor: 1.05,
    maxParticles: 120,
  },

  biomes: {
    alpine: {
      id: 'alpine',
      name: 'Alpen-Wiesen',
      outline: '#1b222c',

      // Sky & sun
      skyTop: '#4ba7ef',
      skyMid: '#92d4fc',
      skyBottom: '#dbf2ff',
      sunHalo: 'rgba(255, 241, 179, 0.42)',
      sunOuter: '#ffde66',
      sunInner: '#ffce44',

      // Clouds
      cloudTop: '#ffffff',
      cloudShadow: '#dcebf7',

      // Parallax layers (far -> mid -> near)
      farPeak: '#7492b0',
      farPeakShadow: '#5a7694',
      snowCap: '#f5f9ff',
      snowCapShadow: '#d4e2f2',

      midHill: '#4e9f63',
      midHillHighlight: '#67b778',
      midTree: '#2f6d43',

      nearHill: '#66b952',
      nearHillHighlight: '#83d068',
      nearTree: '#397f42',
      nearTreeLight: '#4fa154',
      trunk: '#6e472b',
      barnWall: '#d9534f',
      barnRoof: '#4a5568',

      // Foreground terrain
      grassTop: '#56be44',
      grassHighlight: '#8be063',
      grassShadow: '#37872c',
      soilMain: '#8a5832',
      soilDeep: '#643d20',
      pebbleLight: '#ad7c54',
      pebbleDark: '#744b2c',

      // Props
      signWood: '#c88d55',
      signWoodDark: '#9e6a3a',
      signText: '#1b222c',
      gateBanner: '#e63946',
      gateStripe: '#ffd166',

      // Coins
      coin5: { fill: '#f4b41a', inner: '#ffd863', rim: '#c4830c', text: '#5c3c00' },
      coin25: { fill: '#d6e0ea', inner: '#f3f7fb', rim: '#8b9eb2', text: '#24313f' },
      coin100: { fill: '#ff7b3b', inner: '#ffbf69', rim: '#c84b18', text: '#4a1b04' },

      // Fuel canister
      fuelRed: '#e63946',
      fuelHighlight: '#ff7580',
      fuelCap: '#ffd166',
      fuelCross: '#fff7e6',

      // Trail-Jeep colors
      jeepBody: '#e63946',
      jeepHighlight: '#fb6e78',
      jeepStripe: '#ffd166',
      jeepRollbar: '#3e4a59',
      jeepGlass: '#a3e2ff',
      jeepTire: '#2a323d',
      jeepTireLight: '#44505e',
      jeepRim: '#dfe8f0',
      jeepHub: '#e63946',
      driverSuit: '#2f72cc',
      driverHelmet: '#ffffff',
      driverVisor: '#233142',
      driverScarf: '#ffd166',
    },
  },

  messages: {
    neck: [
      'Landung: 2/10',
      'Physik: 1, Nacken: 0',
      'Helm hat sein Bestes gegeben',
      'Stylische Rolle, schlechtes Ende',
      'Das war kein Backflip, das war Kunst',
    ],
    fuel: [
      'Tank leer, Ego auch',
      'Schieben ist kein Feature',
      'Nächste Tanke: knapp vorbei',
      'Schwerkraft übernimmt ab hier',
      'Luft im Tank zählt leider nicht',
    ],
  },
};

export function getActiveVehicle(vehicleId = CONFIG.defaultVehicle) {
  return CONFIG.vehicles[vehicleId] || CONFIG.vehicles.trailJeep;
}

export function getActiveBiome(biomeId = CONFIG.defaultBiome) {
  return CONFIG.biomes[biomeId] || CONFIG.biomes.alpine;
}
