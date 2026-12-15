import test from 'node:test';
import assert from 'node:assert/strict';
import { validateQuantumCircuit, quantumCircuitLimits } from './circuit-contract.js';
import { getQuantumRuntimeStatus } from './runtime-status.js';

const validCircuit = () => ({
  schemaVersion: 'baye.quantum.v1',
  name: 'Bell-state preparation',
  qubits: 2,
  classicalBits: 2,
  operations: [
    { gate: 'h', qubits: [0] },
    { gate: 'cx', qubits: [0, 1] },
    { gate: 'measure', qubits: [0], classicalBit: 0 },
    { gate: 'measure', qubits: [1], classicalBit: 1 }
  ]
});

test('validates a Bell-state quantum circuit without claiming execution', () => {
  const result = validateQuantumCircuit(validCircuit());
  assert.equal(result.valid, true);
  assert.equal(result.circuit.operations.length, 4);
  assert.equal(result.circuit.operations[1].gate, 'cx');
});

test('rejects unsupported schema and gates', () => {
  assert.equal(validateQuantumCircuit({ ...validCircuit(), schemaVersion: 'v9' }).error.code, 'UNSUPPORTED_SCHEMA');
  const circuit = validCircuit();
  circuit.operations[0].gate = 'magic';
  assert.equal(validateQuantumCircuit(circuit).error.code, 'UNSUPPORTED_GATE');
});

test('rejects qubit and operation limits', () => {
  assert.equal(validateQuantumCircuit({ ...validCircuit(), qubits: 33 }).error.code, 'INVALID_QUBIT_COUNT');
  assert.equal(validateQuantumCircuit({ ...validCircuit(), operations: Array(513).fill({ gate: 'h', qubits: [0] }) }).error.code, 'INVALID_OPERATION_COUNT');
});

test('rejects invalid gate arity, repeated qubits and out-of-range indices', () => {
  const arity = validCircuit(); arity.operations[0].qubits = [0, 1];
  assert.equal(validateQuantumCircuit(arity).error.code, 'INVALID_GATE_ARITY');
  const duplicate = validCircuit(); duplicate.operations[1].qubits = [0, 0];
  assert.equal(validateQuantumCircuit(duplicate).error.code, 'DUPLICATE_QUBIT');
  const range = validCircuit(); range.operations[0].qubits = [2];
  assert.equal(validateQuantumCircuit(range).error.code, 'QUBIT_OUT_OF_RANGE');
});

test('validates bounded rotation parameters', () => {
  const circuit = validCircuit();
  circuit.operations = [{ gate: 'rz', qubits: [0], params: { theta: Math.PI } }];
  assert.equal(validateQuantumCircuit(circuit).valid, true);
  circuit.operations[0].params.theta = Infinity;
  assert.equal(validateQuantumCircuit(circuit).error.code, 'INVALID_GATE_PARAMETERS');
});

test('rejects duplicate classical measurement targets and unknown fields', () => {
  const duplicate = validCircuit();
  duplicate.operations[3].classicalBit = 0;
  assert.equal(validateQuantumCircuit(duplicate).error.code, 'INVALID_MEASUREMENT');
  const unknown = validCircuit();
  unknown.operations[0].providerCode = 'not-allowed';
  assert.equal(validateQuantumCircuit(unknown).error.code, 'UNKNOWN_OPERATION_FIELD');
});

test('does not mutate caller-owned circuit data', () => {
  const circuit = validCircuit();
  const before = structuredClone(circuit);
  validateQuantumCircuit(circuit);
  assert.deepEqual(circuit, before);
});

test('runtime status explicitly reports no simulator or hardware execution', () => {
  const status = getQuantumRuntimeStatus();
  assert.equal(status.executionAvailable, false);
  assert.equal(status.hardwareConnected, false);
  assert.equal(status.simulationAvailable, false);
  assert.ok(status.capabilities.includes('strict quantum circuit validation'));
});

test('publishes fixed circuit safety limits', () => {
  assert.equal(quantumCircuitLimits.maxQubits, 32);
  assert.equal(quantumCircuitLimits.maxOperations, 512);
});
