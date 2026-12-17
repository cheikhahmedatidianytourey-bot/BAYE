// BAYE QUANTUM runtime capability declaration.
// Hardware execution remains unavailable until a real provider adapter is implemented and verified.

export function getQuantumRuntimeStatus() {
  return {
    name: 'BAYE QUANTUM',
    version: '0.1.0',
    state: 'foundation',
    executionAvailable: false,
    hardwareConnected: false,
    simulationAvailable: false,
    capabilities: ['strict quantum circuit validation', 'provider-neutral circuit contract'],
    unavailableCapabilities: ['quantum hardware execution', 'quantum circuit simulation'],
    providerAdapters: [],
    nextMilestones: [
      'Implement and review a provider adapter with credential-safe configuration',
      'Add provider contract tests and hardware-free integration tests',
      'Verify a real quantum backend execution with reproducible evidence',
      'Add queue, timeout, cost and result-verification controls'
    ],
    honesty: 'Circuit validation is available. No quantum simulation or hardware execution is performed by this runtime.'
  };
}
