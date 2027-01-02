/** Tarifas Forza por departamento, tomando como origen Ciudad de Guatemala. */

export const GUATEMALA_DEPARTMENTS = [
  "Guatemala",
  "Sacatepéquez",
  "Escuintla",
  "Chimaltenango",
  "Santa Rosa",
  "El Progreso",
  "Jalapa",
  "Jutiapa",
  "Chiquimula",
  "Zacapa",
  "Izabal",
  "Quetzaltenango",
  "Retalhuleu",
  "Suchitepéquez",
  "San Marcos",
  "Totonicapán",
  "Sololá",
  "Quiché",
  "Huehuetenango",
  "Alta Verapaz",
  "Baja Verapaz",
  "Petén",
];

const FORZA_RATES = {
  Guatemala: { zone: "Capital", cost: 35, eta: "1 a 2 días hábiles" },
  Sacatepéquez: { zone: "Departamental", cost: 35, eta: "1 a 2 días hábiles" },
  Escuintla: { zone: "Departamental", cost: 35, eta: "1 a 2 días hábiles" },
  Chimaltenango: { zone: "Departamental", cost: 35, eta: "1 a 2 días hábiles" },
  "Santa Rosa": { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  "El Progreso": { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Jalapa: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Jutiapa: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Chiquimula: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Zacapa: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Izabal: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Quetzaltenango: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Retalhuleu: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Suchitepéquez: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Sololá: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  Totonicapán: { zone: "Regional", cost: 40, eta: "2 a 3 días hábiles" },
  "San Marcos": { zone: "Nacional", cost: 45, eta: "2 a 4 días hábiles" },
  Quiché: { zone: "Nacional", cost: 45, eta: "2 a 4 días hábiles" },
  Huehuetenango: { zone: "Nacional", cost: 45, eta: "2 a 4 días hábiles" },
  "Alta Verapaz": { zone: "Nacional", cost: 45, eta: "2 a 4 días hábiles" },
  "Baja Verapaz": { zone: "Nacional", cost: 45, eta: "2 a 4 días hábiles" },
  Petén: { zone: "Petén", cost: 50, eta: "3 a 5 días hábiles" },
};

export function getForzaQuote(department) {
  const quote = FORZA_RATES[department];
  if (!quote) {
    return {
      department: department || "",
      carrier: "Forza Delivery Express",
      zone: "",
      cost: 0,
      eta: "",
    };
  }
  return {
    department,
    carrier: "Forza Delivery Express",
    ...quote,
  };
}

export function calcCardFee(subtotal, rate = 0.05) {
  return Math.round(Number(subtotal || 0) * Number(rate || 0) * 100) / 100;
}
