/**
 * The opaque `pol_<uuid>` reference Polaris sends when it prepares a subscription:
 * as `externalReference` of the Asaas checkout, which Asaas does not carry to the
 * subscription (S1.3), and as `correlationID` of the Woovi subscription. No fact
 * depends on it with either provider: the facts are tied to the organization by
 * the `providerRef` (Asaas: the checkout's ID; Woovi: the subscription's ID).
 */
const polarisReferencePattern =
  /^pol_[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

function isPolarisReference(value: unknown): value is string {
  return typeof value === "string" && polarisReferencePattern.test(value);
}

export function newPolarisReference(uuid: string): string {
  const reference = `pol_${uuid.toLowerCase()}`;
  if (!isPolarisReference(reference)) {
    throw new TypeError("invalid_reference_uuid");
  }
  return reference;
}
