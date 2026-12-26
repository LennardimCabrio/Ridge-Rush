/**
 * Ridge Rush — Planck.js Physics World & Trail-Jeep Vehicle Rig
 *
 * Sign conventions (verified against Planck.js 1.6.0, right-handed Y-up):
 *   - Moving RIGHT (+X): NEGATIVE wheel motorSpeed (clockwise spin).
 *   - Braking / Reversing (-X): POSITIVE wheel motorSpeed (counter-clockwise).
 *   - Air Backflip (Gas): POSITIVE chassis torque (counter-clockwise, nose up).
 *   - Air Frontflip (Brake): NEGATIVE chassis torque (clockwise, nose down).
 */

import { CONFIG, getActiveVehicle } from './config.js';

function normalizeAngleDiff(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class PhysicsWorld {
  constructor(vehicleId = CONFIG.defaultVehicle) {
    if (!window.planck) {
      throw new Error(
        'Planck.js (window.planck) fehlt. Bitte stelle sicher, dass ./lib/planck.min.js korrekt geladen wurde.'
      );
    }
    this.pl = window.planck;
    this.vehicle = getActiveVehicle(vehicleId);
    this.world = this.pl.World({
      gravity: this.pl.Vec2(0, CONFIG.physics.gravity),
    });

    // Ground & head contact tracking (reference counts survive multi-segment chains)
    this.rearGroundedCount = 0;
    this.frontGroundedCount = 0;
    this.chassisTerrainCount = 0;
    this.headTerrainCount = 0;
    this.pendingLandingImpulse = 0;

    // Gameplay telemetry
    this.airTime = 0;
    this.wasAirborne = false;
    this.airRotationAccum = 0;
    this.prevAngle = 0;
    this.flips = 0;
    this.neckDangerTimer = 0;
    this.crashed = false;
    this.engineRpm = 0;
    this.lastThrottle = false;

    this._bindContacts();
    this._createVehicle();
  }

  _bindContacts() {
    const classify = (contact) => {
      const a = contact.getFixtureA().getUserData();
      const b = contact.getFixtureB().getUserData();
      if (!a || !b) return null;
      if (a.kind === 'terrain') return b;
      if (b.kind === 'terrain') return a;
      return null;
    };

    this.world.on('begin-contact', (contact) => {
      const other = classify(contact);
      if (!other) return;
      if (other.kind === 'wheel') {
        if (other.wheel === 'rear') this.rearGroundedCount += 1;
        if (other.wheel === 'front') this.frontGroundedCount += 1;
      } else if (other.kind === 'chassis') {
        this.chassisTerrainCount += 1;
      } else if (other.kind === 'driverHead') {
        this.headTerrainCount += 1;
      }
    });

    this.world.on('end-contact', (contact) => {
      const other = classify(contact);
      if (!other) return;
      if (other.kind === 'wheel') {
        if (other.wheel === 'rear') this.rearGroundedCount = Math.max(0, this.rearGroundedCount - 1);
        if (other.wheel === 'front') this.frontGroundedCount = Math.max(0, this.frontGroundedCount - 1);
      } else if (other.kind === 'chassis') {
        this.chassisTerrainCount = Math.max(0, this.chassisTerrainCount - 1);
      } else if (other.kind === 'driverHead') {
        this.headTerrainCount = Math.max(0, this.headTerrainCount - 1);
      }
    });

    this.world.on('post-solve', (contact, impulse) => {
      const other = classify(contact);
      if (!other || !impulse || !impulse.normalImpulses) return;
      if (other.kind === 'wheel' || other.kind === 'chassis') {
        const val = impulse.normalImpulses[0] || 0;
        if (val > this.pendingLandingImpulse) {
          this.pendingLandingImpulse = val;
        }
      }
    });
  }

  _createVehicle() {
    const pl = this.pl;
    const v = this.vehicle;
    const sx = v.startX;
    const sy = v.startY;

    // 1. Main Chassis Body (low center of gravity via heavy ballast box)
    this.chassis = this.world.createDynamicBody({
      position: pl.Vec2(sx, sy),
      angularDamping: v.angularDamping,
      linearDamping: 0.04,
      bullet: true,
    });

    this.chassis.createFixture(pl.Box(v.halfWidth, v.halfHeight), {
      density: v.chassisDensity,
      friction: v.chassisFriction,
      restitution: v.chassisRestitution,
      filterGroupIndex: -1,
      userData: { kind: 'chassis' },
    });

    this.chassis.createFixture(
      pl.Box(v.ballastHalfWidth, v.ballastHalfHeight, pl.Vec2(0, v.ballastOffsetY), 0),
      {
        density: v.ballastDensity,
        friction: v.chassisFriction,
        restitution: 0.02,
        filterGroupIndex: -1,
        userData: { kind: 'chassis' },
      }
    );

    // Subtle upper hood / front-rear fender bevel (keeps profile sleek)
    this.chassis.createFixture(
      pl.Polygon([
        pl.Vec2(0.32, v.halfHeight),
        pl.Vec2(v.halfWidth - 0.14, v.halfHeight),
        pl.Vec2(v.halfWidth - 0.25, v.halfHeight + 0.16),
        pl.Vec2(0.36, v.halfHeight + 0.18),
      ]),
      {
        density: 0.25,
        friction: 0.45,
        filterGroupIndex: -1,
        userData: { kind: 'chassis' },
      }
    );

    // 2. Wheels
    const createWheel = (offsetX, wheelName) => {
      const wheel = this.world.createDynamicBody({
        position: pl.Vec2(sx + offsetX, sy + v.wheelOffsetY),
        angularDamping: v.wheelAngularDamping,
      });
      wheel.createFixture(pl.Circle(v.wheelRadius), {
        density: v.wheelDensity,
        friction: v.wheelFriction,
        restitution: v.wheelRestitution,
        filterGroupIndex: -1,
        userData: { kind: 'wheel', wheel: wheelName },
      });
      return wheel;
    };

    this.rearWheel = createWheel(v.rearWheelX, 'rear');
    this.frontWheel = createWheel(v.frontWheelX, 'front');

    // 3. WheelJoint Suspension (axis pointing straight up relative to chassis)
    this.rearJoint = this.world.createJoint(
      pl.WheelJoint(
        {
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: v.coastDragTorque,
          frequencyHz: v.suspensionFrequencyHz,
          dampingRatio: v.suspensionDampingRatio,
        },
        this.chassis,
        this.rearWheel,
        this.rearWheel.getPosition(),
        pl.Vec2(0, 1)
      )
    );

    this.frontJoint = this.world.createJoint(
      pl.WheelJoint(
        {
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: v.coastDragTorque,
          frequencyHz: v.suspensionFrequencyHz,
          dampingRatio: v.suspensionDampingRatio,
        },
        this.chassis,
        this.frontWheel,
        this.frontWheel.getPosition(),
        pl.Vec2(0, 1)
      )
    );

    // 4. Wobbling Driver Head (sensor circle connected by spring-damped RevoluteJoint)
    const neckAnchor = pl.Vec2(sx + v.neckX, sy + v.neckY);
    this.driverHead = this.world.createDynamicBody({
      position: pl.Vec2(neckAnchor.x, neckAnchor.y + v.headOffsetY),
      angularDamping: 1.5,
      linearDamping: 0.2,
    });
    this.driverHead.createFixture(pl.Circle(v.headRadius), {
      density: v.headDensity,
      isSensor: true,
      filterGroupIndex: -1,
      userData: { kind: 'driverHead' },
    });

    this.neckJoint = this.world.createJoint(
      pl.RevoluteJoint(
        {
          enableLimit: true,
          lowerAngle: -v.neckLimitRad,
          upperAngle: v.neckLimitRad,
          enableMotor: false,
        },
        this.chassis,
        this.driverHead,
        neckAnchor
      )
    );

    this.prevAngle = this.chassis.getAngle();
  }

  /**
   * Advances simulation by a fixed timestep (1/60 s).
   * Returns an array of discrete gameplay events emitted this tick.
   */
  step(dt, controls = { gas: false, brake: false }, { outOfFuel = false, active = true } = {}) {
    const events = [];
    const v = this.vehicle;
    const pCfg = CONFIG.physics;
    const rCfg = CONFIG.rewards;

    const gas = Boolean(controls.gas && active && !outOfFuel && !this.crashed);
    const brake = Boolean(controls.brake && active && !outOfFuel && !this.crashed);
    this.lastThrottle = gas || brake;

    const vel = this.chassis.getLinearVelocity();
    const rearGrounded = this.rearGroundedCount > 0;
    const frontGrounded = this.frontGroundedCount > 0;
    const wheelsGrounded = (rearGrounded ? 1 : 0) + (frontGrounded ? 1 : 0);
    const airborne = wheelsGrounded === 0 && this.chassisTerrainCount === 0;

    // 1. Wheel Motor Drive (Box2D negative speed = clockwise = forward +X)
    if (gas && !brake) {
      this.rearJoint.setMotorSpeed(-v.maxForwardSpeed);
      this.rearJoint.setMaxMotorTorque(v.rearTorque);
      this.frontJoint.setMotorSpeed(-v.maxForwardSpeed);
      this.frontJoint.setMaxMotorTorque(v.frontTorque);
    } else if (brake && !gas) {
      if (vel.x > 0.8) {
        // Crisp braking when still rolling forward
        this.rearJoint.setMotorSpeed(0);
        this.rearJoint.setMaxMotorTorque(v.brakeTorque);
        this.frontJoint.setMotorSpeed(0);
        this.frontJoint.setMaxMotorTorque(v.brakeTorque * 0.85);
      } else {
        // Smooth reverse gear
        this.rearJoint.setMotorSpeed(v.maxReverseSpeed);
        this.rearJoint.setMaxMotorTorque(v.rearTorque * 0.85);
        this.frontJoint.setMotorSpeed(v.maxReverseSpeed);
        this.frontJoint.setMaxMotorTorque(v.frontTorque * 0.8);
      }
    } else {
      // Coasting (free roll when out of fuel or idle)
      const drag = outOfFuel ? 0.15 : v.coastDragTorque;
      this.rearJoint.setMotorSpeed(0);
      this.rearJoint.setMaxMotorTorque(drag);
      this.frontJoint.setMotorSpeed(0);
      this.frontJoint.setMaxMotorTorque(drag);
    }

    // 2. Air Pitch & Flip Control
    if (airborne) {
      if (gas && !brake) {
        this.chassis.applyTorque(v.airTorque, true);
      } else if (brake && !gas) {
        this.chassis.applyTorque(-v.airTorque, true);
      }
      // Clamp extreme angular velocity in air
      const angVel = this.chassis.getAngularVelocity();
      if (angVel > v.maxAirAngularVel) {
        this.chassis.setAngularVelocity(v.maxAirAngularVel);
      } else if (angVel < -v.maxAirAngularVel) {
        this.chassis.setAngularVelocity(-v.maxAirAngularVel);
      }
    } else if (wheelsGrounded === 1 && active && !outOfFuel && !this.crashed) {
      // Subtle pitch assist on a single wheel for responsive wheelies/saves
      if (gas && !brake) {
        this.chassis.applyTorque(v.singleWheelPitchTorque, true);
      } else if (brake && !gas) {
        this.chassis.applyTorque(-v.singleWheelPitchTorque, true);
      }
    }

    // 3. Wobbling driver head spring-damper torque
    const jointAngle = this.neckJoint.getJointAngle();
    const jointSpeed = this.neckJoint.getJointSpeed();
    const neckTorque = -jointAngle * v.neckSpring - jointSpeed * v.neckDamping;
    this.driverHead.applyTorque(neckTorque, true);

    // Clear landing impulse peak before step
    this.pendingLandingImpulse = 0;

    // 4. Step Box2D/Planck world
    this.world.step(dt, pCfg.velocityIterations, pCfg.positionIterations);

    // 5. Post-step RPM smoothing
    const wheelSpeed = Math.max(
      Math.abs(this.rearWheel.getAngularVelocity()),
      Math.abs(this.frontWheel.getAngularVelocity())
    );
    const targetRpm = outOfFuel
      ? 0
      : Math.min(1, wheelSpeed / v.maxForwardSpeed * 0.85 + (this.lastThrottle ? 0.24 : 0.08));
    this.engineRpm += (targetRpm - this.engineRpm) * Math.min(1, dt * 10);

    // 6. Air Time & 360° Flip Detection
    const currAngle = this.chassis.getAngle();
    const deltaAngle = normalizeAngleDiff(currAngle - this.prevAngle);
    this.prevAngle = currAngle;

    const nowAirborne =
      this.rearGroundedCount === 0 &&
      this.frontGroundedCount === 0 &&
      this.chassisTerrainCount === 0;

    if (nowAirborne) {
      this.airTime += dt;
      this.airRotationAccum += deltaAngle;

      if (this.airRotationAccum >= rCfg.flipAngleThreshold) {
        this.airRotationAccum -= Math.PI * 2;
        this.flips += 1;
        if (active && !this.crashed) {
          events.push({ type: 'flip', direction: 'back', bonus: rCfg.flipBonus });
        }
      } else if (this.airRotationAccum <= -rCfg.flipAngleThreshold) {
        this.airRotationAccum += Math.PI * 2;
        this.flips += 1;
        if (active && !this.crashed) {
          events.push({ type: 'flip', direction: 'front', bonus: rCfg.flipBonus });
        }
      }
      this.wasAirborne = true;
    } else {
      if (this.wasAirborne) {
        const landedAirTime = this.airTime;
        const impact = this.pendingLandingImpulse;
        if (active && !this.crashed && (landedAirTime > 0.24 || impact > pCfg.landingShakeImpulse * 0.6)) {
          events.push({
            type: 'landing',
            airTime: landedAirTime,
            impactImpulse: impact,
          });
        }
      }
      this.airTime = 0;
      this.airRotationAccum = 0;
      this.wasAirborne = false;
    }

    // 7. Neck-Break Crash Detection (head sensor touching terrain while inverted)
    if (active && !this.crashed) {
      const inverted = Math.cos(currAngle) < pCfg.neckInvertedCosThreshold;
      if (this.headTerrainCount > 0 && inverted) {
        this.neckDangerTimer += dt;
        if (this.neckDangerTimer >= pCfg.neckGraceTime) {
          this.crashed = true;
          events.push({ type: 'neckBreak' });
        }
      } else {
        this.neckDangerTimer = Math.max(0, this.neckDangerTimer - dt * 2.5);
      }
    }

    return events;
  }

  getSnapshot() {
    const pos = this.chassis.getPosition();
    const vel = this.chassis.getLinearVelocity();
    const angle = this.chassis.getAngle();
    const rPos = this.rearWheel.getPosition();
    const fPos = this.frontWheel.getPosition();
    const hPos = this.driverHead.getPosition();

    // Local wheel anchors for crisp animated coil springs
    const v = this.vehicle;
    const rearMount = this.chassis.getWorldPoint(this.pl.Vec2(v.rearWheelX, -0.05));
    const frontMount = this.chassis.getWorldPoint(this.pl.Vec2(v.frontWheelX, -0.05));
    const neckMount = this.chassis.getWorldPoint(this.pl.Vec2(v.neckX, v.neckY));

    // Tailpipe point for exhaust puffs
    const exhaustPos = this.chassis.getWorldPoint(this.pl.Vec2(-v.halfWidth - 0.14, -0.10));

    return {
      vehicle: v,
      chassis: {
        x: pos.x,
        y: pos.y,
        angle,
        vx: vel.x,
        vy: vel.y,
        speed: Math.hypot(vel.x, vel.y),
      },
      rearWheel: {
        x: rPos.x,
        y: rPos.y,
        angle: this.rearWheel.getAngle(),
        angVel: this.rearWheel.getAngularVelocity(),
        grounded: this.rearGroundedCount > 0,
        mountX: rearMount.x,
        mountY: rearMount.y,
      },
      frontWheel: {
        x: fPos.x,
        y: fPos.y,
        angle: this.frontWheel.getAngle(),
        angVel: this.frontWheel.getAngularVelocity(),
        grounded: this.frontGroundedCount > 0,
        mountX: frontMount.x,
        mountY: frontMount.y,
      },
      head: {
        x: hPos.x,
        y: hPos.y,
        angle: this.driverHead.getAngle(),
        mountX: neckMount.x,
        mountY: neckMount.y,
      },
      exhaust: { x: exhaustPos.x, y: exhaustPos.y },
      airborne:
        this.rearGroundedCount === 0 &&
        this.frontGroundedCount === 0 &&
        this.chassisTerrainCount === 0,
      airTime: this.airTime,
      flips: this.flips,
      rpm: this.engineRpm,
      throttle: this.lastThrottle,
      crashed: this.crashed,
      neckDangerRatio: Math.min(1, this.neckDangerTimer / CONFIG.physics.neckGraceTime),
      pickupPoints: [
        { x: pos.x, y: pos.y },
        { x: rPos.x, y: rPos.y },
        { x: fPos.x, y: fPos.y },
        { x: hPos.x, y: hPos.y },
      ],
    };
  }
}
