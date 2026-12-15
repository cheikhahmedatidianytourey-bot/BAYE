// BAYE QUANTUM — strict, provider-neutral quantum circuit contract.
// This module validates quantum circuits; it does not simulate or execute them.

const SINGLE_QUBIT_GATES = new Set(['h', 'x', 'y', 'z', 's', 't']);
const ROTATION_GATES = new Set(['rx', 'ry', 'rz']);
const TWO_QUBIT_GATES = new Set(['cx', 'cz', 'swap']);
const ALLOWED_GATES = new Set([...SINGLE_QUBIT_GATES, ...ROTATION_GATES, ...TWO_QUBIT_GATES, 'measure']);

const MAX_QUBITS = 32;
const MAX_OPERATIONS = 512;
const MAX_CLASSICAL_BITS = 32;
const MAX_ANGLE = Math.PI * 2;

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function reject(code, message) {
  return { valid: false, error: { code, message } };
}

export function validateQuantumCircuit(input) {
  if (!isPlainObject(input)) return reject('INVALID_CIRCUIT', 'Le circuit doit être un objet JSON.');
  if (!hasOnlyKeys(input, ['schemaVersion', 'name', 'qubits', 'classicalBits', 'operations'])) {
    return reject('UNKNOWN_FIELD', 'Le circuit contient un champ non autorisé.');
  }
  if (input.schemaVersion !== 'baye.quantum.v1') {
    return reject('UNSUPPORTED_SCHEMA', 'Version de schéma quantique non prise en charge.');
  }
  if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.length > 80) {
    return reject('INVALID_NAME', 'Le nom du circuit doit contenir entre 1 et 80 caractères.');
  }
  if (!Number.isInteger(input.qubits) || input.qubits < 1 || input.qubits > MAX_QUBITS) {
    return reject('INVALID_QUBIT_COUNT', `Le nombre de qubits doit être compris entre 1 et ${MAX_QUBITS}.`);
  }
  if (!Number.isInteger(input.classicalBits) || input.classicalBits < 0 || input.classicalBits > MAX_CLASSICAL_BITS) {
    return reject('INVALID_CLASSICAL_BITS', `Le nombre de bits classiques doit être compris entre 0 et ${MAX_CLASSICAL_BITS}.`);
  }
  if (!Array.isArray(input.operations) || input.operations.length < 1 || input.operations.length > MAX_OPERATIONS) {
    return reject('INVALID_OPERATION_COUNT', `Le circuit doit contenir entre 1 et ${MAX_OPERATIONS} opérations.`);
  }

  const operations = [];
  const measuredBits = new Set();

  for (let index = 0; index < input.operations.length; index += 1) {
    const operation = input.operations[index];
    if (!isPlainObject(operation) || typeof operation.gate !== 'string' || !ALLOWED_GATES.has(operation.gate)) {
      return reject('UNSUPPORTED_GATE', `Porte quantique non prise en charge à l'opération ${index}.`);
    }

    const gate = operation.gate;
    const expectedQubits = TWO_QUBIT_GATES.has(gate) ? 2 : 1;
    if (!Array.isArray(operation.qubits) || operation.qubits.length !== expectedQubits) {
      return reject('INVALID_GATE_ARITY', `Nombre de qubits invalide pour la porte ${gate} à l'opération ${index}.`);
    }
    if (operation.qubits.some((qubit) => !Number.isInteger(qubit) || qubit < 0 || qubit >= input.qubits)) {
      return reject('QUBIT_OUT_OF_RANGE', `Indice de qubit hors limites à l'opération ${index}.`);
    }
    if (new Set(operation.qubits).size !== operation.qubits.length) {
      return reject('DUPLICATE_QUBIT', `Une porte ne peut pas cibler deux fois le même qubit (opération ${index}).`);
    }

    const normalized = { gate, qubits: [...operation.qubits] };
    if (ROTATION_GATES.has(gate)) {
      if (!hasOnlyKeys(operation, ['gate', 'qubits', 'params']) || !isPlainObject(operation.params) ||
          !hasOnlyKeys(operation.params, ['theta']) || typeof operation.params.theta !== 'number' ||
          !Number.isFinite(operation.params.theta) || Math.abs(operation.params.theta) > MAX_ANGLE) {
        return reject('INVALID_GATE_PARAMETERS', `Paramètre theta invalide pour ${gate} à l'opération ${index}.`);
      }
      normalized.params = { theta: operation.params.theta };
    } else if (gate === 'measure') {
      if (!hasOnlyKeys(operation, ['gate', 'qubits', 'classicalBit']) ||
          !Number.isInteger(operation.classicalBit) || operation.classicalBit < 0 ||
          operation.classicalBit >= input.classicalBits || measuredBits.has(operation.classicalBit)) {
        return reject('INVALID_MEASUREMENT', `Mesure invalide ou bit classique déjà utilisé à l'opération ${index}.`);
      }
      measuredBits.add(operation.classicalBit);
      normalized.classicalBit = operation.classicalBit;
    } else if (!hasOnlyKeys(operation, ['gate', 'qubits'])) {
      return reject('UNKNOWN_OPERATION_FIELD', `Champ non autorisé pour la porte ${gate} à l'opération ${index}.`);
    }
    operations.push(normalized);
  }

  if (measuredBits.size > 0 && input.classicalBits === 0) {
    return reject('MISSING_CLASSICAL_REGISTER', 'Les mesures nécessitent un registre classique.');
  }

  return {
    valid: true,
    circuit: {
      schemaVersion: 'baye.quantum.v1',
      name: input.name.trim(),
      qubits: input.qubits,
      classicalBits: input.classicalBits,
      operations
    },
    limits: {
      maxQubits: MAX_QUBITS,
      maxOperations: MAX_OPERATIONS,
      maxClassicalBits: MAX_CLASSICAL_BITS
    }
  };
}

export const quantumCircuitLimits = Object.freeze({
  maxQubits: MAX_QUBITS,
  maxOperations: MAX_OPERATIONS,
  maxClassicalBits: MAX_CLASSICAL_BITS,
  supportedGates: Object.freeze([...ALLOWED_GATES].sort())
});
