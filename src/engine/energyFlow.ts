/**
 * Daily energy flow at the MV point of connection, and the CO2 impact of that flow, for the
 * free report (Aditya, 20.10.26). Pure functions; all figures in kWh.
 *
 * Basis (given by Aditya, not datasheet values): 0.5C, 1 cycle per day, 25 ± 2 °C;
 * 100% depth of discharge; battery charge and discharge efficiency 96% each; balance of system
 * up to the MV transformer 98%, split here as cables 99.5% × switchgear 99.5% × step-up
 * transformer 99.0% (= 98.0%) so each loss can be drawn; Ultima auxiliary 36 kVA while operating
 * and 6 kVA idle, taken as kW (power factor 1) and supplied from the point of connection.
 */
export const FLOW_BASIS = {
  cRate: 0.5,
  cyclesPerDay: 1,
  dod: 1,
  etaCharge: 0.96,
  etaDischarge: 0.96,
  etaCable: 0.995,
  etaSwitchgear: 0.995,
  etaStepUp: 0.99,
  ultimaAuxOperatingKw: 36,
  ultimaAuxIdleKw: 6,
};

export interface EnergyFlow {
  units: number;
  /** charging side, in the order the energy passes through it */
  fromGrid: number; // everything drawn from the point of connection, auxiliary included
  aux: number;
  chargeStepUp: number;
  chargeSwitchgear: number;
  chargeCables: number;
  chargeBattery: number;
  stored: number;
  dischargeBattery: number;
  dischargeCables: number;
  dischargeSwitchgear: number;
  dischargeStepUp: number;
  delivered: number;
  operatingHours: number;
}

/** One day (one full cycle) for `units` batteries of `unitKwh` each. Aux in kW per unit. */
export function energyFlow(units: number, unitKwh: number, auxOperatingKw: number, auxIdleKw: number, b = FLOW_BASIS): EnergyFlow {
  const stored = units * unitKwh * b.dod;
  // charging: grid → step-up → switchgear → cables → battery
  const intoBattery = stored / b.etaCharge;
  const atCables = intoBattery / b.etaCable;
  const atSwitchgear = atCables / b.etaSwitchgear;
  const atStepUp = atSwitchgear / b.etaStepUp;
  // discharging: battery → cables → switchgear → step-up → grid
  const outBattery = stored * b.etaDischarge;
  const afterCables = outBattery * b.etaCable;
  const afterSwitchgear = afterCables * b.etaSwitchgear;
  const delivered = afterSwitchgear * b.etaStepUp;
  const operatingHours = (2 * b.cyclesPerDay) / b.cRate; // charge + discharge
  const aux = units * (auxOperatingKw * operatingHours + auxIdleKw * Math.max(0, 24 - operatingHours));
  return {
    units,
    fromGrid: atStepUp + aux,
    aux,
    chargeStepUp: atStepUp - atSwitchgear,
    chargeSwitchgear: atSwitchgear - atCables,
    chargeCables: atCables - intoBattery,
    chargeBattery: intoBattery - stored,
    stored,
    dischargeBattery: stored - outBattery,
    dischargeCables: outBattery - afterCables,
    dischargeSwitchgear: afterCables - afterSwitchgear,
    dischargeStepUp: afterSwitchgear - delivered,
    delivered,
    operatingHours,
  };
}

/**
 * Emission factors (g CO2 per kWh), Aditya 20.10.26: coal at the low end of its direct
 * operational range (850–1,020 g), solar at the high end of its lifecycle range (33–50 g),
 * i.e. the conservative pair.
 */
export const EF_G_PER_KWH = { coal: 850, solar: 50 };

/**
 * Net operational impact (t CO2), Aditya's formula:
 *   (energy discharged / RTE) × EF_charge − energy discharged × EF_discharge
 * where energy discharged / RTE is the energy drawn to charge (auxiliary included). Positive =
 * emissions added; negative = emissions avoided. Discharge displaces coal-fired grid power.
 */
export function netImpactT(flow: EnergyFlow, efChargeG: number, efDischargeG: number = EF_G_PER_KWH.coal): number {
  return (flow.fromGrid * efChargeG - flow.delivered * efDischargeG) / 1e6;
}
